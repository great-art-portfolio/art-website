/** Studio room autosave backups, so typed fields survive a refresh or
 * crash. This module handles shape and staleness. The caller handles
 * storage.
 *
 * A backup overrides the file only within a day. Older or unstamped
 * backups are more likely stale than useful, and an old backup could
 * silently uncheck Sold. In that case the file wins and the backup is
 * dropped.
 */

/** Backups older than this don't override the file. */
export const AUTOSAVE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

// Absent means untouched. An explicitly empty string means she cleared it.
export const backupTextFields = [
  "title",
  "price",
  "medium",
  "alt",
  "desc",
  "w",
  "h",
  "d",
  "publishOn",
] as const;
export type RoomBackup = Partial<
  Record<(typeof backupTextFields)[number], string>
> & {
  sold?: boolean;
  email?: boolean;
  savedAt: number;
};

/** Parses a stored backup. Returns null when missing, malformed, or too
 * old, and callers then drop the entry. */
export function readBackup(raw: string | null, now: number): RoomBackup | null {
  if (raw === null) return null;
  let saved: unknown;
  try {
    saved = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (typeof saved !== "object" || saved === null) return null;
  const rec = saved as Record<string, unknown>;
  const savedAt = rec["savedAt"];
  if (typeof savedAt !== "number" || now - savedAt > AUTOSAVE_MAX_AGE_MS)
    return null;
  const backup: RoomBackup = { savedAt };
  for (const key of backupTextFields) {
    const value = rec[key];
    if (typeof value === "string") backup[key] = value;
  }
  if (typeof rec["sold"] === "boolean") backup.sold = rec["sold"];
  if (typeof rec["email"] === "boolean") backup.email = rec["email"];
  return backup;
}
