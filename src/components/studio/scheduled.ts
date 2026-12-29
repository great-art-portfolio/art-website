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
 * trashed, or rescheduled. Return the exact files we saw or published so
 * the dashboard uses the same version for display and confirmation.
 */
export async function publishDueRows(
  rows: LocalPainting[],
  active: () => boolean,
): Promise<Map<string, string | null>> {
  const latest = new Map<string, string | null>();
  const today = todayKey();
  const due = rows.filter(
    (r) =>
      r.draft &&
      !r.trash &&
      r.mdPath !== "" &&
      isPublishDue(r.publishOn, today),
  );
  const files: { path: string; blob: string }[] = [];
  const names: string[] = [];
  const expected: Record<string, string> = {};
  let hasAlerts = false;
  for (const r of due) {
    const content = await api.getPaintingFile(r.mdPath);
    if (!active()) return latest;
    latest.set(r.mdPath, content);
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
    files.push({ path: r.mdPath, blob: publishDue(content, today) });
    names.push(`"${parsed.title}"`);
    if (parseAlerts(parsed.alertOnPublish).email) hasAlerts = true;
  }
  if (files.length > 0) {
    await api.commitFiles(
      files.length === 1
        ? `Publish scheduled painting: ${names[0]}`
        : `Publish ${files.length} scheduled paintings: ${names.join(", ")}`,
      files,
      [],
      expected,
    );
    if (!active()) return latest;
    for (const file of files) latest.set(file.path, file.blob);
    const sent = hasAlerts
      ? " Your email list will be notified once the pages are live."
      : "";
    setStatus(
      files.length === 1
        ? `Published ${names[0]} — live in a few minutes.${sent}`
        : `Published ${files.length} scheduled paintings — live in a few minutes.${sent}`,
    );
  }
  return latest;
}
