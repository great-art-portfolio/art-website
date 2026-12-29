import { api } from "../../lib/api";
import { $ } from "../../lib/dom";
import { errorMessage } from "../../lib/errors";
import { translationPath } from "../../i18n/painting-text";
import { practiceDelete, practiceUpsert } from "../../lib/practice";
import {
  eligibleTrash,
  paintingFilePaths,
  setTrash,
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
    const { mdPath, snapshot } = row;
    if (!mdPath || !snapshot) continue;
    const current = await api.getPaintingFile(mdPath);
    const painting = eligibleTrash(current, snapshot, automatic);
    if (painting === null) continue;
    const paths = paintingFilePaths(mdPath, painting);
    const translation = translationPath(mdPath);
    if ((await api.getPaintingFile(translation)) !== null)
      paths.push(translation);
    targets.push({ mdPath, content: snapshot, paths });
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
  const list = $("edit-list");
  if (list.dataset.delWired === "1") return;
  list.dataset.delWired = "1";
  const overlay = $("row-confirm");
  const titleEl = $("row-confirm-title");
  const body = $("row-confirm-body");
  const no = $("row-confirm-no");
  const yes = $("row-confirm-yes");

  type Action = "trash" | "restore" | "purge" | "empty";
  const busy = {
    trash: "Moving…",
    restore: "Restoring…",
    purge: "Deleting…",
    empty: "Emptying…",
  };

  /** Keep the exact version she chose. A restore can put a painting back
   * on sale, so it needs the same check as a permanent deletion. */
  async function change(
    action: Action,
    rows: LocalPainting[],
  ): Promise<string> {
    const [row] = rows;
    if (!row) throw new Error("The collection changed. Please check it again.");
    const { mdPath, snapshot, title } = row;
    if (action === "trash") {
      setStatus(`Moving "${title}" to trash…`);
      await api.moveToTrash(mdPath, snapshot);
      return `Moved "${title}" to trash — 30 days to change your mind.`;
    }
    if (action === "restore") {
      setStatus(`Restoring "${title}"…`);
      const content = await api.getPaintingFile(mdPath);
      if (!content || !eligibleTrash(content, snapshot, false))
        throw new Error(
          "The trash changed. Nothing was restored. Please check the updated collection.",
        );
      await api.commitFiles(
        `Restore painting: ${title}`,
        [{ path: mdPath, blob: setTrash(content, false, null) }],
        [],
        { [mdPath]: content },
      );
      return row.draft
        ? `Restored "${title}" as a private draft. Choose a new date to schedule it.`
        : `Restored "${title}" — back in the collection.`;
    }
    setStatus(action === "empty" ? "Emptying the trash…" : "Deleting forever…");
    const done = await purgeRows(rows, action);
    if (done < rows.length)
      throw new Error(
        done === 0
          ? "Nothing was deleted. The trash changed or couldn't be checked."
          : `Deleted ${done} of ${rows.length}. The other paintings changed or couldn't be checked, so they were left alone.`,
      );
    return action === "purge"
      ? `Deleted "${title}" forever.`
      : `Emptied the trash — ${done === 1 ? "1 painting" : `${done} paintings`}, gone for good.`;
  }

  async function run(
    btn: HTMLButtonElement,
    action: Action,
    rows: LocalPainting[],
  ) {
    const idle = Array.from(btn.childNodes);
    btn.disabled = true;
    btn.textContent = busy[action];
    try {
      if (await useOverlayMode()) {
        if (!list.isConnected) return;
        for (const row of rows) {
          if (action === "restore") practiceUpsert({ ...row, publishOn: "" });
          else practiceDelete(row.slug);
        }
        renderLocalCollection();
        setStatus(
          action === "restore"
            ? "Restored to this tab’s practice list."
            : action === "trash"
              ? `Deleted "${rows[0]?.title}" from this tab's practice list.`
              : "Removed from this tab’s practice list.",
        );
        return;
      }
      if (!list.isConnected) return;
      const message = await change(action, rows);
      // If she returned while this was saving, reread her new dashboard
      // without starting another round of cleanup or changing its toast.
      await refreshCollection(
        list.isConnected && (action === "restore" || action === "trash"),
      );
      if (list.isConnected) setStatus(message);
    } catch (err) {
      if (list.isConnected) await refreshCollection(false);
      if (list.isConnected) setStatus(errorMessage(err), true);
    } finally {
      // An unchanged refresh reuses this exact button, including its icon.
      btn.disabled = false;
      btn.replaceChildren(...idle);
    }
  }

  let timer: number | null = null;
  let pending: {
    btn: HTMLButtonElement;
    action: Action;
    rows: LocalPainting[];
  } | null = null;

  const close = () => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    const selected = pending;
    pending = null;
    overlay.hidden = true;
    return selected;
  };
  const cancel = () => close()?.btn.focus();
  const arm = (
    heading: string,
    bodyText: string,
    confirm: string,
    next: NonNullable<typeof pending>,
  ) => {
    pending = next;
    titleEl.textContent = heading;
    body.textContent = bodyText;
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

  list.addEventListener("click", (e) => {
    if (!(e.target instanceof Element) || pending) return;
    const btn = e.target.closest(".row-del, .row-restore, .row-empty");
    if (
      !(btn instanceof HTMLButtonElement) ||
      btn.disabled ||
      btn.closest("[hidden]")
    )
      return;
    const current = currentRows();
    // The static cards can appear before their saved versions arrive.
    if (!current.length) {
      setStatus("The collection is loading. Please try again in a moment.");
      return;
    }
    if (btn.classList.contains("row-empty")) {
      const rows = current.filter((row) => row.trash);
      const n = rows.length;
      arm(
        "Empty trash?",
        `${n === 1 ? "1 painting" : `${n} paintings`}, gone for good. This can't be undone.`,
        "Empty trash",
        { btn, action: "empty", rows },
      );
      return;
    }
    const row = current.find(
      (r) =>
        r.mdPath === btn.dataset.md &&
        r.uploadId === btn.dataset.uploadId &&
        r.slug === btn.dataset.slug,
    );
    if (!row) return;
    if (btn.classList.contains("row-restore")) {
      void run(btn, "restore", [row]);
    } else if (row.trash) {
      arm(
        "Delete forever?",
        `"${row.title}" and its photo are gone for good. This can't be undone.`,
        "Delete forever",
        { btn, action: "purge", rows: [row] },
      );
    } else {
      arm(
        "Move to trash?",
        `This removes "${row.title}" from the site. Anything in trash restores in one tap, for 30 days.`,
        "Move to trash",
        { btn, action: "trash", rows: [{ ...row }] },
      );
    }
  });
  no.addEventListener("click", cancel);
  overlay.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      cancel();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      (document.activeElement === no ? yes : no).focus();
    }
  });
  yes.addEventListener("click", () => {
    if (yes.disabled || pending === null) return;
    const { btn, action, rows } = pending;
    close();
    void run(btn, action, rows);
  });
}
