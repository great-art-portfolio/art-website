import { formatPriceCAD } from "../../lib/money";
import {
  parseAlerts,
  todayKey,
  type AlertChoice,
  type ParsedPainting,
} from "../../lib/painting-edit";
import {
  backupTextFields,
  readBackup,
  readUpload,
  type PendingUpload,
  type RoomBackup,
} from "../../lib/autosave";
import { $, maybe, studioMode, type ElementMap } from "../../lib/dom";
import { type FieldSet, mergePainting } from "../../lib/painting-save";
import type { Photos } from "./photos";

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

function autosaveKey(mode: string, slug: string, mdPath: string): string {
  return `studio-autosave-v1|${mode}|${slug}|${mdPath}`;
}

function roomKey(main: HTMLElement): string | null {
  const mode = studioMode(main);
  if (mode === null) return null;
  const key = autosaveKey(
    mode,
    main.dataset.slug ?? "",
    main.dataset.mdPath ?? "",
  );
  return main.dataset.uploadId ? `${key}|${main.dataset.uploadId}` : key;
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
  let restoredEmail:
    { key: string; raw: string; backup: RoomBackup } | undefined;
  let dateEdited = false;

  function alertChoice(latest?: string): AlertChoice {
    if (latest !== undefined && (!email || !edited("de-notify-email")))
      return parseAlerts(latest);
    return { email: email?.checked ?? false };
  }

  /** Autosaves form input so it survives a refresh or crash. Photos aren't
   * included. Cleared on save or delete. */
  let autosaveTimer = 0;

  let originals: RoomBackup["original"];
  // A lost reply leaves the old defaults in the form. Keep a correction
  // back to those defaults in the backup until we know which save landed.
  let submitted = new Set<string>();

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

    // Only advance the defaults we actually submitted. Untouched fields
    // may have been merged from another tab or a sale.
    return () => {
      for (const { field, input, value } of inputs) {
        const current = input.value;
        input.defaultValue = value;
        if (input.value !== current) input.value = current;
        if (originals) delete originals[field];
      }
      for (const { input, checked } of checks) {
        const current = input.checked;
        input.defaultChecked = checked;
        input.checked = current;
      }
      submitted.clear();
    };
  }

  /** The fields to save: hers where she changed them, git's latest copy
   * everywhere else. */
  function mergedFields(fresh: ParsedPainting, fields: FieldSet) {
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
  function refreshSavedFields(fresh: ParsedPainting): void {
    for (const field of backupTextFields) {
      const { id, key } = fieldsByKey[field];
      const input = maybe(id);
      if (!input || input.validity.badInput) continue;
      const raw = fresh[key];
      const value =
        input.type === "number" && raw !== "" ? String(Number(raw)) : raw;
      const changed =
        field === "publishOn"
          ? dateEdited
          : edited(id) || originals?.[field] !== undefined;
      // After a lost reply the backup can already be saved. Compare later
      // edits to that saved value, even if she returns to the old price.
      // Keep the earlier baseline separately for genuine conflicts.
      if (changed && input.value !== value) {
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
      [email, parseAlerts(fresh.alertOnPublish).email],
    ] as const) {
      if (!input) continue;
      const checked = edited(input.id) ? input.checked : saved;
      input.defaultChecked = saved;
      input.checked = checked;
    }
    // Don't replay an acknowledged choice on a second reload. Leave any
    // newer backup (including another tab's) and other unsaved fields alone.
    if (restoredEmail && restoredEmail.backup.email === email?.defaultChecked) {
      const { key, raw, backup } = restoredEmail;
      delete backup.email;
      for (const store of ["sessionStorage", "localStorage"] as const) {
        try {
          if (window[store].getItem(key) === raw)
            window[store].setItem(key, JSON.stringify(backup));
        } catch {
          // Storage may be blocked. The in-memory baseline still applies.
        }
      }
    }
    restoredEmail = undefined;
    refreshPreview();
  }

  /** A restored field can be older than both the page and the file loaded
   * on entry. Only ask about a field edited in both copies. */
  function confirmOverwrites(
    fresh: ParsedPainting,
    mine: ReturnType<typeof mergedFields>,
  ): boolean {
    const changes: string[] = [];
    for (const field of backupTextFields) {
      const { id, key, label } = fieldsByKey[field];
      const input = maybe(id);
      if (!input || mine[key] === fresh[key]) continue;
      const normalize = (s: string) =>
        input.type === "number" && s !== "" ? String(Number(s)) : s.trim();
      const saved = normalize(fresh[key]);
      if (
        saved === normalize(originals?.[field] ?? input.defaultValue) ||
        saved === normalize(mine[key])
      )
        continue;
      changes.push(
        field === "price"
          ? `Price (${formatPriceCAD(Math.round(Number(saved) * 100))} saved, ${formatPriceCAD(Math.round(Number(mine.price) * 100))} here)`
          : label,
      );
    }
    return (
      !changes.length ||
      window.confirm(
        `These details were also changed elsewhere.\n\n${changes.join("\n")}\n\nReplace them with the values in this tab? Cancel keeps your edits here without saving.`,
      )
    );
  }

  function scheduleAutosave(): void {
    window.clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(saveBackup, 800);
  }

  function saveBackup(): { key: string; raw: string } | undefined {
    let backup;
    window.clearTimeout(autosaveTimer);
    autosaveTimer = 0;
    try {
      const key = roomKey(main);
      if (!main.isConnected || key === null || state.kind === "leaving") return;
      // A fresh build may bring a sale or a new size while she is writing.
      // Back up only what she changed, including an intentional blank.
      const snap: RoomBackup = { savedAt: Date.now() };
      const isNew = studioMode(main) === "draft";
      if (isNew && state.kind === "retry") snap.upload = state.upload;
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
      window.sessionStorage.setItem(key, raw);
      backup = { key, raw };
      window.localStorage.setItem(key, raw);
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
        restoredEmail = { key, raw, backup: next };
        email.defaultChecked = !next.email;
      }
      email.checked = next.email;
    }
    refreshPreview();
  }

  refreshPreview();
  const schedule = maybe("de-publish-on");
  if (schedule) schedule.min = todayKey(new Date(Date.now() + 86_400_000));
  restoreAutosave();
  email?.addEventListener("change", saveBackup);
  for (const id of [
    ...backupTextFields.map((field) => fieldsByKey[field].id),
    "de-sold",
  ] as const) {
    maybe(id)?.addEventListener("input", () => {
      if (id === "de-publish-on") dateEdited = true;
      refreshPreview();
      scheduleAutosave();
      // A cropped photo takes its shape from her measurements.
      if (id === "de-w" || id === "de-h" || id === "de-d") photos.resize(id);
    });
  }

  return {
    alertChoice,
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
      // Retrying a correction records a new main-photo generation, but
      // cannot restore the close-ups lost when the document reloaded.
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
