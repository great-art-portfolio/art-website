/** Dev practice overlay. Local studio saves go to localStorage instead of
 * git, and the dashboard merges them over the baked list until cleared. */

import { parsePracticeOverlay } from "./schemas";
import type { PracticeOverlay, PracticePainting } from "./schemas";

export type { PracticeOverlay, PracticePainting } from "./schemas";

const KEY = "studio-practice-v1";

export class PracticeStorageError extends Error {}

function empty(): PracticeOverlay {
  return { upserts: {}, deletes: [] };
}

export function loadPracticeOverlay(): PracticeOverlay {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw === null) return empty();
    return parsePracticeOverlay(JSON.parse(raw) as unknown) ?? empty();
  } catch {
    return empty();
  }
}

function store(overlay: PracticeOverlay): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(overlay));
  } catch {
    throw new PracticeStorageError(
      "This browser couldn’t save your practice changes. Check the available storage and try again.",
    );
  }
}

export function practiceUpsert(p: PracticePainting): void {
  const overlay = loadPracticeOverlay();
  // Reordering sets the position, while editing changes only the fields.
  overlay.upserts[p.slug] = { ...overlay.upserts[p.slug], ...p };
  overlay.deletes = overlay.deletes.filter((d) => d !== p.slug);
  store(overlay);
}

export function practiceDelete(slug: string): void {
  const overlay = loadPracticeOverlay();
  delete overlay.upserts[slug];
  if (!overlay.deletes.includes(slug)) overlay.deletes.push(slug);
  store(overlay);
}

export function clearPracticeOverlay(): boolean {
  try {
    window.localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

export function practiceCount(overlay: PracticeOverlay): number {
  return Object.keys(overlay.upserts).length + overlay.deletes.length;
}
