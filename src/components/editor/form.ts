import { dollarsToCents, formatPriceCAD } from "../../lib/money";
import {
  measurement,
  parseAlerts,
  todayKey,
  type AlertChoice,
  type ParsedPainting,
} from "../../lib/painting-edit";
import {
  backupTextFields,
  editBackupKey,
  migrateEditBackup,
  readBackup,
  readUpload,
  type PendingUpload,
  type RoomBackup,
} from "../../lib/autosave";
import { $, maybe, studioMode, type ElementMap } from "../../lib/dom";
import {
  type FieldSet,
  type MergedFields,
  mergePainting,
} from "../../lib/painting-save";
import type { Photos } from "./photos";
import { editDetails } from "../DetailPhotos";
import { editorStatus as setStatus } from "../studio/common";
import { prunePhotos, readPhotos, replacePhotos } from "./photo-backup";

/** Whether she changed a field in this room. The form is filled from the
 * last build, which can be older than git (a save of hers just before, a
 * sale, a reorder): a field she didn't touch must keep git's value, or a
 * save would quietly undo those. Restored autosave text counts as hers. */
function edited(id: string): boolean {
  const el = document.getElementById(id);
  if (el instanceof HTMLInputElement && el.type === "checkbox")
    return el.checked !== el.defaultChecked;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
    return el.value !== el.defaultValue;
  return true;
}

function roomKey(main: HTMLElement): string | null {
  const mode = studioMode(main);
  if (mode === null) return null;
  if (mode === "draft") return "studio-autosave-v1|draft||";
  const path = main.dataset.mdPath;
  return path ? editBackupKey(path, main.dataset.uploadId ?? "") : null;
}

/** One mapping for backup keys (kept stable across releases), DOM ids,
 * painting properties and conflict labels. */
const fieldsByKey = {
  title: { id: "de-title", key: "title", label: "Title" },
  price: { id: "de-price", key: "price", label: "Price" },
  medium: { id: "de-medium", key: "medium", label: "Medium" },
  alt: { id: "de-alt", key: "alt", label: "Alt text" },
  desc: { id: "de-desc", key: "description", label: "Description" },
  w: { id: "de-w", key: "widthIn", label: "Width" },
  h: { id: "de-h", key: "heightIn", label: "Height" },
  d: { id: "de-d", key: "depthIn", label: "Depth" },
  publishOn: { id: "de-publish-on", key: "publishOn", label: "Publish date" },
} as const satisfies Record<
  (typeof backupTextFields)[number],
  { id: keyof ElementMap; key: Exclude<keyof FieldSet, "sold">; label: string }
>;

/** Compare the values that would reach the file, including a price
 * entered as "125.00" or a measurement rounded to a tenth of an inch. */
function matchesSaved(
  field: keyof typeof fieldsByKey,
  value: string,
  saved: string,
): boolean {
  if (value.trim() === saved.trim()) return true;
  if (!value.trim() || !saved.trim()) return false;
  if (field === "price")
    return dollarsToCents(Number(value)) === dollarsToCents(Number(saved));
  return (
    (field === "w" || field === "h" || field === "d") &&
    measurement(value) === measurement(saved)
  );
}

/** Autosave, recovery and the comparison baseline belong to this form. */
export function createForm(
  main: HTMLElement,
  refreshPreview: () => void,
  photos: Photos,
) {
  type FormState =
    | { kind: "editing" }
    | {
        kind: "retry";
        upload: PendingUpload;
        photo: number | null;
        restored: boolean;
      }
    | { kind: "leaving" };
  let state: FormState = { kind: "editing" };
  const email = maybe("de-notify-email");
  const details = editDetails((message) => setStatus(message, true));
  let media: string | undefined;
  let version = main.dataset.photoVersion ?? "";
  let pendingMedia: RoomBackup | undefined;
  let sharedMedia = false;
  let restored: { key: string; raw: string } | undefined;
  let acceptedShared: string | undefined;
  let savedPhoto: string | undefined;
  const photoKey = (painting: ParsedPainting) =>
    JSON.stringify([
      painting.image,
      painting.photoVersion || painting.uploadId,
    ]);
  let dateEdited = false;

  function alertChoice(latest?: string): AlertChoice {
    if (latest !== undefined && (!email || !edited("de-notify-email")))
      return parseAlerts(latest);
    return { email: email?.checked ?? false };
  }

  /** Text is debounced. Photo changes write a separate snapshot immediately. */
  let autosaveTimer = 0;

  let originals: RoomBackup["original"];
  // A lost reply leaves the old defaults in the form. Keep a correction
  // back to those defaults in the backup until we know which save landed.
  let submitted = new Set<string>();
  // The saved painting can change again before even the first recovery
  // read. Disagreeing fields from that request need an explicit decision.
  let unconfirmed = new Set<string>();

  function captureEdit() {
    const inputs = backupTextFields.flatMap((field) => {
      const id = fieldsByKey[field].id;
      const input = maybe(id);
      if (!input || !edited(id)) return [];
      return [{ field, id, input, value: input.value }];
    });
    const checks = [$("de-sold"), email].flatMap((input) =>
      input && edited(input.id) ? [{ input, checked: input.checked }] : [],
    );
    submitted = new Set(inputs.map(({ id }) => id));
    for (const { input } of checks) submitted.add(input.id);
    unconfirmed = new Set(submitted);

    // Only advance the defaults we actually submitted. Untouched fields
    // may have been merged from another tab or a sale.
    return () => {
      for (const { field, input, value } of inputs) {
        const current = input.value;
        input.defaultValue = value;
        if (input.value !== current) input.value = current;
        if (field === "publishOn") dateEdited = current !== value;
        if (originals) delete originals[field];
      }
      for (const { input, checked } of checks) {
        const current = input.checked;
        input.defaultChecked = checked;
        input.checked = current;
      }
      submitted.clear();
      unconfirmed.clear();
    };
  }

  /** The fields to save: hers where she changed them, git's latest copy
   * everywhere else. */
  function mergedFields(fresh: ParsedPainting, fields: FieldSet) {
    if (
      $("de-alt").dataset.suggested &&
      !photos.preparedBlob &&
      savedPhoto !== photoKey(fresh)
    )
      throw new Error(
        "The photo changed. Reopen the painting before using the suggested alt text.",
      );
    return mergePainting(fresh, {
      ...(edited("de-title") && { title: fields.title }),
      ...(edited("de-price") && { price: fields.price }),
      ...(edited("de-alt") && { alt: fields.alt }),
      ...(edited("de-desc") && { description: fields.description }),
      ...(edited("de-w") && { widthIn: fields.widthIn }),
      ...(edited("de-h") && { heightIn: fields.heightIn }),
      ...(edited("de-d") && { depthIn: fields.depthIn }),
      ...(edited("de-medium") && { medium: fields.medium }),
      ...(edited("de-sold") && { sold: fields.sold }),
      ...(dateEdited && { publishOn: fields.publishOn }),
    });
  }

  /** The file may be newer than the deployed editor. Refresh the values and
   * their baselines together so a later save still recognises untouched fields.
   * Restored changes and typing while the file loaded stay hers. */
  function refreshSavedFields(fresh: ParsedPainting | MergedFields): void {
    const backup = restored && readBackup(restored.raw, Date.now());
    savedPhoto = "image" in fresh ? photoKey(fresh) : undefined;
    if ("image" in fresh) version = fresh.photoVersion || fresh.uploadId;
    const savedEmail =
      "alertOnPublish" in fresh && parseAlerts(fresh.alertOnPublish).email;
    const alt = $("de-alt");
    if (
      backup?.suggestedAlt &&
      alt.dataset.suggested &&
      backup.suggestedPhoto !== savedPhoto
    ) {
      alt.value = fresh.alt;
      delete alt.dataset.suggested;
      delete backup.alt;
      delete backup.suggestedAlt;
      delete backup.suggestedPhoto;
      delete backup.original?.alt;
      unconfirmed.delete(alt.id);
    }
    for (const field of backupTextFields) {
      const { id, key } = fieldsByKey[field];
      const input = maybe(id);
      if (!input || input.validity.badInput) continue;
      const raw = fresh[key];
      const value =
        input.type === "number" && raw !== "" ? String(Number(raw)) : raw;
      const pending = backup?.[field];
      if (
        backup &&
        pending !== undefined &&
        matchesSaved(field, pending, raw)
      ) {
        delete backup[field];
        if (field === "alt") {
          delete backup.suggestedAlt;
          delete backup.suggestedPhoto;
        }
        delete backup.original?.[field];
        unconfirmed.delete(id);
      }
      const changed =
        field === "publishOn"
          ? dateEdited
          : edited(id) || originals?.[field] !== undefined;
      // After a lost reply the backup can already be saved. Compare later
      // edits to that saved value, even if she returns to the old price.
      // Keep the earlier baseline separately for genuine conflicts.
      if (changed && !matchesSaved(field, input.value, value)) {
        (originals ??= {})[field] ??= input.defaultValue;
      } else {
        if (originals) delete originals[field];
        if (field === "publishOn") dateEdited = false;
        if (input.value !== value) input.value = value;
      }
      if (input.defaultValue !== value) input.defaultValue = value;
    }
    // A restored choice that already landed is no longer an edit. A
    // price-only save must then keep any newer choice from another tab.
    for (const [input, saved] of [
      [$("de-sold"), fresh.sold],
      [email, savedEmail],
    ] as const) {
      if (!input) continue;
      const checked = edited(input.id) ? input.checked : saved;
      input.defaultChecked = saved;
      input.checked = checked;
    }
    // Retire only fields confirmed by this read. A lost reply followed by
    // a second reload must not replay an old sale, schedule or price.
    if (backup && restored) {
      if (backup.sold === fresh.sold) {
        delete backup.sold;
        unconfirmed.delete("de-sold");
      }
      if (backup.email === email?.defaultChecked) {
        delete backup.email;
        unconfirmed.delete("de-notify-email");
      }
      if (unconfirmed.size) backup.unconfirmed = [...unconfirmed];
      else delete backup.unconfirmed;
      if (backup.original && !Object.keys(backup.original).length)
        delete backup.original;
      const { key, raw } = restored;
      const next =
        Object.keys(backup).length === 1 ? null : JSON.stringify(backup);
      for (const name of ["sessionStorage", "localStorage"] as const) {
        try {
          const store = window[name];
          if (store.getItem(key) !== raw) continue;
          if (next === null) store.removeItem(key);
          else store.setItem(key, next);
        } catch {
          // Storage may be blocked. The in-memory baseline still applies.
        }
      }
      if (acceptedShared === raw) acceptedShared = next ?? undefined;
    }
    restored = undefined;
    refreshPreview();
  }

  /** A restored field can be older than both the page and the file loaded
   * on entry. Only ask about a field edited in both copies. */
  function confirmOverwrites(
    fresh: ParsedPainting,
    mine: ReturnType<typeof mergedFields>,
  ): boolean {
    const changes: string[] = [];
    if (unconfirmed.has("de-sold") && mine.sold !== fresh.sold)
      changes.push(
        fresh.sold
          ? "Sold in the collection, available here"
          : "Available in the collection, sold here",
      );
    if (
      unconfirmed.has("de-notify-email") &&
      email &&
      email.checked !== parseAlerts(fresh.alertOnPublish).email
    )
      changes.push(
        email.checked
          ? "Email my list is off in the collection, on here"
          : "Email my list is on in the collection, off here",
      );
    for (const field of backupTextFields) {
      const { id, key, label } = fieldsByKey[field];
      const input = maybe(id);
      if (!input || mine[key] === fresh[key]) continue;
      const normalize = (s: string) =>
        input.type === "number" && s !== "" ? String(Number(s)) : s.trim();
      const saved = normalize(fresh[key]);
      if (
        (!unconfirmed.has(id) &&
          saved === normalize(originals?.[field] ?? input.defaultValue)) ||
        saved === normalize(mine[key])
      )
        continue;
      changes.push(
        field === "price"
          ? `Price (${formatPriceCAD(Math.round(Number(saved) * 100))} saved, ${formatPriceCAD(Math.round(Number(mine.price) * 100))} here)`
          : field === "publishOn"
            ? `Publish date (${saved || "none"} saved, ${mine.publishOn || "none"} here)`
            : label,
      );
    }
    return (
      !changes.length ||
      window.confirm(
        `These details differ from the saved painting.\n\n${changes.join("\n")}\n\nReplace them with the values in this tab? Cancel keeps your edits here without saving.`,
      )
    );
  }

  function scheduleAutosave(): void {
    window.clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(saveBackup, 800);
  }

  function saveBackup() {
    let backup:
      { key: string; raw: string; media: string | undefined } | undefined;
    window.clearTimeout(autosaveTimer);
    autosaveTimer = 0;
    try {
      const key = roomKey(main);
      if (!main.isConnected || key === null || state.kind === "leaving") return;
      // A fresh build may bring a sale or a new size while she is writing.
      // Back up only what she changed, including an intentional blank.
      const snap: RoomBackup = { savedAt: Date.now() };
      const isNew = studioMode(main) === "draft";
      if (media) snap.media = media;
      if (isNew && state.kind === "retry") {
        snap.upload = state.upload;
        if (
          media &&
          (pendingMedia?.submittedPhoto ||
            state.photo === photos.backupGeneration)
        )
          snap.submittedPhoto = true;
        if (
          media &&
          (pendingMedia ? pendingMedia.partialDetails : state.restored)
        )
          snap.partialDetails = true;
      }
      if (!isNew && unconfirmed.size) snap.unconfirmed = [...unconfirmed];
      for (const field of backupTextFields) {
        const id = fieldsByKey[field].id;
        const input = maybe(id);
        if (
          input &&
          (field === "publishOn"
            ? dateEdited
            : edited(id) || submitted.has(id)) &&
          !input.validity.badInput
        ) {
          if (field === "alt" && input.dataset.suggested) {
            // An edit room reopens on its saved photo. A replacement's
            // generated text must never be applied to that older image.
            if (!isNew && photos.preparedBlob) continue;
            snap.suggestedAlt = true;
            if (!isNew && savedPhoto !== undefined)
              snap.suggestedPhoto = savedPhoto;
          }
          snap[field] = input.value;
          if (!isNew)
            (snap.original ??= {})[field] =
              originals?.[field] ?? input.defaultValue;
        }
      }
      if (edited("de-sold") || submitted.has("de-sold"))
        snap.sold = $("de-sold").checked;
      if (email && (edited(email.id) || submitted.has(email.id)))
        snap.email = email.checked;
      // A tab keeps its own draft through a reload, even if another tab
      // saves the same painting. The shared copy is for crash recovery.
      const raw = JSON.stringify(snap);
      const prior = window.sessionStorage.getItem(key);
      window.sessionStorage.setItem(key, raw);
      backup = { key, raw, media };
      if (!isNew) restored = backup;
      // A different tab may have started writing since this room opened.
      // Keep its crash copy unless she chose to restore that exact version.
      const shared = window.localStorage.getItem(key);
      if (shared !== prior && shared !== acceptedShared) {
        const other = readBackup(shared, Date.now());
        if (other && Object.keys(other).length > 1) return backup;
      }
      window.localStorage.setItem(key, raw);
      acceptedShared = undefined;
    } catch {
      // Storage is full or blocked. Saving still works.
    }
    return backup;
  }

  /** Restores this room's autosave when it differs from the file, then
   * refreshes the preview. Backups older than a day or without a timestamp
   * are discarded instead. */
  function restoreAutosave(): void {
    let raw: string | null;
    let key: string | null;
    let shared = false;
    try {
      key = roomKey(main);
      if (key === null) return;
      if (studioMode(main) === "edit" && main.dataset.mdPath) {
        for (const name of ["sessionStorage", "localStorage"] as const) {
          try {
            migrateEditBackup(
              window[name],
              main.dataset.mdPath,
              main.dataset.uploadId ?? "",
            );
          } catch {
            // A blocked or full store must not prevent reading the other one.
          }
        }
      }
      raw = sessionStorage.getItem(key);
      if (raw === null) {
        raw = localStorage.getItem(key);
        shared = true;
      }
    } catch {
      return;
    }
    if (raw === null) return;
    const next = readBackup(raw, Date.now());
    if (next === null) {
      try {
        sessionStorage.removeItem(key);
        if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
      } catch {
        // Storage is blocked, so there's nothing to clean up.
      }
      return;
    }
    // A new tab may be looking at a half-typed price from a room that's
    // still open. Only a reload in the same tab restores it automatically.
    if (
      shared &&
      Object.keys(next).length > 1 &&
      !window.confirm(
        "There are unsaved changes from another tab or an earlier visit. Restore them here?",
      )
    )
      return;
    if (shared) acceptedShared = raw;
    if (next.media) {
      media = next.media;
      pendingMedia = next;
      sharedMedia = shared;
    }
    savedPhoto = next.suggestedPhoto;
    if (studioMode(main) === "draft") {
      let pendingUpload = next.upload ?? null;
      // Migrate a pending save from a tab open before upload IDs moved
      // into the backup. Never pair another tab's text with this tab's ID.
      if (!shared && !pendingUpload) {
        try {
          pendingUpload = readUpload(
            JSON.parse(
              sessionStorage.getItem("studio-pending-upload") ?? "null",
            ),
          );
          if (pendingUpload) {
            sessionStorage.setItem(
              key,
              JSON.stringify({ ...next, upload: pendingUpload }),
            );
            sessionStorage.removeItem("studio-pending-upload");
          }
        } catch {
          // Storage may be blocked. The current room can still retry.
        }
      }

      if (pendingUpload)
        state = {
          kind: "retry",
          upload: pendingUpload,
          photo: null,
          restored: true,
        };
    }
    if (studioMode(main) === "edit") {
      restored = { key, raw };
      unconfirmed = new Set(next.unconfirmed);
    }
    originals = next.original;
    for (const field of backupTextFields) {
      const value = next[field];
      const input = maybe(fieldsByKey[field].id);
      if (!input || value === undefined) continue;
      // Compare the restored edit with what she saw when typing, even if
      // the older HTML still being served happens to match the edit.
      const before = originals?.[field];
      if (before !== undefined) input.defaultValue = before;
      input.value = value;
      if (field === "alt" && next.suggestedAlt) input.dataset.suggested = "1";
    }
    dateEdited = next.publishOn !== undefined;
    if (next.sold !== undefined) {
      // Only changed checkboxes are backed up.
      const sold = $("de-sold");
      sold.defaultChecked = !next.sold;
      sold.checked = next.sold;
    }
    if (email !== null && next.email !== undefined) {
      if (studioMode(main) === "edit") {
        email.defaultChecked = !next.email;
      }
      email.checked = next.email;
    }
    refreshPreview();
  }

  // Do not rewrite megabytes on every keystroke. Every changed set gets
  // its own ID, so neither another room nor a late save can erase it.
  async function backupPhotos() {
    const key = roomKey(main);
    if (!main.isConnected || !key || state.kind === "leaving") return;
    const previous = sharedMedia ? undefined : media;
    sharedMedia = false;
    const image = photos.snapshot();
    const extras = details.snapshot();
    const data =
      image || extras
        ? {
            id: crypto.randomUUID(),
            key,
            version,
            savedAt: Date.now(),
            main: image,
            details: extras,
          }
        : undefined;
    media = data?.id;
    saveBackup();
    await replacePhotos(previous, data).catch(() => {
      if (
        main.isConnected &&
        media === data?.id &&
        data &&
        state.kind !== "leaving"
      )
        setStatus(
          "This browser couldn’t back up the photos. Save before leaving this page.",
          true,
        );
    });
  }

  async function restorePhotos(detailsReady = true) {
    const key = roomKey(main);
    const pending = pendingMedia;
    if (!key || !pending?.media) return;
    try {
      const data = await readPhotos(key, pending.media);
      if (!main.isConnected) return;
      if (!data) throw new Error("Missing photos");
      const extras =
        !data.details || (detailsReady && details.restore(data.details));
      const image =
        !data.main ||
        ((version === data.version ||
          window.confirm(
            "The saved photo has changed. Restore your unfinished photo here? Cancel keeps the newer saved photo.",
          )) &&
          photos.restore(data.main));
      if (state.kind === "retry") {
        state.restored = !extras || !!pending.partialDetails;
        if (image && data.main && pending.submittedPhoto)
          state.photo = photos.photoGen;
      }
      pendingMedia = undefined;
      // A shared recovery now has a private copy. The other tab can
      // keep editing or finish its own save independently.
      if (sharedMedia || !image || !extras) await backupPhotos();
      if (!extras || !image)
        setStatus(
          "Some photos changed. Check the photos here before saving.",
          true,
        );
    } catch {
      if (main.isConnected)
        setStatus(
          "Your photo backup couldn’t be opened. Check the photos and choose any missing ones again.",
          true,
        );
    } finally {
      pendingMedia = undefined;
    }
  }

  void prunePhotos().catch(() => {
    // Private browsing may block storage. Warn only when she picks a photo.
  });
  photos.onChange(backupPhotos);
  details.onChange(backupPhotos);

  refreshPreview();
  const schedule = maybe("de-publish-on");
  if (schedule) schedule.min = todayKey(new Date(Date.now() + 86_400_000));
  restoreAutosave();
  email?.addEventListener("change", () => {
    unconfirmed.delete(email.id);
    saveBackup();
  });
  for (const id of [
    ...backupTextFields.map((field) => fieldsByKey[field].id),
    "de-sold",
  ] as const) {
    maybe(id)?.addEventListener("input", () => {
      unconfirmed.delete(id);
      if (id === "de-publish-on") dateEdited = true;
      refreshPreview();
      scheduleAutosave();
      // A cropped photo takes its shape from her measurements.
      if (id === "de-w" || id === "de-h" || id === "de-d") photos.resize(id);
    });
  }

  return {
    alertChoice,
    details,
    get hasSavedPhotos() {
      return !!pendingMedia;
    },
    restorePhotos,
    captureEdit,
    get revertedEdit() {
      return [...submitted].some((id) => !edited(id));
    },
    mergedFields,
    refreshSavedFields,
    confirmOverwrites,
    saveBackup,
    get retry() {
      return state.kind === "retry" ? state : null;
    },
    get leaving() {
      return state.kind === "leaving";
    },
    remember(upload: PendingUpload) {
      // Keep partial recovery protection across failed correction attempts.
      const restored =
        state.kind === "retry" && state.restored && upload.before !== undefined;
      state = { kind: "retry", upload, photo: photos.photoGen, restored };
      return saveBackup();
    },
    reset() {
      state = { kind: "editing" };
    },
    leave() {
      state = { kind: "leaving" };
      window.clearTimeout(autosaveTimer);
      autosaveTimer = 0;
    },
    flush() {
      if (autosaveTimer) saveBackup();
    },
  };
}
export type PaintingForm = ReturnType<typeof createForm>;
