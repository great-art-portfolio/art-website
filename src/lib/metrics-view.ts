import { parseSlugHistory } from "./painting-edit";

type PaintingName = { slug: string; slugHistory?: string | undefined };

/** Cloudflare groups counts by URL. Give each current address to its
 * current painting. Only roll an old address into the total if exactly
 * one work claims it and no painting uses that address today. */
export function paintingViewCounts(
  paintings: readonly PaintingName[],
  views: readonly { slug: string; views: number }[],
): Map<string, number> {
  const current = new Set(paintings.map((p) => p.slug));
  const aliases = new Map<string, string | null>();
  for (const p of paintings) {
    for (const old of parseSlugHistory(p.slugHistory ?? "")) {
      if (!current.has(old)) aliases.set(old, aliases.has(old) ? null : p.slug);
    }
  }
  const totals = new Map<string, number>();
  for (const { slug, views: count } of views) {
    const owner = current.has(slug) ? slug : aliases.get(slug);
    if (owner) totals.set(owner, (totals.get(owner) ?? 0) + count);
  }
  return totals;
}

/** Plain-words helpers for the studio's Metrics page. */

/** "Up from about 50 the month before." — or "" with nothing to compare. */
export function trendSentence(now: number, before: number): string {
  if (before === 0) return now === 0 ? "" : "Nothing to compare with yet.";
  const change = (now - before) / before;
  if (Math.abs(change) < 0.1) return "About the same as the month before.";
  return `${change > 0 ? "Up" : "Down"} from about ${before.toLocaleString()} the month before.`;
}

/** "Canada" from "CA"; the code itself when the browser can't name it. */
export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function deviceLabel(kind: "phone" | "computer" | "tablet"): string {
  return kind === "phone"
    ? "Phones"
    : kind === "tablet"
      ? "Tablets"
      : "Computers";
}

/** "Oct 21" from "2026-10-21", read as a calendar day (no time zone shift). */
export function dayLabel(date: string): string {
  const parts = date.split("-");
  if (parts.length !== 3) return date;
  const [y, m, d] = parts.map(Number);
  if (
    y === undefined ||
    m === undefined ||
    d === undefined ||
    !Number.isFinite(y) ||
    !Number.isFinite(m) ||
    !Number.isFinite(d)
  ) {
    return date;
  }
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** "about 50 visits", "1 visit", "no visits". */
export function visitsLabel(n: number): string {
  if (n === 0) return "no visits";
  if (n === 1) return "1 visit";
  return `about ${n.toLocaleString()} visits`;
}

/** Bars for a viewBox `width` × `height`: one slot per day with a 2px gap,
 * heights against the busiest day. A day with no visits has no bar. */
export function bars(
  values: readonly number[],
  width = 300,
  height = 80,
): Array<{ x: number; y: number; w: number; h: number }> {
  const slot = width / Math.max(1, values.length);
  const gap = Math.min(2, slot / 3);
  const top = Math.max(1, ...values);
  return values.map((v, i) => {
    const h = v <= 0 ? 0 : Math.max(2, (v / top) * height);
    return { x: i * slot + gap / 2, y: height - h, w: slot - gap, h };
  });
}
