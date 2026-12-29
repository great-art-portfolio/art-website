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

/** Titles change. The file and upload ID stay together for the lifetime of
 * a work, and a later upload can reuse a purged work's filename. */
export function editBackupKey(path: string, uploadId: string): string {
  return `studio-autosave-v2|edit|${path}|${uploadId}`;
}

/** Old editors included the title slug in the key. Migrate the newest
 * matching copy in each store independently, even after a rename. */
export function migrateEditBackup(
  store: Storage,
  path: string,
  uploadId: string,
): void {
  const key = editBackupKey(path, uploadId);
  const now = Date.now();
  let newest = readBackup(store.getItem(key), now)?.savedAt ?? 0;
  let candidate: string | null = null;
  const old: { key: string; raw: string }[] = [];
  for (let i = 0; i < store.length; i++) {
    const name = store.key(i);
    if (!name?.startsWith("studio-autosave-v1|edit|")) continue;
    const [, , , file, id = ""] = name.split("|");
    if (file !== path || id !== uploadId) continue;
    const raw = store.getItem(name);
    if (raw === null) continue;
    old.push({ key: name, raw });
    const backup = readBackup(raw, now);
    if (backup && backup.savedAt > newest) {
      candidate = raw;
      newest = backup.savedAt;
    }
  }
  if (candidate !== null) store.setItem(key, candidate);
  for (const saved of old) removeSavedBackup(store, saved);
}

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
type TextValues = Partial<Record<(typeof backupTextFields)[number], string>>;
// Keep the destination with the form so choosing to restore a backup
// after a crash also restores its retry protection.
export interface PendingUpload {
  slug: string;
  id: string;
  content?: string;
  before?: string;
}

export function readUpload(saved: unknown): PendingUpload | null {
  if (
    !saved ||
    typeof saved !== "object" ||
    !("slug" in saved) ||
    typeof saved.slug !== "string" ||
    !/^[a-z0-9-]+$/.test(saved.slug) ||
    !("id" in saved) ||
    typeof saved.id !== "string" ||
    !saved.id
  )
    return null;
  const upload: PendingUpload = { slug: saved.slug, id: saved.id };
  if ("content" in saved && typeof saved.content === "string")
    upload.content = saved.content;
  if ("before" in saved && typeof saved.before === "string")
    upload.before = saved.before;
  return upload;
}

export type RoomBackup = TextValues & {
  /** Untouched helper text belongs to the photo it described. */
  suggestedAlt?: true;
  suggestedPhoto?: string;
  /** What she saw before editing, even if a reload brings a newer build. */
  original?: TextValues;
  /** Fields from a save whose outcome the browser couldn't verify yet. */
  unconfirmed?: string[];
  upload?: PendingUpload;
  /** Local IndexedDB snapshot. A retry distinguishes a submitted image
   * from a replacement picked after the last request. */
  media?: string;
  submittedPhoto?: true;
  partialDetails?: true;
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
  const unconfirmed = rec["unconfirmed"];
  if (
    Array.isArray(unconfirmed) &&
    unconfirmed.every((key) => typeof key === "string")
  )
    backup.unconfirmed = unconfirmed;
  const upload = readUpload(rec["upload"]);
  if (upload) backup.upload = upload;
  const media = rec["media"];
  if (typeof media === "string" && /^[a-f0-9-]{36}$/.test(media)) {
    backup.media = media;
    if (upload && rec["submittedPhoto"] === true) backup.submittedPhoto = true;
    if (upload && rec["partialDetails"] === true) backup.partialDetails = true;
  }
  const original = rec["original"];
  for (const key of backupTextFields) {
    const value = rec[key];
    if (typeof value !== "string") continue;
    backup[key] = value;
    if (original && typeof original === "object") {
      const before = (original as Record<string, unknown>)[key];
      if (typeof before === "string") (backup.original ??= {})[key] = before;
    }
  }
  if (backup.alt && rec["suggestedAlt"] === true) backup.suggestedAlt = true;
  if (backup.suggestedAlt && typeof rec["suggestedPhoto"] === "string")
    backup.suggestedPhoto = rec["suggestedPhoto"];
  if (typeof rec["sold"] === "boolean") backup.sold = rec["sold"];
  if (typeof rec["email"] === "boolean") backup.email = rec["email"];
  return backup;
}

/** A successful save may arrive after a reload or after a newer edit in
 * another tab. Compare each store with the submitted bytes independently. */
export function removeSavedBackup(
  store: Pick<Storage, "getItem" | "removeItem">,
  saved: { key: string; raw: string },
): void {
  if (store.getItem(saved.key) === saved.raw) store.removeItem(saved.key);
}
