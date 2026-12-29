import { api } from "../../lib/api";
import { parsePainting } from "../../lib/painting-edit";
import {
  isPublishDue,
  parseAlerts,
  publishDue,
  todayKey,
} from "../../lib/painting-edit";
import { setStatus } from "./common";
import type { LocalPainting } from "./collection";

/**
 * Publishes scheduled drafts whose date has arrived, in one commit. Each file
 * is re-read first so a stale row can't publish something already live,
 * trashed, or rescheduled. If the commit fails, the drafts stay as they were.
 */
export async function publishDueRows(
  rows: LocalPainting[],
  active: () => boolean,
): Promise<LocalPainting[]> {
  const today = todayKey();
  const due = rows.filter(
    (r) =>
      r.draft &&
      !r.trash &&
      r.mdPath !== "" &&
      isPublishDue(r.publishOn, today),
  );
  if (due.length === 0) return rows;
  const flipped = new Map<string, string>();
  const expected: Record<string, string> = {};
  let hasAlerts = false;
  for (const r of due) {
    const content = await api.getPaintingFile(r.mdPath);
    if (!active()) return rows;
    if (content === null) continue;
    const parsed = parsePainting(content);
    if (
      !parsed ||
      parsed.uploadId !== r.uploadId ||
      !parsed.draft ||
      parsed.trash
    )
      continue;
    if (!isPublishDue(parsed.publishOn, today)) continue;
    expected[r.mdPath] = content;
    flipped.set(r.mdPath, publishDue(content, today));
    if (parseAlerts(parsed.alertOnPublish).email) hasAlerts = true;
  }
  if (flipped.size > 0) {
    const names = due
      .filter((r) => flipped.has(r.mdPath))
      .map((r) => `"${r.title}"`)
      .join(", ");
    await api.commitFiles(
      flipped.size === 1
        ? `Publish scheduled painting: ${names}`
        : `Publish ${flipped.size} scheduled paintings: ${names}`,
      [...flipped].map(([path, blob]) => ({ path, blob })),
      [],
      expected,
    );
    if (!active()) return rows;
    const sent = hasAlerts
      ? " Your email list will be notified once the pages are live."
      : "";
    setStatus(
      flipped.size === 1
        ? `Published ${names} — live in a few minutes.${sent}`
        : `Published ${flipped.size} scheduled paintings — live in a few minutes.${sent}`,
    );
  }
  return rows.map((r) => {
    const snapshot = flipped.get(r.mdPath);
    return snapshot ? { ...r, snapshot, draft: false, publishOn: "" } : r;
  });
}
