/** Read the live element on each call. A client-side navigation can replace
 * both the page's language and its data without reloading its scripts. */
export function readJsonMap(raw = "{}"): Map<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw);
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      return new Map(Object.entries(value));
    }
  } catch {
    // A malformed attribute has no usable entries.
  }
  return new Map();
}

export function pageMessage(elementId: string, key: string): string {
  const msg = readJsonMap(document.getElementById(elementId)?.dataset.msgs).get(
    key,
  );
  return typeof msg === "string" ? msg : "";
}
