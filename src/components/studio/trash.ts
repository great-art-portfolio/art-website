import { api } from "../../lib/api";
import { $, maybe, maybeButton } from "../../lib/dom";
import { errorMessage } from "../../lib/errors";
import { translationPath } from "../../i18n/painting-text";
import { requireSamePainting } from "../../lib/painting-save";
import { parsePainting } from "../../lib/painting-edit";
import { practiceDelete } from "../../lib/practice";
import {
  eligibleTrash,
  paintingFilePaths,
  setTrash,
  todayKey,
} from "../../lib/painting-edit";
import { setStatus, useOverlayMode } from "./common";
import type { LocalPainting } from "./collection";

/** Re-read each painting after confirmation. The server repeats this check
 * at the exact commit it will delete from, in case a restore lands later. */
export async function purgeRows(
  rows: LocalPainting[],
  mode: "purge" | "empty" | "automatic",
): Promise<number> {
  const automatic = mode === "automatic";
  const targets = [];
  for (const row of rows) {
    const { mdPath, trashSnapshot } = row;
    if (!mdPath || !trashSnapshot) continue;
    const current = await api.getPaintingFile(mdPath);
    const painting = eligibleTrash(current, trashSnapshot, automatic);
    if (painting === null) continue;
    const paths = paintingFilePaths(mdPath, painting);
    const translation = translationPath(mdPath);
    if ((await api.getPaintingFile(translation)) !== null)
      paths.push(translation);
    targets.push({ mdPath, content: trashSnapshot, paths });
  }
  if (targets.length === 0) return 0;
  const message =
    mode === "purge"
      ? `Delete painting: ${rows[0]?.title}`
      : `${automatic ? "Clear old trash" : "Empty trash"} (${targets.length} paintings)`;
  await api.purgePaintings(message, targets, automatic);
  return targets.length;
}

/**
 * Routes destructive row actions through one shared confirmation modal. The
 * confirm button stays disabled for 3.5 seconds, with a countdown, so the
 * warning gets read first. One delegated listener covers every row and fold
 * tool across re-renders.
 */
export function wireRowDelete(
  currentRows: () => LocalPainting[],
  refreshCollection: (cleanup?: boolean) => Promise<void>,
  renderLocalCollection: () => boolean,
): void {
  /** Moves a painting to trash, where it can be restored for 30 days. Only
   * emptying or purging the trash deletes files. */
  async function trashRow(
    slug: string,
    title: string,
    mdPath: string,
    uploadId: string,
  ): Promise<void> {
    if (await useOverlayMode()) {
      practiceDelete(slug);
      renderLocalCollection();
      setStatus(`Deleted "${title}" from this tab's practice list.`);
      return;
    }
    if (mdPath === "") throw new Error("Couldn't find this painting's file.");
    setStatus(`Moving "${title}" to trash…`);
    const content = await api.getPaintingFile(mdPath);
    if (content === null)
      throw new Error("Couldn't load this painting's file.");
    const parsed = requireSamePainting(parsePainting(content), uploadId);
    await api.commitFiles(
      `Move to trash: ${parsed.title}`,
      [{ path: mdPath, blob: setTrash(content, true, todayKey()) }],
      [],
      { [mdPath]: content },
    );
    await refreshCollection();
    setStatus(
      `Moved "${parsed.title}" to trash — 30 days to change your mind.`,
    );
  }

  /** Restores a painting from trash. It's reversible, so there's no modal. */
  async function restoreRow(btn: HTMLButtonElement): Promise<void> {
    const title =
      btn.dataset.title === ""
        ? "this painting"
        : (btn.dataset.title ?? "this painting");
    const md = btn.dataset.md ?? "";
    const idle = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Restoring…";
    try {
      if (md === "") throw new Error("Couldn't find this painting's file.");
      setStatus(`Restoring "${title}"…`);
      const content = await api.getPaintingFile(md);
      if (content === null)
        throw new Error("Couldn't load this painting's file.");
      const parsed = requireSamePainting(
        parsePainting(content),
        btn.dataset.uploadId ?? "",
      );
      if (!parsed.trash) {
        await refreshCollection(false);
        setStatus("This painting has already been restored.");
        return;
      }
      await api.commitFiles(
        `Restore painting: ${parsed.title}`,
        [{ path: md, blob: setTrash(content, false, null) }],
        [],
        { [md]: content },
      );
      await refreshCollection();
      setStatus(
        parsed.draft
          ? `Restored "${parsed.title}" as a private draft. Choose a new date to schedule it.`
          : `Restored "${parsed.title}" — back in the collection.`,
      );
    } catch (err: unknown) {
      btn.disabled = false;
      btn.textContent = idle;
      setStatus(errorMessage(err), true);
    }
  }

  async function confirmPurge(
    rows: LocalPainting[],
    mode: "purge" | "empty",
  ): Promise<void> {
    if (rows.length === 0) {
      await refreshCollection(false);
      setStatus("The trash changed. Please check the updated collection.");
      return;
    }
    if (await useOverlayMode()) {
      for (const row of rows) practiceDelete(row.slug);
      renderLocalCollection();
      setStatus("Removed from this tab’s practice list.");
      return;
    }
    setStatus(mode === "empty" ? "Emptying the trash…" : "Deleting forever…");
    let done: number;
    try {
      done = await purgeRows(rows, mode);
    } catch (err) {
      await refreshCollection(false);
      throw err;
    }
    await refreshCollection(false);
    if (done < rows.length) {
      setStatus(
        done === 0
          ? "Nothing was deleted. The trash changed or couldn't be checked."
          : `Deleted ${done} of ${rows.length}. The other paintings changed or couldn't be checked, so they were left alone.`,
        true,
      );
      return;
    }
    setStatus(
      mode === "purge"
        ? `Deleted "${rows[0]?.title}" forever.`
        : `Emptied the trash — ${done === 1 ? "1 painting" : `${done} paintings`}, gone for good.`,
    );
  }

  const list = $("edit-list");
  const overlay = maybe("row-confirm");
  const titleEl = maybe("row-confirm-title");
  const body = maybe("row-confirm-body");
  const no = maybeButton("row-confirm-no");
  const yes = maybeButton("row-confirm-yes");
  if (overlay === null || no === null || yes === null) {
    return;
  }
  if (list.dataset.delWired === "1") return;
  list.dataset.delWired = "1";
  let timer: number | null = null;
  let pending: {
    mode: "trash" | "purge" | "empty";
    targets?: LocalPainting[];
    slug: string;
    title: string;
    md: string;
    btn: HTMLButtonElement;
    busy: string;
    idle: string;
  } | null = null;

  const close = () => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    pending = null;
    overlay.hidden = true;
  };
  const arm = (
    heading: string,
    bodyText: string,
    confirm: string,
    next: Omit<NonNullable<typeof pending>, "busy" | "idle"> & {
      busy: string;
    },
  ) => {
    pending = { ...next, idle: next.btn.textContent };
    if (titleEl !== null) titleEl.textContent = heading;
    if (body !== null) body.textContent = bodyText;
    overlay.hidden = false;
    yes.disabled = true;
    // Compare against a deadline so a throttled tab still enables on time.
    const end = Date.now() + 3500;
    const tick = () => {
      const left = Math.max(0, end - Date.now());
      if (left <= 0) {
        if (timer !== null) window.clearInterval(timer);
        timer = null;
        yes.disabled = false;
        yes.textContent = confirm;
        return;
      }
      yes.textContent = `${confirm} (${Math.max(1, Math.floor(left / 1000))})`;
    };
    tick();
    timer = window.setInterval(tick, 250);
    no.focus();
  };
  const rowOf = (
    btn: HTMLButtonElement,
  ): Omit<NonNullable<typeof pending>, "mode" | "busy" | "idle"> => {
    const title =
      btn.dataset.title === ""
        ? "this painting"
        : (btn.dataset.title ?? "this painting");
    return {
      slug: btn.dataset.slug ?? "",
      title,
      md: btn.dataset.md ?? "",
      btn,
    };
  };
  const openTrash = (btn: HTMLButtonElement) => {
    const row = rowOf(btn);
    arm(
      "Move to trash?",
      `This removes "${row.title}" from the site. Anything in trash ` +
        `restores in one tap, for 30 days.`,
      "Move to trash",
      { ...row, mode: "trash", busy: "Moving…" },
    );
  };
  const openPurge = (btn: HTMLButtonElement) => {
    const row = rowOf(btn);
    arm(
      "Delete forever?",
      `"${row.title}" and its photo are gone for good. This can't be undone.`,
      "Delete forever",
      {
        ...row,
        mode: "purge",
        targets: currentRows().filter(
          (r) =>
            r.trash &&
            r.mdPath === row.md &&
            r.slug === row.slug &&
            r.uploadId === row.btn.dataset.uploadId,
        ),
        busy: "Deleting…",
      },
    );
  };
  const openEmpty = (btn: HTMLButtonElement) => {
    const targets = currentRows().filter((r) => r.trash);
    const n = targets.length;
    arm(
      "Empty trash?",
      `${n === 1 ? "1 painting" : `${n} paintings`}, gone for good. ` +
        `This can't be undone.`,
      "Empty trash",
      {
        slug: "",
        title: "",
        md: "",
        btn,
        mode: "empty",
        targets,
        busy: "Emptying…",
      },
    );
  };

  list.addEventListener("click", (e) => {
    const t = e.target instanceof Element ? e.target : null;
    const restore = t?.closest(".row-restore");
    if (restore instanceof HTMLButtonElement && !restore.disabled) {
      void restoreRow(restore);
      return;
    }
    const empty = t?.closest(".row-empty");
    if (empty instanceof HTMLButtonElement && !empty.disabled) {
      openEmpty(empty);
      return;
    }
    const del = t?.closest(".row-del");
    if (!(del instanceof HTMLButtonElement) || del.disabled) return;
    if (del.dataset.purge === "1") openPurge(del);
    else openTrash(del);
  });
  no.addEventListener("click", () => {
    const btn = pending?.btn;
    close();
    // Return focus to the row that opened the modal, if it still exists.
    if (btn !== undefined && btn.isConnected) btn.focus();
  });
  overlay.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      const btn = pending?.btn;
      close();
      if (btn !== undefined && btn.isConnected) btn.focus();
      return;
    }
    // Trap Tab between the modal's two buttons.
    if (e.key === "Tab") {
      e.preventDefault();
      (document.activeElement === no ? yes : no).focus();
    }
  });
  yes.addEventListener("click", () => {
    if (yes.disabled || pending === null) return;
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    const { mode, slug, title, md, btn, busy, idle, targets } = pending;
    pending = null;
    overlay.hidden = true;
    btn.disabled = true;
    btn.textContent = busy;
    const done =
      mode === "trash"
        ? trashRow(slug, title, md, btn.dataset.uploadId ?? "")
        : confirmPurge(targets ?? [], mode);
    void done.catch((err: unknown) => {
      btn.disabled = false;
      btn.textContent = idle;
      setStatus(errorMessage(err), true);
    });
  });
}
