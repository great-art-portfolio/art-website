import { normalizePublishOn, todayKey } from "./painting-edit.ts";

export const BANNER_PATH = "src/content/announcement.txt";
export const BANNER_CONFLICT =
  "The banner changed since you opened it. Nothing was saved. Copy any words you want to keep, then reload to check the latest banner.";

/** A single homepage note. Its optional dates are inclusive in Calgary.
 * Older notes have only the expires line, or just the announcement. */
export interface Banner {
  text: string;
  starts?: string;
  expires: string | null;
}

export function parseAnnouncement(raw: string): Banner {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const readDate = (key: string) => {
    const line = lines[0]?.trim();
    if (!line?.startsWith(key + ":")) return null;
    const date = line.slice(key.length + 1).trim();
    if (!date || normalizePublishOn(date) !== date) return null;
    lines.shift();
    return date;
  };
  const starts = readDate("starts");
  const expires = readDate("expires");
  return {
    text: lines.join("\n").trim(),
    ...(starts ? { starts } : {}),
    expires,
  };
}

export function formatAnnouncement(
  text: string,
  expires: string | null,
  starts = "",
): string {
  const body = text.trim().slice(0, 280);
  if (body === "") return "";
  return [starts && `starts: ${starts}`, expires && `expires: ${expires}`, body]
    .filter(Boolean)
    .join("\n");
}

/** Count calendar days including the first day. UTC arithmetic keeps a
 * daylight saving transition from changing which date we get. */
export function expiryForDuration(days: number, first = todayKey()): string {
  const end = new Date(first + "T00:00:00Z");
  end.setUTCDate(end.getUTCDate() + days - 1);
  return end.toISOString().slice(0, 10);
}

export function isExpired(
  expires: string | null,
  today: string = todayKey(),
): boolean {
  return expires !== null && today > expires;
}

export function bannerStatus(
  { text, starts, expires }: Banner,
  today = todayKey(),
): string {
  if (!text) return "No banner showing right now.";
  const display = (day: string) =>
    new Date(day + "T00:00:00Z").toLocaleDateString("en-CA", {
      timeZone: "UTC",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  if (expires && expires < today)
    return `Ended ${display(expires)}. Hidden on the site.`;
  if (starts && starts > today) {
    if (starts === expires) return `Scheduled for ${display(starts)} only.`;
    return `Scheduled from ${display(starts)}${expires ? " through " + display(expires) : " with no end date"}.`;
  }
  if (expires === today) return "Showing now. Today is the last day.";
  return expires
    ? `Showing now through ${display(expires)}.`
    : "Showing now, with no end date.";
}
