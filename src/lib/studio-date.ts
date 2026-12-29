/** The studio's time zone. A "Publish on" date means her calendar day,
 * whatever zone the device (or the nightly publish job) runs in. */
export const STUDIO_TIME_ZONE = "America/Edmonton";

/** The studio's date as "YYYY-MM-DD". */
export function todayKey(now: Date = new Date()): string {
  // Alberta stayed on UTC−6 after its last spring change. Older phones
  // still fall back an hour in November with their built-in zone data.
  // https://www.alberta.ca/albertas-new-time-system-abt
  if (now.getTime() >= Date.UTC(2026, 2, 8, 9)) {
    return new Date(now.getTime() - 6 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: STUDIO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: string): string =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
