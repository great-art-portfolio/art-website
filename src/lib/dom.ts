/** Element types for known ids, so lookups return the concrete type and
 * `.value` typechecks without a cast. Narrow dynamic ids with
 * `instanceof`. */
export interface ElementMap {
  // Studio collection, banner, and guide pages.
  "admin-status": HTMLElement;
  "collection-dev": HTMLElement;
  "collection-refresh": HTMLButtonElement;
  "edit-list": HTMLElement;
  "collection-search": HTMLInputElement;
  "key-note": HTMLElement;
  "collection-search-wrap": HTMLElement;
  "collection-search-none": HTMLElement;
  "local-collection": HTMLElement;
  "row-confirm": HTMLElement;
  "row-confirm-title": HTMLElement;
  "row-confirm-body": HTMLElement;
  "row-confirm-no": HTMLButtonElement;
  "row-confirm-yes": HTMLButtonElement;
  "practice-reset": HTMLButtonElement;
  // Metrics page (admin/metrics.astro).
  "stats-retry": HTMLButtonElement;
  "stats-body": HTMLElement;
  "stats-note": HTMLElement;
  "stats-total": HTMLElement;
  "f-announce": HTMLInputElement;
  "f-start": HTMLInputElement;
  "f-end": HTMLInputElement;
  "f-duration": HTMLSelectElement;
  "announce-save": HTMLButtonElement;
  "announce-clear": HTMLButtonElement;
  "announce-meta": HTMLElement;
  // Artist plaque and Instagram card (admin/qr-codes.astro).
  "plaque-print": HTMLButtonElement;
  "plaque-pdf": HTMLButtonElement;
  "plaque-ig-add": HTMLButtonElement;
  "plaque-ig-edit": HTMLButtonElement;
  "plaque-ig-remove": HTMLButtonElement;
  "plaque-ig-link": HTMLAnchorElement;
  "plaque-ig-form": HTMLFormElement;
  "plaque-ig-input": HTMLInputElement;
  "plaque-ig-save": HTMLButtonElement;
  "plaque-ig-cancel": HTMLButtonElement;
  "plaque-ig-preview-link": HTMLAnchorElement;
  "plaque-ig-card-link": HTMLAnchorElement;
  "plaque-ig-print": HTMLButtonElement;
  // Mailing list and broadcast (admin/email.astro).
  "list-add": HTMLFormElement;
  "list-add-email": HTMLInputElement;
  "list-add-send": HTMLButtonElement;
  "list-search": HTMLInputElement;
  "list-newer": HTMLButtonElement;
  "list-older": HTMLButtonElement;
  "email-send": HTMLButtonElement;
  "email-subject": HTMLInputElement;
  "email-body": HTMLTextAreaElement;
  "email-preview-body": HTMLIFrameElement;
  "flag-email": HTMLElement;
  "flag-push": HTMLElement;
  "flag-social": HTMLElement;
  "lang-choices": HTMLFieldSetElement;
  "lang-save": HTMLButtonElement;
  "admin-token": HTMLInputElement;
  "cap-sw": HTMLElement;
  "cap-sync": HTMLElement;
  "cap-net": HTMLElement;
  // Studio rooms (PaintingDetail.astro). `de-` ids are the editor form and
  // `pv-` ids are the live preview.
  main: HTMLElement;
  "ar-stage": HTMLElement;
  "wall-camera": HTMLDialogElement;
  "wall-feed": HTMLVideoElement;
  "wall-file": HTMLInputElement;
  "wall-still": HTMLImageElement;
  "wall-art": HTMLImageElement;
  "wall-share": HTMLButtonElement;
  "wall-size": HTMLInputElement;
  "de-photo": HTMLInputElement;
  "de-photo-empty": HTMLElement;
  "de-photo-preview": HTMLImageElement;
  "de-photo-tools": HTMLElement;
  "de-rotate-90": HTMLButtonElement;
  "de-rotate-270": HTMLButtonElement;
  "de-photo-meta": HTMLElement;
  "de-replace": HTMLButtonElement;
  "de-fix": HTMLButtonElement;
  // Crop & adjust dialog (PhotoFix.ts).
  "photo-fix": HTMLDialogElement;
  "pf-hint": HTMLElement;
  "pf-stage": HTMLElement;
  "pf-canvas": HTMLCanvasElement;
  "pf-loupe": HTMLCanvasElement;
  "pf-shade": SVGPathElement;
  "pf-edge": SVGPolygonElement;
  "pf-overlay": SVGSVGElement;
  "pf-find": HTMLButtonElement;
  "pf-whole": HTMLButtonElement;
  "pf-bright": HTMLInputElement;
  "pf-warm": HTMLInputElement;
  "pf-contrast": HTMLInputElement;
  "pf-reset": HTMLButtonElement;
  "pf-cancel": HTMLButtonElement;
  "pf-done": HTMLButtonElement;
  "de-replace-file": HTMLInputElement;
  "de-ar-waiting": HTMLElement;
  "pv-title": HTMLElement;
  "pv-price": HTMLElement;
  "pv-meta": HTMLElement;
  "pv-desc": HTMLElement;
  "de-title": HTMLInputElement;
  "de-price": HTMLInputElement;
  "de-w": HTMLInputElement;
  "de-h": HTMLInputElement;
  "de-d": HTMLInputElement;
  "de-medium": HTMLInputElement;
  "de-alt": HTMLInputElement;
  "de-desc": HTMLTextAreaElement;
  "de-suggest": HTMLElement;
  "de-suggest-notes": HTMLInputElement;
  "de-suggest-go": HTMLButtonElement;
  "de-suggest-status": HTMLElement;
  "de-suggest-out": HTMLElement;
  "de-suggest-titles": HTMLElement;
  "de-suggest-desc": HTMLElement;
  "de-suggest-use-desc": HTMLButtonElement;
  "de-save-draft": HTMLButtonElement;
  "de-publish": HTMLButtonElement;
  "de-save": HTMLButtonElement;
  "de-visibility": HTMLButtonElement;
  "de-del": HTMLButtonElement;
  "de-sold": HTMLInputElement;
  "de-publish-on": HTMLInputElement;
  "de-notify-email": HTMLInputElement;
  "de-status": HTMLElement;
  "de-share": HTMLElement;
  "de-share-hint": HTMLElement;
  "de-share-text": HTMLTextAreaElement;
  "de-share-send": HTMLButtonElement;
  "de-share-photo": HTMLButtonElement;
  "de-share-copy": HTMLButtonElement;
  "de-share-status": HTMLElement;
  "de-confirm": HTMLElement;
  "de-confirm-body": HTMLElement;
  "de-confirm-no": HTMLButtonElement;
  "de-confirm-yes": HTMLButtonElement;
}

/** Throwing lookup: known ids come back with their concrete type. */
export function $<K extends keyof ElementMap>(id: K): ElementMap[K];
export function $(id: string): HTMLElement;
export function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (el === null) throw new Error(`Missing #${id}`);
  return el;
}

/** Nullable lookup: known ids come back with their concrete type. */
export function maybe<K extends keyof ElementMap>(id: K): ElementMap[K] | null;
export function maybe(id: string): HTMLElement | null;
export function maybe(id: string): HTMLElement | null {
  return document.getElementById(id);
}

/** Nullable button lookup, narrowed with `instanceof`. */
export function maybeButton(id: string): HTMLButtonElement | null {
  const el = document.getElementById(id);
  return el instanceof HTMLButtonElement ? el : null;
}

/** True on localhost, where publishing and analytics aren't available. */
export function isLocalPreview(): boolean {
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1";
}

/** Studio room mode from `#main data-mode`. Null outside the rooms. */
export type StudioMode = "edit" | "draft";

export function studioMode(main: HTMLElement): StudioMode | null {
  const mode = main.dataset.mode;
  return mode === "edit" || mode === "draft" ? mode : null;
}
