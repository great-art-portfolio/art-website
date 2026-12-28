import {
  BANNER_PATH,
  bannerStatus,
  expiryForDuration,
  formatAnnouncement,
  parseAnnouncement,
  type Banner,
} from "../lib/banner";
import {
  api,
  ApiError,
  getApiToken,
  publishingKeyExpiry,
  setApiToken,
} from "../lib/api";
import { $, isLocalPreview, maybe, maybeButton } from "../lib/dom";
import { drawerOpen, wireDrawer, wireDrawers } from "../lib/drawer";
import { errorMessage } from "../lib/errors";
import {
  parseBakedCollection,
  parseBannerPreview,
  type BakedRow,
} from "../lib/schemas";
import { translationFor, type TranslationFile } from "../lib/translations";
import { parseTranslationFile, translationPath } from "../i18n/painting-text";
import {
  INSTAGRAM_PATH,
  parseInstagram,
  readInstagram,
  type ParsedInstagram,
} from "../lib/instagram";
import { keyWarning } from "../lib/key-expiry";
import { renderPlaquePdf } from "../lib/plaque-pdf";
import {
  SEARCH_FROM,
  matchesSearch,
  studioRowHtml as rowHtml,
  viewsLabel,
} from "../lib/studio-rows";
import {
  compareGalleryOrder,
  groupByAvailability,
  slugifyTitle,
} from "../lib/site";
import { parsePainting, setOrder } from "../lib/painting-edit";
import {
  clearPracticeOverlay,
  loadPracticeOverlay,
  practiceCount,
  practiceDelete,
  practiceUpsert,
  type PracticeOverlay,
} from "../lib/practice";
import {
  eligibleTrash,
  trashExpired,
  isPublishDue,
  paintingFilePaths,
  parseAlerts,
  publishDue,
  setTrash,
  todayKey,
} from "../lib/painting-edit";
import { reportError } from "../lib/report";

/** Studio dashboard: the collection list, banner editor, and gallery ordering.
 * Painting rooms live on their own routes. */

let statusTimer = 0;
/** Shows a toast that dismisses itself. The fade is opacity-only so reduced
 * motion keeps it. One timer drives both phases, so a new message cancels a
 * fade-out in progress. */
function setStatus(msg: string, isError = false, durationMs = 6000): void {
  // Agents see every error she was shown (pnpm logs --event studio.shown).
  if (isError) reportError("studio.shown", new Error(msg), {}, "warn");
  const el = maybe("admin-status");
  if (el === null) return;
  window.clearTimeout(statusTimer);
  el.classList.remove("toast-out");
  el.textContent = msg;
  el.dataset.tone = isError ? "error" : "ok";
  el.classList.remove("toast-in");
  void el.offsetWidth;
  el.classList.add("toast-in");
  statusTimer = window.setTimeout(() => {
    const live = document.getElementById("admin-status");
    if (live === null) return;
    live.classList.add("toast-out");
    statusTimer = window.setTimeout(() => {
      const gone = document.getElementById("admin-status");
      if (gone === null) return;
      gone.textContent = "";
      gone.classList.remove("toast-in", "toast-out");
    }, 260);
  }, durationMs);
}

/** Restarts the opacity fade-in animation on an element. */
function fadeIn(el: HTMLElement): void {
  el.classList.remove("fade-in");
  void el.offsetWidth;
  el.classList.add("fade-in");
}

/** Unhides an element with a fade. Already-visible elements are left alone. */
function reveal(el: HTMLElement): void {
  if (el.hidden) {
    el.hidden = false;
    fadeIn(el);
  }
}

/** True when saves should go to the localStorage practice overlay. A stored
 * token commits for real, and under `pnpm dev:studio` the local content API
 * writes the working tree without one. */
async function useOverlayMode(): Promise<boolean> {
  if (!isLocalPreview() || getApiToken() !== "") return false;
  return !(await api.localBackend());
}

/** `/api/status` is public, so it doubles as the API-presence probe. */
async function apiReachable(): Promise<boolean> {
  try {
    await api.status();
    return true;
  } catch {
    return false;
  }
}

interface LocalPainting {
  slug: string;
  title: string;
  price: number;
  sold: boolean;
  draft: boolean;
  /** Scheduled go-live ("YYYY-MM-DD", "" when none). */
  publishOn: string;
  /** trashedAt is "YYYY-MM-DD", or "" when never trashed. */
  trash: boolean;
  trashedAt: string;
  trashSnapshot?: string;
  building?: boolean;
  image: string;
  alt: string;
  description: string;
  widthIn: string;
  heightIn: string;
  depthIn: string;
  medium: string;
  /** Repo path for live deletes ("" for unsaved practice rows). */
  mdPath: string;
  /** Views over the past 30 days. 0 when unknown, which hides the count. */
  views: number;
  /** Gallery position from `order:` frontmatter. Null until first reordered. */
  order: number | null;
}

/** Collection baked into the page, seeded once per visit. The practice
 * overlay merges over it. */
let localRows: LocalPainting[] | null = null;
/** Git updates before the static pages. Match both file and URL so an
 * old URL reused by a different painting never opens the wrong room. */
let builtPages: Map<string, BakedRow> | null = null;
let pageCheck = 0;

function pageReady(row: LocalPainting, baked: BakedRow | undefined): boolean {
  return (
    !!baked &&
    baked.slug === row.slug &&
    !baked.trash &&
    baked.draft === row.draft
  );
}

function waitForPages(
  list: HTMLElement,
  rows: LocalPainting[],
  attempt = 0,
): void {
  window.clearTimeout(pageCheck);
  if (!rows.some((row) => row.building)) return;
  // Re-read only the built page. No GitHub calls or publishing side effects.
  pageCheck = window.setTimeout(
    async () => {
      const active = () => list.isConnected && rows === lastRenderedRows;
      if (!active()) return;
      try {
        if (document.visibilityState === "visible") {
          const res = await fetch("/admin", {
            cache: "no-store",
            redirect: "error",
          });
          if (res.ok) {
            const doc = new DOMParser().parseFromString(
              await res.text(),
              "text/html",
            );
            const baked = parseBakedCollection(
              doc.getElementById("local-collection")?.textContent ?? "",
            );
            if (!active()) return;
            if (baked) {
              builtPages = new Map(baked.map((row) => [row.mdPath, row]));
              let changed = false;
              for (const row of rows) {
                const ready = builtPages.get(row.mdPath);
                if (row.building && ready && pageReady(row, ready)) {
                  row.building = false;
                  row.image = ready.image;
                  changed = true;
                }
              }
              if (changed) return renderRows(rows);
            }
          }
        }
      } catch {
        // A deployment or network change can interrupt this optional refresh.
      }
      if (active()) waitForPages(list, rows, attempt + 1);
    },
    attempt < 12 ? 10000 : 60000,
  );
}

/** Normalizes baked rows for editing. Numeric dimensions become strings. */
function seedLocalRows(raw: BakedRow[]): LocalPainting[] {
  const dim = (v: number | null): string =>
    v !== null && Number.isFinite(v) && v > 0 ? String(v) : "";
  return raw
    .filter((r) => r.title !== "")
    .map((r) => ({
      slug: r.slug,
      title: r.title,
      price: r.price,
      sold: r.sold,
      draft: r.draft,
      publishOn: r.publishOn,
      trash: r.trash,
      trashedAt: r.trashedAt,
      image: r.image,
      alt: r.alt,
      description: r.description,
      widthIn: dim(r.widthIn),
      heightIn: dim(r.heightIn),
      depthIn: dim(r.depthIn),
      // The baked list doesn't include medium.
      medium: "",
      mdPath: r.mdPath,
      views: 0,
      order: r.order,
    }));
}

/** Practice overlay: deletes drop rows, upserts replace or append by slug. */
function mergePractice(
  rows: LocalPainting[],
  overlay: PracticeOverlay,
): LocalPainting[] {
  const gone = new Set(overlay.deletes);
  const kept = rows.filter((r) => !gone.has(r.slug));
  for (const p of Object.values(overlay.upserts)) {
    const at = kept.findIndex((r) => r.slug === p.slug);
    const prev = at >= 0 ? kept[at] : undefined;
    const row: LocalPainting = {
      ...p,
      // Practice rows skip trash — Delete drops them from the overlay.
      trash: false,
      trashedAt: "",
      image: prev?.image ?? "",
      mdPath: prev?.mdPath ?? "",
      views: prev?.views ?? 0,
      order: p.order ?? prev?.order ?? null,
    };
    if (at >= 0) {
      kept[at] = row;
    } else {
      kept.push(row);
    }
  }
  return kept;
}

/** Renders the baked collection merged with the practice overlay, without
 * the API. Returns false when the page has no baked list. */
function renderLocalCollection(): boolean {
  if (localRows === null) {
    const el = document.getElementById("local-collection");
    if (el === null) return false;
    const baked = parseBakedCollection(el.textContent ?? "");
    if (baked === null) return false;
    localRows = seedLocalRows(baked);
    // The static markup already shows these rows. Recording the key keeps
    // the first render from swapping in identical HTML, which flickers photos.
    if (lastRowsKey === null) lastRowsKey = rowsKey(localRows);
  }
  const overlay = loadPracticeOverlay();
  // Practice has no backend to publish to, so due drafts show as live for
  // this visit only.
  const today = todayKey();
  const merged = mergePractice(localRows, overlay).map((r) =>
    r.draft && !r.trash && isPublishDue(r.publishOn, today)
      ? { ...r, draft: false, publishOn: "" }
      : r,
  );
  renderRows(merged);
  // Practice saves stay in this browser. Only local previews reach here.
  reveal($("collection-dev"));
  const reset = $("practice-reset");
  reset.hidden = practiceCount(overlay) === 0;
  if (reset.dataset.wired !== "1") {
    reset.dataset.wired = "1";
    reset.addEventListener("click", () => {
      clearPracticeOverlay();
      setStatus("Practice changes cleared — back to the repo list.");
      renderLocalCollection();
    });
  }
  return true;
}

/** Seeds the rows key from the baked list so an identical API response skips
 * the rebuild, which would flicker every photo. */
function seedRowsKey(): void {
  if (lastRowsKey !== null) return;
  const el = document.getElementById("local-collection");
  if (el === null) return;
  const baked = parseBakedCollection(el.textContent ?? "");
  // If the baked list doesn't parse, the API render rebuilds unconditionally.
  if (baked !== null) lastRowsKey = rowsKey(seedLocalRows(baked));
}

/** Signature of the rendered fields in display order, used to skip renders
 * that would change nothing. */
function rowsKey(rows: LocalPainting[]): string {
  return JSON.stringify(
    [...rows]
      .sort(compareGalleryOrder)
      .map((r) => [
        r.slug,
        r.title,
        r.price,
        r.sold,
        r.draft,
        r.publishOn,
        r.trash,
        r.trashedAt,
        r.image,
        r.mdPath,
        r.building === true,
        r.order,
      ]),
  );
}

/** Key of what the list currently shows (null until the first render). */
let lastRowsKey: string | null = null;

/** Rows behind the current render, for drag-to-reorder lookups. */
let lastRenderedRows: LocalPainting[] = [];

/** Fills the empty mini-QR placeholders beside each row's QR link. The
 * placeholders are in the row markup and sized by CSS, so filling them
 * doesn't shift layout. If a code fails to build, the plain link remains. */
async function fillRowQrs(list: Element): Promise<void> {
  const empty: Element[] = [];
  for (const el of list.querySelectorAll(".qr-mini:empty")) {
    const actions = el.closest(".row-actions");
    const link = actions?.querySelector(".row-qr");
    // The link points at the card, `#qr-<slug>`.
    const slug = (
      (link?.getAttribute("href") ?? "").split("#")[1] ?? ""
    ).replace(/^qr-/, "");
    if (slug === "") continue;
    empty.push(el);
    el.setAttribute("data-slug", slug);
  }
  if (empty.length === 0) return;
  try {
    // Imported lazily because the studio dev server sometimes fails to
    // pre-bundle the generator, and a top-level import failure would break
    // the panel.
    const { paintingPageUrl, qrSvg } = await import("../lib/qr");
    for (const el of empty) {
      const slug = el.getAttribute("data-slug") ?? "";
      el.innerHTML = qrSvg(paintingPageUrl(slug), 0);
    }
  } catch {
    // Leave the plain link.
  }
}

/** Studio search: once the list is long, a box filters every group by
 * title. Folds with a match open while she searches and go back to how
 * she left them when the box is cleared. */
function searchQuery(): string {
  return maybe("collection-search")?.value.trim() ?? "";
}

function applySearch(list: HTMLElement): void {
  const wrap = maybe("collection-search-wrap");
  if (wrap === null) return;
  const cards = list.querySelectorAll(".row-card");
  const long = cards.length > SEARCH_FROM;
  wrap.hidden = !long;
  const query = long ? searchQuery() : "";
  let shown = 0;
  for (const card of cards) {
    if (!(card instanceof HTMLElement)) continue;
    const title =
      card.querySelector(".row-del")?.getAttribute("data-title") ?? "";
    card.hidden = query !== "" && !matchesSearch(title, query);
    if (!card.hidden) shown += 1;
  }
  for (const group of list.querySelectorAll("[data-group]")) {
    if (!(group instanceof HTMLElement)) continue;
    const any = group.querySelector(".row-card:not([hidden])") !== null;
    group.hidden = query !== "" && !any;
    if (group instanceof HTMLDetailsElement) {
      if (query !== "" && any) {
        if (group.dataset.openBefore === undefined)
          group.dataset.openBefore = group.open ? "1" : "0";
        group.open = true;
      } else if (query === "" && group.dataset.openBefore !== undefined) {
        group.open = group.dataset.openBefore === "1";
        delete group.dataset.openBefore;
      }
    }
  }
  $("collection-search-none").hidden = query === "" || shown > 0;
}

function wireSearch(list: HTMLElement): void {
  const input = maybe("collection-search");
  if (input === null || input.dataset.wired === "1") return;
  input.dataset.wired = "1";
  input.addEventListener("input", () => applySearch(list));
}

/** Available sits on top, with Drafts, Sold, and Trash in folds below.
 * Only Available and Sold can be dragged to reorder. */
function renderRows(rows: LocalPainting[]): void {
  const list = $("edit-list");
  $("collection-refresh").hidden = true;
  lastRenderedRows = rows;
  waitForPages(list, rows);
  // These are idempotent, so they also cover the server-rendered first paint.
  wireReorder(list);
  wireReorderHint(list);
  wireDrawers(list, "details");
  wireSearch(list);
  // Fill QRs before the unchanged-rows early return, or the server-rendered
  // rows would never get theirs.
  void fillRowQrs(list);
  const key = rowsKey(rows);
  if (key === lastRowsKey) {
    applySearch(list);
    return;
  }
  lastRowsKey = key;
  if (rows.length === 0) {
    list.innerHTML =
      '<p class="list-plain">Nothing here yet — tap Add painting above.</p>';
    applySearch(list);
    return;
  }
  // Keep each fold's open state across the swap. A fold mid-animation counts
  // as its target state. New folds use their markup default.
  const foldOpen = new Map<string, boolean>();
  for (const el of list.querySelectorAll("details[data-group]")) {
    if (el instanceof HTMLDetailsElement && el.dataset.group !== undefined) {
      foldOpen.set(el.dataset.group, drawerOpen(el));
    }
  }
  const byTitle = (a: LocalPainting, b: LocalPainting): number =>
    a.title.localeCompare(b.title);
  const live = rows.filter((r) => !r.trash);
  const trashed = [...rows].filter((r) => r.trash).sort(byTitle);
  const drafts = [...live].filter((r) => r.draft).sort(byTitle);
  const groups = groupByAvailability(live.filter((r) => !r.draft));
  const available = [...groups.available].sort(compareGalleryOrder);
  const sold = [...groups.sold].sort(compareGalleryOrder);
  let html =
    `<div class="list-group" data-group="available">` +
    `<ul class="group-rows">` +
    (available.length === 0
      ? `<li class="list-plain">Nothing available right now.</li>`
      : available.map(rowHtml).join("")) +
    `</ul></div>`;
  if (drafts.length > 0) {
    html +=
      `<details class="drafts-fold" data-group="drafts" open>` +
      `<summary>${drafts.length === 1 ? "1 draft" : `${drafts.length} drafts`}</summary>` +
      `<ul class="group-rows">` +
      drafts.map(rowHtml).join("") +
      `</ul></details>`;
  }
  if (sold.length > 0) {
    html +=
      `<details class="sold-fold" data-group="sold" open>` +
      `<summary>${sold.length === 1 ? "1 sold" : `${sold.length} sold`}</summary>` +
      `<ul class="group-rows">` +
      sold.map(rowHtml).join("") +
      `</ul></details>`;
  }
  if (trashed.length > 0) {
    html +=
      `<details class="trash-fold" data-group="trash">` +
      `<summary>${trashed.length === 1 ? "1 trashed" : `${trashed.length} trashed`}</summary>` +
      `<div class="fold-tools">` +
      `<button type="button" class="row-empty">Empty trash</button>` +
      `</div>` +
      `<p class="hint">Anything here over 30 days old clears itself. Deleted forever is forever.</p>` +
      `<ul class="group-rows">` +
      trashed.map(rowHtml).join("") +
      `</ul></details>`;
  }
  list.innerHTML = html;
  void fillRowQrs(list);
  wireReorder(list);
  applySearch(list);
  // Restore fold state without animating, since this is a re-render.
  for (const el of list.querySelectorAll("details[data-group]")) {
    if (!(el instanceof HTMLDetailsElement) || el.dataset.group === undefined)
      continue;
    const keep = foldOpen.get(el.dataset.group);
    if (keep !== undefined) el.open = keep;
    wireDrawer(el);
  }
}

/** Drag-to-reorder within the Available and Sold groups. Delegated listeners
 * attach once per list element; per-card flags are reapplied on every render. */
let dragSlug: string | null = null;
/** Serializes reorder commits (see the drop handler). */
let reorderQueue: Promise<void> = Promise.resolve();

function reorderCard(target: EventTarget | null): Element | null {
  // Element, not HTMLElement: drops land on SVG icon paths too.
  if (!(target instanceof Element)) return null;
  const card = target.closest(".row-card");
  if (card === null) return null;
  if (
    card.closest('[data-group="available"]') === null &&
    card.closest('[data-group="sold"]') === null
  )
    return null;
  return card;
}

function reorderSlug(card: Element): string | null {
  const slug = card.querySelector(".row-del")?.getAttribute("data-slug");
  return typeof slug === "string" && slug !== "" ? slug : null;
}

function clearDropMarks(list: HTMLElement): void {
  for (const el of list.querySelectorAll(
    ".drop-before, .drop-after, .drop-left, .drop-right",
  )) {
    el.classList.remove("drop-before", "drop-after", "drop-left", "drop-right");
  }
}

type DropMark = "drop-before" | "drop-after" | "drop-left" | "drop-right";

const dropMarks: readonly DropMark[] = [
  "drop-before",
  "drop-after",
  "drop-left",
  "drop-right",
];

/** Insertion point under the pointer. Dragover and drop share it so the
 * highlight matches where the card lands. */
function dropMark(
  card: Element,
  dragged: Element | null,
  clientX: number,
  clientY: number,
): { mark: DropMark; after: boolean } {
  const rect = card.getBoundingClientRect();
  if (
    dragged !== null &&
    Math.abs(dragged.getBoundingClientRect().top - rect.top) < rect.height / 2
  ) {
    const after = (clientX - rect.left) / rect.width > 0.5;
    return { mark: after ? "drop-right" : "drop-left", after };
  }
  const after = (clientY - rect.top) / rect.height > 0.5;
  return { mark: after ? "drop-after" : "drop-before", after };
}

/** The card being dragged, by the in-flight slug (null when unknown). */
function draggedCard(list: HTMLElement, slug: string | null): Element | null {
  if (slug === null) return null;
  return (
    list.querySelector(`.row-del[data-slug="${slug}"]`)?.closest(".row-card") ??
    null
  );
}

function wireReorder(list: HTMLElement): void {
  for (const card of list.querySelectorAll(
    '[data-group="available"] .row-card, [data-group="sold"] .row-card',
  )) {
    if (card instanceof HTMLElement) card.draggable = true;
  }
  if (list.dataset.reorderWired === "1") return;
  list.dataset.reorderWired = "1";
  list.addEventListener("dragstart", (e) => {
    // Hidden rows sit between the visible ones, so a drop while searching
    // would land somewhere she can't see. Reorder with the box cleared.
    if (searchQuery() !== "") {
      e.preventDefault();
      return;
    }
    const card = reorderCard(e.target);
    const slug = card === null ? null : reorderSlug(card);
    if (card === null || slug === null) {
      e.preventDefault();
      return;
    }
    dragSlug = slug;
    if (e.dataTransfer !== null) {
      e.dataTransfer.effectAllowed = "move";
      try {
        e.dataTransfer.setData("text/plain", slug);
      } catch {
        // Some browsers throw here. The drag still works.
      }
    }
  });
  list.addEventListener("dragover", (e) => {
    const card = reorderCard(e.target);
    const dragged = draggedCard(list, dragSlug);
    if (
      card === null ||
      dragSlug === null ||
      dragged === null ||
      dragged.closest(".group-rows") !== card.closest(".group-rows") ||
      reorderSlug(card) === dragSlug
    ) {
      return;
    }
    e.preventDefault();
    // CSS can't style the cursor mid-drag. "move" shows a move cursor
    // instead of the default arrow.
    if (e.dataTransfer !== null) e.dataTransfer.dropEffect = "move";
    const { mark } = dropMark(card, dragged, e.clientX, e.clientY);
    for (const m of dropMarks) card.classList.toggle(m, m === mark);
  });
  list.addEventListener("dragleave", (e) => {
    const card = reorderCard(e.target);
    if (card === null) return;
    for (const m of dropMarks) card.classList.remove(m);
  });
  list.addEventListener("drop", (e) => {
    const card = reorderCard(e.target);
    if (card === null || dragSlug === null) return;
    e.preventDefault();
    const rows = card.closest(".group-rows");
    const dragged =
      rows
        ?.querySelector(`.row-del[data-slug="${dragSlug}"]`)
        ?.closest(".row-card") ?? null;
    clearDropMarks(list);
    if (!(dragged instanceof Element) || dragged === card) {
      dragSlug = null;
      return;
    }
    const { after } = dropMark(card, dragged, e.clientX, e.clientY);
    // Dropped in its current position.
    if (
      (!after && dragged.nextElementSibling === card) ||
      (after && card.nextElementSibling === dragged)
    ) {
      dragSlug = null;
      return;
    }
    rows?.insertBefore(dragged, after ? card.nextSibling : card);
    const slug = dragSlug;
    dragSlug = null;
    // Serialize reorder commits. A second drop waits for the first and then
    // recomputes from the live DOM, so overlapping drags don't lose updates.
    reorderQueue = reorderQueue
      .then(() => persistOrder(rows, slug))
      // persistOrder reports its own failures. This catch keeps an unexpected
      // throw from stalling the queue.
      .catch((err: unknown) => setStatus(errorMessage(err), true));
    void reorderQueue;
  });
  list.addEventListener("dragend", () => {
    dragSlug = null;
    clearDropMarks(list);
  });
}

/** Reorder hint tooltip on hover and focus. It has pointer-events off so it
 * doesn't interfere with drags. */
let hintTimer = 0;
const HINT_DELAY_MS = 3000;
const REORDER_HINT =
  "Drag cards to reorder — the orange edge shows where it lands. The homepage follows this order.";

function hintBubble(): HTMLElement {
  let tip = document.getElementById("reorder-tip");
  if (tip === null) {
    tip = document.createElement("div");
    tip.id = "reorder-tip";
    tip.setAttribute("role", "tooltip");
    tip.hidden = true;
    tip.textContent = REORDER_HINT;
    document.body.appendChild(tip);
  }
  return tip;
}

function hideReorderHint(): void {
  window.clearTimeout(hintTimer);
  const tip = document.getElementById("reorder-tip");
  if (tip === null) return;
  tip.hidden = true;
  const labelled = document.querySelector('[aria-describedby="reorder-tip"]');
  labelled?.removeAttribute("aria-describedby");
}

function showReorderHint(anchor: Element): void {
  if (!anchor.isConnected) return;
  const tip = hintBubble();
  const rect = anchor.getBoundingClientRect();
  tip.hidden = false;
  anchor.setAttribute("aria-describedby", "reorder-tip");
  // Below the photo when it fits, clamped horizontally for narrow phones.
  const gap = 8;
  const topBelow = rect.bottom + gap;
  const top =
    topBelow + tip.offsetHeight > window.innerHeight
      ? Math.max(gap, rect.top - tip.offsetHeight - gap)
      : topBelow;
  const left = Math.max(
    gap,
    Math.min(rect.left, window.innerWidth - tip.offsetWidth - gap),
  );
  tip.style.top = `${top}px`;
  tip.style.left = `${left}px`;
}

function hintPhoto(target: EventTarget | null): Element | null {
  if (!(target instanceof Element)) return null;
  const photo = target.closest(".row-photo");
  if (photo === null) return null;
  if (
    photo.closest('[data-group="available"]') === null &&
    photo.closest('[data-group="sold"]') === null
  )
    return null;
  return photo;
}

let hintScrollWired = false;

function wireReorderHint(list: HTMLElement): void {
  if (list.dataset.hintWired === "1") return;
  list.dataset.hintWired = "1";
  list.addEventListener("mouseover", (e) => {
    const photo = hintPhoto(e.target);
    if (photo === null) return;
    window.clearTimeout(hintTimer);
    hideReorderHint();
    hintTimer = window.setTimeout(() => showReorderHint(photo), HINT_DELAY_MS);
  });
  list.addEventListener("mouseout", (e) => {
    const photo = hintPhoto(e.target);
    if (photo === null) return;
    const next = e instanceof MouseEvent ? e.relatedTarget : null;
    if (next instanceof Element && photo.contains(next)) return;
    hideReorderHint();
  });
  list.addEventListener("focusin", (e) => {
    const photo = hintPhoto(e.target);
    if (photo === null) return;
    window.clearTimeout(hintTimer);
    hideReorderHint();
    hintTimer = window.setTimeout(() => showReorderHint(photo), HINT_DELAY_MS);
  });
  list.addEventListener("focusout", () => hideReorderHint());
  // The tooltip doesn't track its card, so hide it on scroll, drag, or
  // navigation.
  list.addEventListener("dragstart", () => hideReorderHint());
  list.addEventListener("click", () => hideReorderHint());
  if (!hintScrollWired) {
    hintScrollWired = true;
    window.addEventListener("scroll", () => hideReorderHint(), true);
  }
}

/** Writes one group's DOM order back as 0..n `order:` frontmatter. */
async function persistOrder(
  rows: Element | null,
  moved: string,
): Promise<void> {
  if (rows === null) return;
  const kind =
    rows.closest('[data-group="sold"]') === null ? "Gallery" : "Sold";
  const slugs: string[] = [];
  for (const card of rows.querySelectorAll(":scope > .row-card")) {
    if (!(card instanceof HTMLElement)) continue;
    const slug = reorderSlug(card);
    if (slug !== null) slugs.push(slug);
  }
  if (!slugs.includes(moved)) return;
  const bySlug = new Map(lastRenderedRows.map((r) => [r.slug, r]));
  try {
    if (await useOverlayMode()) {
      let changed = 0;
      for (const [i, slug] of slugs.entries()) {
        const row = bySlug.get(slug);
        if (row === undefined || row.order === i) continue;
        practiceUpsert({
          slug: row.slug,
          title: row.title,
          price: row.price,
          sold: row.sold,
          alt: row.alt,
          description: row.description,
          widthIn: row.widthIn,
          heightIn: row.heightIn,
          depthIn: row.depthIn,
          medium: row.medium,
          draft: row.draft,
          publishOn: row.publishOn,
          order: i,
        });
        changed += 1;
      }
      if (changed === 0) return;
      renderLocalCollection();
      setStatus(
        `${kind} order kept in this tab — publish it on the live site.`,
      );
      return;
    }
    const files: Array<{ path: string; blob: string }> = [];
    const expected: Record<string, string> = {};
    for (const [i, slug] of slugs.entries()) {
      const row = bySlug.get(slug);
      if (row === undefined || row.order === i) continue;
      if (row.mdPath === "") {
        throw new Error("Couldn't find this painting's file.");
      }
      const content = await api.getPaintingFile(row.mdPath);
      if (content === null) {
        throw new Error(`Couldn't load "${row.title}".`);
      }
      expected[row.mdPath] = content;
      files.push({ path: row.mdPath, blob: setOrder(content, i) });
    }
    if (files.length === 0) return;
    setStatus(
      `Saving the ${kind.toLowerCase()} order… (live in a few minutes)`,
    );
    await api.commitFiles("Reorder gallery", files, [], expected);
    // Update rows locally. Re-reading from the API can briefly return the
    // old order.
    for (const [i, slug] of slugs.entries()) {
      const row = bySlug.get(slug);
      if (row !== undefined) row.order = i;
    }
    renderRows(lastRenderedRows);
    setStatus(`${kind} order saved — live in a few minutes.`);
  } catch (err) {
    setStatus(errorMessage(err), true);
    await refreshCollection().catch(() => undefined);
  }
}

/** Moves a painting to trash, where it can be restored for 30 days. Only
 * emptying or purging the trash deletes files. */
async function trashRow(
  slug: string,
  title: string,
  mdPath: string,
): Promise<void> {
  if (await useOverlayMode()) {
    practiceDelete(slug);
    renderLocalCollection();
    setStatus(`Deleted "${title}" from this tab's practice list.`);
    return;
  }
  if (mdPath === "") throw new Error("Couldn't find this painting's file.");
  setStatus(`Moving "${title}" to trash…`);
  const content = await api.getPaintingFile(mdPath);
  if (content === null) throw new Error("Couldn't load this painting's file.");
  const parsed = parsePainting(content);
  if (parsed === null) throw new Error("Couldn't read this painting's file.");
  await api.commitFiles(
    `Move to trash: ${parsed.title}`,
    [{ path: mdPath, blob: setTrash(content, true, todayKey()) }],
    [],
    { [mdPath]: content },
  );
  await refreshCollection();
  setStatus(`Moved "${parsed.title}" to trash — 30 days to change your mind.`);
}

/** Restores a painting from trash. It's reversible, so there's no modal. */
async function restoreRow(btn: HTMLButtonElement): Promise<void> {
  const title =
    btn.dataset.title === ""
      ? "this painting"
      : (btn.dataset.title ?? "this painting");
  const md = btn.dataset.md ?? "";
  const idle = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Restoring…";
  try {
    if (md === "") throw new Error("Couldn't find this painting's file.");
    setStatus(`Restoring "${title}"…`);
    const content = await api.getPaintingFile(md);
    if (content === null)
      throw new Error("Couldn't load this painting's file.");
    const parsed = parsePainting(content);
    if (parsed === null) throw new Error("Couldn't read this painting's file.");
    if (!parsed.trash) {
      await refreshCollection(false);
      setStatus("This painting has already been restored.");
      return;
    }
    await api.commitFiles(
      `Restore painting: ${parsed.title}`,
      [{ path: md, blob: setTrash(content, false, null) }],
      [],
      { [md]: content },
    );
    await refreshCollection();
    setStatus(
      parsed.draft
        ? `Restored "${parsed.title}" as a private draft. Choose a new date to schedule it.`
        : `Restored "${parsed.title}" — back in the collection.`,
    );
  } catch (err: unknown) {
    btn.disabled = false;
    btn.textContent = idle;
    setStatus(errorMessage(err), true);
  }
}

/** Re-read each painting after confirmation. The server repeats this check
 * at the exact commit it will delete from, in case a restore lands later. */
async function purgeRows(
  rows: LocalPainting[],
  mode: "purge" | "empty" | "automatic",
): Promise<number> {
  const automatic = mode === "automatic";
  const targets = [];
  for (const row of rows) {
    const { mdPath, trashSnapshot } = row;
    if (!mdPath || !trashSnapshot) continue;
    const current = await api.getPaintingFile(mdPath);
    const painting = eligibleTrash(current, trashSnapshot, automatic);
    if (painting === null) continue;
    const paths = paintingFilePaths(mdPath, painting);
    const translation = translationPath(mdPath);
    if ((await api.getPaintingFile(translation)) !== null)
      paths.push(translation);
    targets.push({ mdPath, content: trashSnapshot, paths });
  }
  if (targets.length === 0) return 0;
  const message =
    mode === "purge"
      ? `Delete painting: ${rows[0]?.title}`
      : `${automatic ? "Clear old trash" : "Empty trash"} (${targets.length} paintings)`;
  await api.purgePaintings(message, targets, automatic);
  return targets.length;
}

async function confirmPurge(
  rows: LocalPainting[],
  mode: "purge" | "empty",
): Promise<void> {
  if (rows.length === 0) {
    await refreshCollection(false);
    setStatus("The trash changed. Please check the updated collection.");
    return;
  }
  if (await useOverlayMode()) {
    for (const row of rows) practiceDelete(row.slug);
    renderLocalCollection();
    setStatus("Removed from this tab’s practice list.");
    return;
  }
  setStatus(mode === "empty" ? "Emptying the trash…" : "Deleting forever…");
  let done: number;
  try {
    done = await purgeRows(rows, mode);
  } catch (err) {
    await refreshCollection(false);
    throw err;
  }
  await refreshCollection(false);
  if (done < rows.length) {
    setStatus(
      done === 0
        ? "Nothing was deleted. The trash changed or couldn't be checked."
        : `Deleted ${done} of ${rows.length}. The other paintings changed or couldn't be checked, so they were left alone.`,
      true,
    );
    return;
  }
  setStatus(
    mode === "purge"
      ? `Deleted "${rows[0]?.title}" forever.`
      : `Emptied the trash — ${done === 1 ? "1 painting" : `${done} paintings`}, gone for good.`,
  );
}

/**
 * Publishes scheduled drafts whose date has arrived, in one commit. Each file
 * is re-read first so a stale row can't publish something already live,
 * trashed, or rescheduled. If the commit fails, the drafts stay as they were.
 */
async function publishDueRows(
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
    if (parsed === null || !parsed.draft || parsed.trash) continue;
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
  return rows.map((r) =>
    flipped.has(r.mdPath) ? { ...r, draft: false, publishOn: "" } : r,
  );
}

/**
 * Routes destructive row actions through one shared confirmation modal. The
 * confirm button stays disabled for 3.5 seconds, with a countdown, so the
 * warning gets read first. One delegated listener covers every row and fold
 * tool across re-renders.
 */
function wireRowDelete(): void {
  const list = $("edit-list");
  const overlay = maybe("row-confirm");
  const titleEl = maybe("row-confirm-title");
  const body = maybe("row-confirm-body");
  const no = maybeButton("row-confirm-no");
  const yes = maybeButton("row-confirm-yes");
  if (overlay === null || no === null || yes === null) {
    return;
  }
  if (list.dataset.delWired === "1") return;
  list.dataset.delWired = "1";
  let timer: number | null = null;
  let pending: {
    mode: "trash" | "purge" | "empty";
    targets?: LocalPainting[];
    slug: string;
    title: string;
    md: string;
    btn: HTMLButtonElement;
    busy: string;
    idle: string;
  } | null = null;

  const close = () => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    pending = null;
    overlay.hidden = true;
  };
  const arm = (
    heading: string,
    bodyText: string,
    confirm: string,
    next: Omit<NonNullable<typeof pending>, "busy" | "idle"> & {
      busy: string;
    },
  ) => {
    pending = { ...next, idle: next.btn.textContent };
    if (titleEl !== null) titleEl.textContent = heading;
    if (body !== null) body.textContent = bodyText;
    overlay.hidden = false;
    yes.disabled = true;
    // Compare against a deadline so a throttled tab still enables on time.
    const end = Date.now() + 3500;
    const tick = () => {
      const left = Math.max(0, end - Date.now());
      if (left <= 0) {
        if (timer !== null) window.clearInterval(timer);
        timer = null;
        yes.disabled = false;
        yes.textContent = confirm;
        return;
      }
      yes.textContent = `${confirm} (${Math.max(1, Math.floor(left / 1000))})`;
    };
    tick();
    timer = window.setInterval(tick, 250);
    no.focus();
  };
  const rowOf = (
    btn: HTMLButtonElement,
  ): Omit<NonNullable<typeof pending>, "mode" | "busy" | "idle"> => {
    const title =
      btn.dataset.title === ""
        ? "this painting"
        : (btn.dataset.title ?? "this painting");
    return {
      slug: btn.dataset.slug ?? "",
      title,
      md: btn.dataset.md ?? "",
      btn,
    };
  };
  const openTrash = (btn: HTMLButtonElement) => {
    const row = rowOf(btn);
    arm(
      "Move to trash?",
      `This removes "${row.title}" from the site. Anything in trash ` +
        `restores in one tap, for 30 days.`,
      "Move to trash",
      { ...row, mode: "trash", busy: "Moving…" },
    );
  };
  const openPurge = (btn: HTMLButtonElement) => {
    const row = rowOf(btn);
    arm(
      "Delete forever?",
      `"${row.title}" and its photo are gone for good. This can't be undone.`,
      "Delete forever",
      {
        ...row,
        mode: "purge",
        targets: lastRenderedRows.filter(
          (r) => r.trash && r.mdPath === row.md && r.slug === row.slug,
        ),
        busy: "Deleting…",
      },
    );
  };
  const openEmpty = (btn: HTMLButtonElement) => {
    const targets = lastRenderedRows.filter((r) => r.trash);
    const n = targets.length;
    arm(
      "Empty trash?",
      `${n === 1 ? "1 painting" : `${n} paintings`}, gone for good. ` +
        `This can't be undone.`,
      "Empty trash",
      {
        slug: "",
        title: "",
        md: "",
        btn,
        mode: "empty",
        targets,
        busy: "Emptying…",
      },
    );
  };

  list.addEventListener("click", (e) => {
    const t = e.target instanceof Element ? e.target : null;
    const restore = t?.closest(".row-restore");
    if (restore instanceof HTMLButtonElement && !restore.disabled) {
      void restoreRow(restore);
      return;
    }
    const empty = t?.closest(".row-empty");
    if (empty instanceof HTMLButtonElement && !empty.disabled) {
      openEmpty(empty);
      return;
    }
    const del = t?.closest(".row-del");
    if (!(del instanceof HTMLButtonElement) || del.disabled) return;
    if (del.dataset.purge === "1") openPurge(del);
    else openTrash(del);
  });
  no.addEventListener("click", () => {
    const btn = pending?.btn;
    close();
    // Return focus to the row that opened the modal, if it still exists.
    if (btn !== undefined && btn.isConnected) btn.focus();
  });
  overlay.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      const btn = pending?.btn;
      close();
      if (btn !== undefined && btn.isConnected) btn.focus();
      return;
    }
    // Trap Tab between the modal's two buttons.
    if (e.key === "Tab") {
      e.preventDefault();
      (document.activeElement === no ? yes : no).focus();
    }
  });
  yes.addEventListener("click", () => {
    if (yes.disabled || pending === null) return;
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    const { mode, slug, title, md, btn, busy, idle, targets } = pending;
    pending = null;
    overlay.hidden = true;
    btn.disabled = true;
    btn.textContent = busy;
    const done =
      mode === "trash"
        ? trashRow(slug, title, md)
        : confirmPurge(targets ?? [], mode);
    void done.catch((err: unknown) => {
      btn.disabled = false;
      btn.textContent = idle;
      setStatus(errorMessage(err), true);
    });
  });
}

async function showCollectionLoadError(
  err: unknown,
  list: HTMLElement,
  active: () => boolean,
): Promise<void> {
  const retry = maybe("collection-refresh");
  if (!active() || retry === null) return;
  // GitHub refused the site's key: say so, not "check the connection".
  if (err instanceof ApiError && err.status === 503) {
    const note = document.createElement("p");
    note.className = "list-plain";
    note.textContent = err.message;
    list.replaceChildren(note);
    retry.hidden = false;
    return;
  }
  if (err instanceof ApiError && err.status === 401) {
    list.innerHTML =
      '<p class="list-plain">Your sign-in has run out. <a href="/admin">Reload the page</a> to sign in again with the code from your email.</p>';
    retry.hidden = false;
    return;
  }
  // No publishing backend in local dev. Fall back to the list baked into
  // the page plus practice edits.
  if (isLocalPreview() && renderLocalCollection()) return;
  const reachable = await apiReachable();
  if (!active()) return;
  if (reachable) {
    // The API is up but the request failed. A bad token was handled above.
    list.innerHTML =
      '<p class="list-plain">Couldn\'t load the collection — check the connection, then tap Retry.</p>';
    retry.hidden = false;
    return;
  }
  list.innerHTML =
    '<p class="list-plain">Couldn\'t reach the publishing service — open barbart.ca/admin on the live site, then tap Retry.</p>';
  retry.hidden = false;
}

// A retry or a return to the dashboard can finish before an earlier read.
// Only the latest visit and request may replace the list or start cleanup.
let collectionGen = 0;
let publishingDue: Promise<LocalPainting[]> | undefined;
async function refreshCollection(cleanup = true): Promise<void> {
  const list = maybe("edit-list");
  if (!list) return;
  const gen = ++collectionGen;
  const active = () => gen === collectionGen && list.isConnected;
  // A scheduled publication may already have been submitted. Read its
  // result from the files instead of starting a second publication.
  if (publishingDue) {
    await publishingDue.catch(() => undefined);
    if (!active()) return;
  }
  let files: string[];
  try {
    files = (await api.listPaintingFiles()).filter((f) => f.endsWith(".md"));
    if (!active()) return;
    $("collection-refresh").hidden = true;
    const note = $("key-note");
    note.textContent = keyWarning(publishingKeyExpiry(), todayKey());
    note.hidden = note.textContent === "";
  } catch (err) {
    await showCollectionLoadError(err, list, active);
    return;
  }
  if (files.length === 0) {
    renderRows([]);
    return;
  }
  if (builtPages === null) {
    const text = document.getElementById("local-collection")?.textContent ?? "";
    builtPages = new Map(
      (parseBakedCollection(text) ?? []).map((row) => [row.mdPath, row]),
    );
  }
  // Fetch all files in parallel. Sequential fetches took seconds per visit.
  let contents: Array<{ f: string; content: string | null }>;
  try {
    contents = await Promise.all(
      files.map(async (f) => ({
        f,
        content: await api.getPaintingFile(`src/content/paintings/${f}`),
      })),
    );
  } catch (err) {
    await showCollectionLoadError(err, list, active);
    return;
  }
  if (!active()) return;
  const rows: LocalPainting[] = [];
  for (const { f, content } of contents) {
    const mdPath = `src/content/paintings/${f}`;
    if (content === null) continue;
    const p = parsePainting(content);
    if (p === null || p.title === "") continue;
    const slug = slugifyTitle(p.title);
    rows.push({
      slug,
      title: p.title,
      price: Number(p.price),
      sold: p.sold,
      draft: p.draft,
      publishOn: p.publishOn,
      trash: p.trash,
      trashedAt: p.trashedAt,
      ...(p.trash ? { trashSnapshot: content } : {}),
      image: builtPages.get(mdPath)?.image ?? "",
      alt: p.alt,
      description: p.description,
      widthIn: p.widthIn,
      heightIn: p.heightIn,
      depthIn: p.depthIn,
      medium: p.medium,
      mdPath: `src/content/paintings/${f}`,
      views: viewsBySlug[slug] ?? 0,
      order: p.order,
    });
  }
  // Purge trash older than 30 days, then publish due drafts. If the purge
  // fails, show the unpurged rows with an error toast instead of an empty list.
  let live = rows;
  const old = cleanup
    ? rows.filter((r) => r.trash && trashExpired(r.trashedAt))
    : [];
  if (old.length) {
    try {
      const cleared = await purgeRows(old, "automatic");
      if (!active()) return;
      // Refresh stale rows once without attempting another purge.
      if (cleared !== old.length) return refreshCollection(false);
      live = rows.filter((r) => !old.includes(r));
      setStatus(
        `Cleared ${cleared === 1 ? "1 painting" : `${cleared} paintings`} trashed over 30 days ago.`,
      );
    } catch (err: unknown) {
      if (!active()) return;
      if (err instanceof ApiError && err.status === 409)
        return refreshCollection(false);
      setStatus(errorMessage(err), true);
    }
  }
  try {
    if (cleanup) {
      publishingDue = publishDueRows(live, active);
      live = await publishingDue;
    }
  } catch (err: unknown) {
    if (!active()) return;
    if (err instanceof ApiError && err.status === 409)
      return refreshCollection(false);
    setStatus(errorMessage(err), true);
  } finally {
    publishingDue = undefined;
  }
  if (!active()) return;
  for (const row of live)
    row.building = !row.trash && !pageReady(row, builtPages?.get(row.mdPath));
  renderRows(live);
  void catchUpTranslations(live);
}

/** The Guide's language ticks: saving commits the list the next build
 * makes pages for. New languages are translated on her next visit to the
 * Collection page (catchUpTranslations). */
function wireLanguageChoices(): void {
  const box = document.getElementById("lang-choices");
  const save = maybeButton("lang-save");
  if (
    !(box instanceof HTMLFieldSetElement) ||
    !save ||
    save.dataset.wired === "1"
  )
    return;
  save.dataset.wired = "1";
  box.addEventListener("change", () => setStatus(""));
  save.addEventListener("click", async () => {
    const codes = [
      ...box.querySelectorAll<HTMLInputElement>(
        'input[type="checkbox"]:checked',
      ),
    ].map((i) => i.value);
    const n = codes.length;
    box.disabled = save.disabled = true;
    setStatus("Saving languages…");
    try {
      if (await useOverlayMode()) {
        if (save.isConnected)
          setStatus("Practice mode: languages only save on the live site.");
        return;
      }
      await api.commitFiles(
        n === 0
          ? "Site languages: English only"
          : `Site languages: English and ${n} more`,
        [
          {
            path: "src/content/languages.json",
            blob: `${JSON.stringify({ languages: codes }, null, 2)}\n`,
          },
        ],
      );
      if (save.isConnected)
        setStatus(
          n === 0
            ? "Saved — the site goes back to English only in a few minutes."
            : "Saved — the language pages update in a few minutes. Open the Collection page afterwards and any new language gets its translations.",
        );
    } catch (err) {
      if (save.isConnected) setStatus(errorMessage(err), true);
    } finally {
      box.disabled = save.disabled = false;
    }
  });
}

/** Done this session, so a dashboard revisit before the rebuild lands
 * doesn't translate the same words again. */
const CAUGHT_UP_KEY = "studio-translated-v1";

/**
 * Translates whatever the build found missing (paintings saved while the
 * translator was down, or every painting after she switches a language
 * on), committing a few at a time. Runs quietly after the list loads;
 * leaving the page midway just leaves the rest for next time.
 */
let catchingUp = false;

async function catchUpTranslations(rows: LocalPainting[]): Promise<void> {
  // One run at a time: the dashboard refreshes after every action, and the
  // module lives across page changes.
  if (catchingUp) return;
  const el = document.getElementById("translations-behind");
  if (el === null) return;
  let behind: { paintings: string[]; banner: boolean };
  try {
    const raw = JSON.parse(el.textContent ?? "{}") as {
      paintings?: unknown;
      banner?: unknown;
    };
    behind = {
      paintings: Array.isArray(raw.paintings)
        ? raw.paintings.filter((p): p is string => typeof p === "string")
        : [],
      banner: typeof raw.banner === "string" && raw.banner !== "",
    };
  } catch {
    return;
  }
  const done = new Set<string>();
  try {
    for (const d of JSON.parse(
      sessionStorage.getItem(CAUGHT_UP_KEY) ?? "[]",
    ) as unknown[])
      if (typeof d === "string") done.add(d);
  } catch {
    // Nothing remembered: everything listed is tried once.
  }
  const remember = (key: string): void => {
    done.add(key);
    try {
      sessionStorage.setItem(CAUGHT_UP_KEY, JSON.stringify([...done]));
    } catch {
      // Storage blocked: a later visit may try it again.
    }
  };
  const todo = rows.filter(
    (r) =>
      !r.trash && behind.paintings.includes(r.mdPath) && !done.has(r.mdPath),
  );
  const bannerTodo = behind.banner && !done.has("banner");
  if (todo.length === 0 && !bannerTodo) return;
  catchingUp = true;
  try {
    // A few at a time, so leaving the page keeps what's done.
    let batch: TranslationFile[] = [];
    let pendingKeys: string[] = [];
    const flush = async (): Promise<void> => {
      const keys = pendingKeys;
      pendingKeys = [];
      const fresh = await stillCurrent(batch);
      batch = [];
      if (fresh.length === 0) return;
      await api.commitFiles(
        fresh.length === 1
          ? "Translate for the other-language pages"
          : `Translate ${fresh.length} paintings for the other-language pages`,
        fresh.map(({ path, blob }) => ({ path, blob })),
      );
      for (const key of keys) remember(key);
    };
    for (const r of todo) {
      let failed = false;
      const file = await translationFor("painting", r.mdPath, {
        title: r.title,
        description: r.description,
        alt: r.alt,
        medium: r.medium,
      }).catch(() => {
        failed = true;
        return null;
      });
      if (file !== null) {
        batch.push(file);
        pendingKeys.push(r.mdPath);
      } else if (!failed) {
        remember(r.mdPath);
      }
      if (batch.length >= 3) await flush();
    }
    if (bannerTodo) {
      let failed = false;
      // Her note as it is now, not as the last build saw it.
      const raw = await api.getBanner().catch(() => {
        failed = true;
        return "";
      });
      const text = parseAnnouncement(raw).text;
      const file =
        failed || text === ""
          ? null
          : await translationFor("banner", "", {
              title: text,
              description: "",
              alt: "",
              medium: "",
            }).catch(() => {
              failed = true;
              return null;
            });
      if (file !== null) {
        batch.push(file);
        pendingKeys.push("banner");
      } else if (!failed) {
        remember("banner");
      }
    }
    await flush();
  } catch (err: unknown) {
    console.error("translation catch-up failed", err);
  } finally {
    catchingUp = false;
  }
}

/** A translation file's `source`; "" for none or unreadable. */
function sourceOf(raw: string | null): string {
  if (raw === null) return "";
  try {
    return parseTranslationFile(JSON.parse(raw)).source;
  } catch {
    return "";
  }
}

/** Drops translations whose file someone else rewrote while these were
 * being made (her own save, say), so a slow catch-up never undoes it. */
async function stillCurrent(
  files: TranslationFile[],
): Promise<TranslationFile[]> {
  const out: TranslationFile[] = [];
  for (const f of files) {
    try {
      const raw = await api.getPaintingFile(f.path);
      if (sourceOf(raw) === f.basis) out.push(f);
    } catch {
      // Transient read error: skip overwriting so a later visit can verify.
    }
  }
  return out;
}

/**
 * Views over the past 30 days by slug. Counts arrive on a separate fetch
 * after the rows. This cache feeds re-renders, and refreshRowViews patches
 * the counts in place so photos don't flicker.
 */
const viewsBySlug: Record<string, number> = {};

/**
 * Fills view counts into the collection rows. If analytics is unconfigured
 * or unreachable, the rows show no counts.
 */
async function refreshRowViews(): Promise<void> {
  let views: Array<{ slug: string; views: number }>;
  try {
    views = (await api.paintingViews()).views;
  } catch {
    return;
  }
  for (const v of views) {
    if (typeof v.slug === "string" && Number.isFinite(v.views)) {
      viewsBySlug[v.slug] = v.views;
    }
  }
  const list = document.getElementById("edit-list");
  if (list === null) return;
  for (const el of list.querySelectorAll<HTMLElement>("[data-views-for]")) {
    const count = viewsBySlug[el.dataset.viewsFor ?? ""] ?? 0;
    const next = count > 0 ? ` · ${viewsLabel(count)}` : "";
    if (el.textContent !== next) el.textContent = next;
  }
}

let netListenersWired = false;

/** Shows which offline features this browser supports and whether it's
 * online. */
async function refreshCapabilities(): Promise<void> {
  const sw = "serviceWorker" in navigator ? "on" : "unavailable";
  let sync = "unavailable";
  try {
    const reg = await navigator.serviceWorker.ready;
    // `sync` isn't in the DOM typings. Probing with `in` avoids a cast and
    // reports "unavailable" when it's missing.
    sync = "sync" in reg && reg.sync !== undefined ? "on" : "unavailable";
  } catch {
    // No service worker, so offline mode is unavailable.
  }
  const capSw = maybe("cap-sw");
  const capSync = maybe("cap-sync");
  const capNet = maybe("cap-net");
  if (capSw !== null) capSw.textContent = sw;
  if (capSync !== null) capSync.textContent = sync;
  if (capNet !== null)
    capNet.textContent = navigator.onLine ? "online" : "offline";
  if (!netListenersWired) {
    netListenersWired = true;
    window.addEventListener("online", () => {
      const el = maybe("cap-net");
      if (el !== null) el.textContent = "online";
    });
    window.addEventListener("offline", () => {
      const el = maybe("cap-net");
      if (el !== null) el.textContent = "offline";
    });
  }
}

async function refreshFlags(): Promise<void> {
  try {
    const s = await api.status();
    const flagEmail = maybe("flag-email");
    const flagPush = maybe("flag-push");
    const flagSocial = maybe("flag-social");
    if (flagEmail !== null) flagEmail.textContent = s.email ? "on" : "off";
    if (flagPush !== null) flagPush.textContent = s.push ? "on" : "off";
    if (flagSocial !== null)
      flagSocial.textContent = s.socialPost ? "on (auto)" : "off";
  } catch {
    // No API here, such as under astro dev. Say so instead of leaving "…".
    for (const id of ["flag-email", "flag-push", "flag-social"]) {
      const el = maybe(id);
      if (el !== null) el.textContent = "unavailable in this preview";
    }
  }
}

/** Dev-only banner preview. Without a publishing backend, the banner is kept
 * in this browser's storage and the homepage renders it in place of the
 * baked one. */
const BANNER_PREVIEW_KEY = "studio-banner-preview-v1";

function loadBannerPreview(): Banner | null {
  try {
    const raw = window.localStorage.getItem(BANNER_PREVIEW_KEY);
    if (raw === null) return null;
    const preview = parseBannerPreview(JSON.parse(raw) as unknown);
    if (preview === null || preview.text.trim() === "") return null;
    const expires = preview.expires ?? null;
    return {
      text: preview.text.slice(0, 280),
      ...(preview.starts ? { starts: preview.starts } : {}),
      expires: expires === "" ? null : expires,
    };
  } catch {
    return null;
  }
}

function storeBannerPreview(banner: Banner): void {
  try {
    window.localStorage.setItem(BANNER_PREVIEW_KEY, JSON.stringify(banner));
  } catch {
    // Storage is unavailable in private mode, so the preview lasts for this
    // page only.
  }
}

function clearBannerPreview(): void {
  try {
    window.localStorage.removeItem(BANNER_PREVIEW_KEY);
  } catch {
    // ignore
  }
}

/** Shows the Remove button only while a banner exists. */
function setBannerRemovable(has: boolean): void {
  $("announce-clear").hidden = !has;
}

function init(): void {
  // This script serves every studio page. Each section below runs only
  // where its markup exists.
  const onCollection = document.getElementById("edit-list") !== null;
  const onBanner = document.getElementById("f-announce") !== null;
  const onGuide = document.getElementById("admin-token") !== null;
  const onEmail = document.getElementById("sec-email") !== null;
  const onQr = document.getElementById("qr-print") !== null;
  if (!onCollection && !onBanner && !onGuide && !onEmail && !onQr) return;
  wireBroadcast();
  wireList();
  wireEmailPreview();
  // QR codes & artist plaque page. The print CSS lives with the page.
  if (onQr) {
    const main = document.getElementById("main");
    const printWith = (
      classes: { el: Element | null; name: string }[],
    ): void => {
      for (const { el, name } of classes) el?.classList.add(name);
      const done = (): void => {
        for (const { el, name } of classes) el?.classList.remove(name);
        window.removeEventListener("afterprint", done);
      };
      window.addEventListener("afterprint", done);
      window.print();
    };
    const plaqueBtn = document.getElementById("plaque-print");
    if (plaqueBtn !== null && plaqueBtn.dataset.wired !== "1") {
      plaqueBtn.dataset.wired = "1";
      plaqueBtn.addEventListener("click", () => {
        printWith([{ el: main, name: "printing-plaque" }]);
      });
    }

    const STUDIO_IG_KEY = "studio-instagram-v1";
    const secPlaque = document.getElementById("sec-plaque");
    const igAdd = document.getElementById("plaque-ig-add");
    const igSaved = document.getElementById("plaque-ig-saved");
    const igLink = document.getElementById("plaque-ig-link");
    const igLinkText = document.getElementById("plaque-ig-link-text");
    const igEdit = document.getElementById("plaque-ig-edit");
    const igRemove = document.getElementById("plaque-ig-remove");
    const igForm = document.getElementById("plaque-ig-form");
    const igInput = document.getElementById("plaque-ig-input");
    const igSave = document.getElementById("plaque-ig-save");
    const igCancel = document.getElementById("plaque-ig-cancel");
    const igError = document.getElementById("plaque-ig-error");
    const igPreview = document.getElementById("plaque-ig");
    const igPreviewLink = document.getElementById("plaque-ig-preview-link");
    const igCard = document.getElementById("plaque-ig-card");
    const igQr = document.getElementById("plaque-ig-qr");
    const igCardLink = document.getElementById("plaque-ig-card-link");
    const igPrintBtn = document.getElementById("plaque-ig-print");
    const pdfBtn = document.getElementById("plaque-pdf");

    if (secPlaque !== null && secPlaque.dataset.wired !== "1") {
      secPlaque.dataset.wired = "1";
      const bakedIg = readInstagram(secPlaque.dataset.instagram ?? "");

      let savedIg: ParsedInstagram | null = bakedIg;
      let previewIg: ParsedInstagram | null = bakedIg;
      let editing = false;
      let dirty = false;
      let saving = false;
      let qrTimer = 0;
      let renderedQrUrl =
        bakedIg !== null && igQr?.querySelector("svg") !== null
          ? bakedIg.url
          : "";
      let qrGen = 0;

      const readLocalIg = (): {
        hasOverride: boolean;
        value: ParsedInstagram | null;
      } => {
        let raw: string | null;
        try {
          raw = window.localStorage.getItem(STUDIO_IG_KEY);
        } catch {
          return { hasOverride: false, value: null };
        }
        if (raw === null) return { hasOverride: false, value: null };
        if (raw === "") return { hasOverride: true, value: null };
        const parsed = readInstagram(raw);
        return parsed === null
          ? { hasOverride: false, value: null }
          : { hasOverride: true, value: parsed };
      };

      const writeLocalIg = (next: ParsedInstagram | null): void => {
        try {
          if (next === null && bakedIg === null) {
            window.localStorage.removeItem(STUDIO_IG_KEY);
          } else {
            window.localStorage.setItem(STUDIO_IG_KEY, next?.handle ?? "");
          }
        } catch {
          // Storage blocked in private browsing; state remains for this visit.
        }
      };

      const clearLocalIg = (): void => {
        try {
          window.localStorage.removeItem(STUDIO_IG_KEY);
        } catch {
          // Ignore storage unavailability.
        }
      };

      const clearError = (): void => {
        if (igError !== null) {
          igError.textContent = "";
          igError.hidden = true;
        }
        if (igInput instanceof HTMLInputElement) {
          igInput.removeAttribute("aria-invalid");
        }
      };

      const showError = (msg: string): void => {
        if (igError !== null) {
          igError.textContent = msg;
          igError.hidden = false;
        }
        if (igInput instanceof HTMLInputElement) {
          igInput.setAttribute("aria-invalid", "true");
        }
      };

      const syncQrCard = (
        next: ParsedInstagram | null,
        debounce = false,
      ): void => {
        window.clearTimeout(qrTimer);
        qrTimer = 0;
        // Invalidate in-flight renders now, including during the debounce.
        const gen = ++qrGen;
        if (igCard === null || igQr === null) return;
        const ready =
          next !== null &&
          next.url === renderedQrUrl &&
          igQr.querySelector("svg") !== null;
        igCard.hidden = !ready;
        if (igPrintBtn instanceof HTMLButtonElement)
          igPrintBtn.disabled = !ready;
        if (next === null || ready) return;
        const renderNow = (): void => {
          void import("../lib/qr")
            .then(({ paintedQrSvg }) => {
              if (gen !== qrGen || !igQr.isConnected) return;
              igQr.innerHTML = paintedQrSvg(next.url);
              renderedQrUrl = next.url;
              if (igCardLink instanceof HTMLAnchorElement) {
                igCardLink.href = next.url;
                igCardLink.textContent = next.handle;
              }
              igCard.hidden = false;
              if (igPrintBtn instanceof HTMLButtonElement)
                igPrintBtn.disabled = false;
            })
            .catch((err: unknown) => {
              if (gen !== qrGen || !igQr.isConnected) return;
              reportError("studio.ig_qr_failed", err);
              setStatus(
                "Couldn’t prepare the Instagram code. Reload the page to try again.",
                true,
              );
            });
        };
        if (debounce) {
          qrTimer = window.setTimeout(renderNow, 150);
        } else {
          renderNow();
        }
      };

      const applyUi = (
        saved: ParsedInstagram | null,
        preview: ParsedInstagram | null,
        isEditing: boolean,
        debounceQr = false,
      ): void => {
        if (igAdd !== null) igAdd.hidden = saved !== null || isEditing;
        if (igSaved !== null) igSaved.hidden = saved === null || isEditing;
        if (igForm !== null) igForm.hidden = !isEditing;
        if (saved !== null) {
          if (igLink instanceof HTMLAnchorElement) igLink.href = saved.url;
          if (igLinkText !== null) igLinkText.textContent = saved.handle;
        }
        if (igPreview !== null) {
          igPreview.hidden = preview === null;
          igPreview.classList.toggle(
            "plaque-ig--long",
            (preview?.handle.length ?? 0) > 22,
          );
          if (igPreviewLink instanceof HTMLAnchorElement) {
            igPreviewLink.href = preview?.url ?? "https://www.instagram.com/";
            igPreviewLink.textContent = preview?.handle ?? "";
          }
        }
        syncQrCard(preview, debounceQr);
      };

      if (isLocalPreview() && getApiToken() === "") {
        const localOverride = readLocalIg();
        if (localOverride.hasOverride) {
          savedIg = localOverride.value;
          previewIg = localOverride.value;
        }
      }
      applyUi(savedIg, previewIg, false);

      void (async () => {
        if (await useOverlayMode()) return;
        try {
          const raw = await api.getPaintingFile(INSTAGRAM_PATH);
          if (raw === null) return;
          clearLocalIg();
          if (!secPlaque.isConnected || dirty || editing) return;
          const parsed = parseInstagram(raw);
          if (!parsed.ok) return;
          if ((parsed.value?.handle ?? "") !== (savedIg?.handle ?? "")) {
            savedIg = parsed.value;
            previewIg = parsed.value;
            applyUi(savedIg, previewIg, false);
          }
        } catch (err: unknown) {
          reportError("studio.instagram_load_failed", err);
        }
      })();

      const openEditor = (): void => {
        if (saving) return;
        editing = true;
        clearError();
        if (igInput instanceof HTMLInputElement) {
          igInput.value = savedIg?.handle ?? "";
        }
        applyUi(savedIg, previewIg, true);
        if (igInput instanceof HTMLInputElement) {
          igInput.focus();
          igInput.select();
        }
      };

      const cancelEditor = (): void => {
        if (saving) return;
        editing = false;
        previewIg = savedIg;
        clearError();
        applyUi(savedIg, previewIg, false);
        if (savedIg !== null && igEdit instanceof HTMLElement) {
          igEdit.focus();
        } else if (igAdd instanceof HTMLElement) {
          igAdd.focus();
        }
      };

      const setBusy = (busy: boolean): void => {
        if (igInput instanceof HTMLInputElement) igInput.disabled = busy;
        if (igSave instanceof HTMLButtonElement) igSave.disabled = busy;
        if (igRemove instanceof HTMLButtonElement) igRemove.disabled = busy;
        if (igCancel instanceof HTMLButtonElement) igCancel.disabled = busy;
      };

      const applyLocalSave = (next: ParsedInstagram | null): boolean => {
        writeLocalIg(next);
        savedIg = next;
        previewIg = next;
        editing = false;
        if (!secPlaque.isConnected) return false;
        clearError();
        applyUi(savedIg, previewIg, false);
        return true;
      };

      const persistInstagram = async (
        next: ParsedInstagram | null,
      ): Promise<boolean> => {
        if (saving) return false;
        saving = true;
        dirty = true;
        setBusy(true);
        try {
          if (await useOverlayMode()) {
            return applyLocalSave(next);
          }
          setStatus(
            next === null
              ? "Removing Instagram… (live in a few minutes)"
              : `Saving ${next.handle}… (live in a few minutes)`,
          );
          await api.commitFiles(
            next === null
              ? "Remove Instagram handle"
              : "Update Instagram handle",
            [
              {
                path: INSTAGRAM_PATH,
                blob: next === null ? "" : `${next.handle}\n`,
              },
            ],
          );
          clearLocalIg();
          savedIg = next;
          previewIg = next;
          editing = false;
          if (!secPlaque.isConnected) return false;
          clearError();
          applyUi(savedIg, previewIg, false);
          setStatus(
            next === null
              ? "Instagram removed — your website updates in a few minutes."
              : `Saved ${next.handle} — plaque ready now, website updates in a few minutes.`,
          );
          return true;
        } catch (err: unknown) {
          if (await useOverlayMode()) {
            return applyLocalSave(next);
          }
          if (secPlaque.isConnected) {
            setStatus(errorMessage(err), true);
          }
          reportError("studio.instagram_failed", err);
          return false;
        } finally {
          saving = false;
          setBusy(false);
        }
      };

      igAdd?.addEventListener("click", () => openEditor());
      igEdit?.addEventListener("click", () => openEditor());
      igCancel?.addEventListener("click", () => cancelEditor());

      if (igInput instanceof HTMLInputElement) {
        igInput.addEventListener("input", () => {
          clearError();
          const trimmed = igInput.value.trim();
          const res = parseInstagram(igInput.value);
          if (res.ok && !/^(?:https?|www\.?)$/i.test(trimmed)) {
            previewIg = res.value;
          } else {
            previewIg = savedIg;
          }
          applyUi(savedIg, previewIg, editing, true);
        });
      }

      if (igForm instanceof HTMLFormElement) {
        igForm.addEventListener("keydown", (e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            cancelEditor();
          }
        });
        igForm.addEventListener("submit", (e) => {
          e.preventDefault();
          if (saving) return;
          const raw = igInput instanceof HTMLInputElement ? igInput.value : "";
          const res = parseInstagram(raw);
          if (!res.ok) {
            showError(res.error);
            if (igInput instanceof HTMLInputElement) igInput.focus();
            return;
          }
          if (res.value === null && savedIg === null) {
            showError("Type your @username or paste your Instagram link.");
            if (igInput instanceof HTMLInputElement) igInput.focus();
            return;
          }
          if (res.value?.handle === savedIg?.handle) {
            editing = false;
            previewIg = savedIg;
            clearError();
            applyUi(savedIg, previewIg, false);
            if (igEdit instanceof HTMLElement) igEdit.focus();
            return;
          }
          void persistInstagram(res.value).then((ok) => {
            if (!ok) return;
            if (savedIg !== null && igEdit instanceof HTMLElement) {
              igEdit.focus();
            } else if (igAdd instanceof HTMLElement) {
              igAdd.focus();
            }
          });
        });
      }

      igRemove?.addEventListener("click", () => {
        if (saving) return;
        void persistInstagram(null).then((ok) => {
          if (ok && igAdd instanceof HTMLElement) igAdd.focus();
        });
      });

      if (igPrintBtn !== null) {
        igPrintBtn.addEventListener("click", () => {
          if (igCard?.hidden !== false || renderedQrUrl !== previewIg?.url)
            return;
          printWith([{ el: main, name: "printing-ig" }]);
        });
      }

      if (pdfBtn instanceof HTMLButtonElement) {
        pdfBtn.addEventListener("click", () => {
          if (pdfBtn.disabled) return;
          const svgEl = document.querySelector(".plaque-sig svg");
          const qrImg = document.querySelector(".plaque-qr img");
          if (
            !(svgEl instanceof SVGElement) ||
            !(qrImg instanceof HTMLImageElement)
          )
            return;
          const label = pdfBtn.textContent ?? "Download 5\u00D77\u2033 PDF";
          pdfBtn.disabled = true;
          pdfBtn.textContent = "Preparing PDF\u2026";
          void renderPlaquePdf({
            svgEl,
            qrImg,
            instagram: previewIg?.handle ?? "",
          })
            .then((pdfBytes) => {
              const url = URL.createObjectURL(
                new Blob([pdfBytes], { type: "application/pdf" }),
              );
              const a = document.createElement("a");
              a.href = url;
              a.download = "barbara-straka-plaque-5x7.pdf";
              a.click();
              window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
            })
            .catch((err: unknown) => {
              setStatus(
                "Couldn't prepare the PDF — try again, or use Print plaque.",
                true,
              );
              reportError("studio.plaque_pdf_failed", err);
            })
            .finally(() => {
              pdfBtn.disabled = false;
              pdfBtn.textContent = label;
            });
        });
      }
    }

    const printBtn = document.getElementById("qr-print");
    if (printBtn !== null && printBtn.dataset.wired !== "1") {
      printBtn.dataset.wired = "1";
      printBtn.addEventListener("click", () => {
        printWith([{ el: main, name: "printing-codes" }]);
      });
    }
    // Per-card buttons print just their card.
    for (const el of document.querySelectorAll("#sec-qr .qr-print-one")) {
      if (!(el instanceof HTMLButtonElement) || el.dataset.wired === "1")
        continue;
      el.dataset.wired = "1";
      el.addEventListener("click", () => {
        const sec = document.getElementById("sec-qr");
        const card = el.closest(".qr-card");
        if (sec === null || card === null) return;
        printWith([
          { el: main, name: "printing-codes" },
          { el: sec, name: "printing-one" },
          { el: card, name: "print-this" },
        ]);
      });
    }
  }
  $("leave-admin").addEventListener("click", () => {
    setApiToken("");
    window.location.href = "/";
  });
  // Banner page. Saving and removing commit the announcement file, or
  // update the dev preview locally.
  if (onBanner) {
    const field = $("f-announce");
    const first = $("f-start");
    const last = $("f-end");
    const duration = $("f-duration");
    const save = $("announce-save");
    const clear = $("announce-clear");
    const meta = $("announce-meta");
    // The text and its dates are one saved note. Keep the form locked
    // until all three are known, including the first, empty banner.
    let loadedBanner: string | null = null;
    const setBannerBusy = (busy: boolean): void => {
      for (const control of [field, first, last, duration, save, clear])
        control.disabled = busy;
    };
    const applyDuration = () => {
      if (duration.value === "custom" || !first.validity.valid) return;
      last.value =
        duration.value === ""
          ? ""
          : expiryForDuration(
              Number(duration.value),
              first.value || todayKey(),
            );
    };
    // The preview updates as she types. It fades with opacity only, so
    // reduced motion keeps it.
    let previewGen = 0;
    let previewFade: Animation | null = null;
    const syncBannerPreview = (): void => {
      const preview = document.getElementById("banner-preview");
      if (preview === null) return;
      const text = $("f-announce").value.trim().slice(0, 280);
      const gen = ++previewGen;
      // Cancel any running fade so a stale fade-out doesn't dim new text.
      if (previewFade !== null) {
        previewFade.cancel();
        previewFade = null;
      }
      if (text === "") {
        if (preview.hidden) return;
        // Fade the text out before hiding the element. A new keystroke
        // cancels the hide below.
        if (typeof preview.animate === "function") {
          const out = preview.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 180,
          });
          previewFade = out;
          out.onfinish = () => {
            if (gen !== previewGen) return;
            preview.hidden = true;
            preview.textContent = "";
          };
          return;
        }
        preview.hidden = true;
        preview.textContent = "";
        return;
      }
      const showing = preview.hidden;
      preview.textContent = text;
      preview.hidden = false;
      if (showing && typeof preview.animate === "function") {
        previewFade = preview.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 220,
        });
      }
    };
    // An existing note always keeps its exact dates, even after a text edit.
    function displayBanner(banner: Banner, preview = false) {
      field.value = banner.text;
      first.value = banner.starts ?? "";
      duration.value = !banner.text ? "7" : banner.expires ? "custom" : "";
      last.value = banner.expires ?? "";
      applyDuration();
      syncBannerPreview();
      setBannerRemovable(!!banner.text);
      meta.textContent =
        (preview ? "Preview kept in this browser. " : "") +
        bannerStatus(banner);
      fadeIn(meta);
    }
    function editSchedule() {
      meta.textContent =
        first.value && first.value > todayKey()
          ? "Saving replaces the current note. The new one will appear on the first day you chose."
          : "";
    }
    field.addEventListener("input", syncBannerPreview);
    first.addEventListener("input", () => {
      editSchedule();
      applyDuration();
    });
    last.addEventListener("input", () => {
      editSchedule();
      duration.value = last.value ? "custom" : "";
    });
    duration.addEventListener("change", () => {
      editSchedule();
      applyDuration();
      if (duration.value === "custom") last.focus();
    });
    function loadBanner(raw: string) {
      if (!field.isConnected) return;
      loadedBanner = raw;
      const saved = parseAnnouncement(raw);
      const preview =
        !saved.text && isLocalPreview() && getApiToken() === ""
          ? loadBannerPreview()
          : null;
      displayBanner(preview ?? saved, preview !== null);
      setBannerBusy(false);
    }
    api
      .getBanner()
      .then(loadBanner)
      .catch(async (err: unknown) => {
        if (!field.isConnected) return;
        if (await useOverlayMode()) return loadBanner("");
        meta.textContent =
          err instanceof ApiError && err.status === 401
            ? "Your sign-in has run out. Reload the page and enter the code from your email."
            : "Couldn’t load the banner. Reload the page to try again.";
        fadeIn(meta);
        reportError("studio.banner_load_failed", err);
      });

    clear.addEventListener("click", () => void saveBanner(true));
    save.addEventListener("click", () => void saveBanner(false));

    async function saveBanner(clearMode: boolean) {
      if (save.disabled || loadedBanner === null) return;
      const text = clearMode ? "" : field.value.trim().slice(0, 280);
      if (!clearMode) {
        if (!text) {
          setStatus(
            "Write the announcement first — or Remove banner.",
            true,
            3500,
          );
          field.focus();
          return;
        }
        // WebKit can return false from checkValidity() after a preset
        // clears a valid optional date. Read the current state directly.
        if (!first.validity.valid || !last.validity.valid) {
          setStatus("Please finish entering the date.", true);
          (!first.validity.valid ? first : last).focus();
          return;
        }
        applyDuration();
        if (duration.value && !last.value) {
          setStatus("Pick a last day or choose No end date.", true);
          last.focus();
          return;
        }
        if (last.value && last.value < first.value) {
          setStatus("The last day can’t be before the first day.", true);
          last.focus();
          return;
        }
        if (last.value && last.value < todayKey()) {
          setStatus("Choose today or a later date for the last day.", true);
          last.focus();
          return;
        }
      }
      const body = formatAnnouncement(text, last.value || null, first.value);
      const parsed = parseAnnouncement(body);
      setBannerBusy(true);
      setStatus("Publishing banner… (live in a few minutes)");
      try {
        const translation = parsed.text
          ? await translationFor("banner", "", {
              title: parsed.text,
              description: "",
              alt: "",
              medium: "",
            }).catch(() => null)
          : null;
        await api.commitFiles(
          "Update homepage banner",
          [
            { path: BANNER_PATH, blob: body },
            ...(translation === null ? [] : [translation]),
          ],
          [],
          { [BANNER_PATH]: loadedBanner },
        );
        loadedBanner = body;
        clearBannerPreview();
        if (!field.isConnected) return;
        displayBanner(parsed);
        setStatus(
          !parsed.text
            ? "Banner cleared."
            : parsed.starts && parsed.starts > todayKey()
              ? "Banner scheduled."
              : "Banner updated on the homepage.",
        );
      } catch (err) {
        if (
          !(err instanceof ApiError && err.status === 409) &&
          (await useOverlayMode())
        ) {
          if (!parsed.text) clearBannerPreview();
          else storeBannerPreview(parsed);
          if (!field.isConnected) return;
          displayBanner(parsed, !!parsed.text);
          setStatus(
            !parsed.text
              ? "Banner cleared in this browser."
              : "Banner preview kept in this browser — open the homepage to see it.",
          );
          return;
        }
        if (field.isConnected) setStatus(errorMessage(err), true);
        reportError("studio.banner_failed", err);
      } finally {
        setBannerBusy(false);
      }
    }
  }

  // Guide page: API token, backend status, and browser capabilities.
  if (onGuide) {
    wireLanguageChoices();
    // Animate the Advanced drawer in script for consistent easing.
    wireDrawers(document, "#sec-info details");
    const tokenInput = $("admin-token");
    tokenInput.value = getApiToken();
    tokenInput.addEventListener("change", () => {
      setApiToken(tokenInput.value.trim());
      setStatus("Token saved on this device.");
      void refreshFlags();
    });
    void refreshFlags();
    void refreshCapabilities();
  }

  // Collection page. Painting rooms redirect here after saving.
  if (onCollection) {
    $("collection-refresh").addEventListener(
      "click",
      () => void refreshCollection(),
    );
    wireRowDelete();
    // Wire the server-rendered folds now, before the collection fetch
    // resolves. Re-renders wire them again.
    wireDrawers($("edit-list"), "details");

    // A painting room leaves its confirmation toast in session storage.
    try {
      const flash = window.sessionStorage.getItem("studio-flash");
      if (flash !== null) {
        window.sessionStorage.removeItem("studio-flash");
        setStatus(flash);
      }
    } catch {
      // Session storage is unavailable, so skip the toast.
    }

    // Clear stale module caches so ClientRouter swaps never leave pre-edit SSR
    // rows or old practice state onscreen when returning to the dashboard.
    lastRowsKey = null;
    builtPages = null;
    localRows = null;
    // Clear any tooltip left from the previous page.
    hideReorderHint();
    seedRowsKey();
    void refreshCollection();
    void refreshRowViews();
  }
}

/** "Oct 1, 2026" from Resend's "2026-10-01 10:00:00.123+00", or "". */
function joinedLabel(raw: string): string {
  // Browsers want "+00:00" where Resend writes "+00".
  const t = Date.parse(raw.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"));
  if (!Number.isFinite(t)) return "";
  return new Date(t).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// The Email page's list: everyone who gets her emails, a way to add someone
// she met (they get the confirm email), and a quiet Remove on each line.
function wireList(): void {
  const people = document.getElementById("list-people");
  const summary = document.getElementById("list-summary");
  const status = document.getElementById("list-status");
  const formEl = document.getElementById("list-add");
  const form = formEl instanceof HTMLFormElement ? formEl : null;
  const inputEl = document.getElementById("list-add-email");
  const input = inputEl instanceof HTMLInputElement ? inputEl : null;
  const searchEl = document.getElementById("list-search");
  const search = searchEl instanceof HTMLInputElement ? searchEl : null;
  const searchWrap = document.getElementById("list-search-wrap");
  if (
    people === null ||
    summary === null ||
    status === null ||
    form === null ||
    input === null ||
    people.dataset.wired === "1"
  )
    return;
  people.dataset.wired = "1";
  const say = (msg: string): void => {
    status.textContent = msg;
    fadeIn(status);
  };

  // A list can grow to hundreds: newest first, 10 to a page, with plain
  // Newer / Older controls and where she is ("26–50 of 820"). Search looks
  // through everyone, not just the page drawn.
  const PAGE = 10;
  let all: Awaited<ReturnType<typeof api.listContacts>>["contacts"] = [];
  let page = 0;
  const pager = document.getElementById("list-pager");
  const range = document.getElementById("list-range");
  const newerEl = document.getElementById("list-newer");
  const newer = newerEl instanceof HTMLButtonElement ? newerEl : null;
  const olderEl = document.getElementById("list-older");
  const older = olderEl instanceof HTMLButtonElement ? olderEl : null;

  const row = (c: (typeof all)[number]): HTMLLIElement => {
    const li = document.createElement("li");
    li.dataset.email = c.email;
    li.classList.toggle("off", c.unsubscribed);
    // Addresses stay blurred for privacy (a visitor, a shared screen)
    // until she hovers, tabs to one, or taps it; a second tap hides it.
    const who = document.createElement("button");
    who.type = "button";
    who.className = "who";
    who.textContent = c.email;
    who.title = "Show this address";
    who.addEventListener("click", () => {
      const shown = li.classList.toggle("shown");
      who.title = shown ? "Hide this address" : "Show this address";
    });
    const when = document.createElement("span");
    when.className = "when";
    const joined = joinedLabel(c.createdAt);
    when.textContent = c.unsubscribed
      ? "unsubscribed"
      : joined === ""
        ? ""
        : `joined ${joined}`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "list-remove";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      if (!window.confirm(`Take ${c.email} off your list?`)) return;
      remove.disabled = true;
      api
        .removeContact(c.email)
        .then(() => {
          say(`Removed ${c.email}.`);
          all = all.filter((x) => x.email !== c.email);
          draw();
          void load();
        })
        .catch((err: unknown) => {
          remove.disabled = false;
          say(`Couldn't remove them: ${errorMessage(err)}`);
        });
    });
    li.appendChild(who);
    li.appendChild(when);
    li.appendChild(remove);
    return li;
  };

  let emptySearchShown = false;
  const draw = (): void => {
    const q = search?.value ?? "";
    const matches = all.filter((c) => matchesSearch(c.email, q));
    const pages = Math.max(1, Math.ceil(matches.length / PAGE));
    page = Math.min(page, pages - 1);
    const start = page * PAGE;
    const slice = matches.slice(start, start + PAGE);
    people.replaceChildren(...slice.map(row));
    if (pager !== null) pager.hidden = matches.length <= PAGE;
    if (range !== null)
      range.textContent = `${start + 1}–${start + slice.length} of ${matches.length}`;
    if (newer !== null) newer.disabled = page === 0;
    if (older !== null) older.disabled = page >= pages - 1;
    if (q !== "" && matches.length === 0) {
      emptySearchShown = true;
      say(`Nobody on your list matches "${q}".`);
    } else if (emptySearchShown) {
      emptySearchShown = false;
      status.textContent = "";
    }
  };
  const turn = (by: number): void => {
    page += by;
    draw();
    // Keep her place: the top of the list, not wherever the button was.
    people.scrollIntoView({ block: "nearest" });
  };
  search?.addEventListener("input", () => {
    page = 0;
    draw();
  });
  newer?.addEventListener("click", () => turn(-1));
  older?.addEventListener("click", () => turn(1));

  const load = async (): Promise<void> => {
    let data: Awaited<ReturnType<typeof api.listContacts>>;
    try {
      data = await api.listContacts();
    } catch (err) {
      summary.textContent = `Couldn't load the list: ${errorMessage(err)}`;
      return;
    }
    const off = data.contacts.length - data.total;
    summary.textContent =
      data.total === 0 && off === 0
        ? "Nobody yet. People join from the Notify me box on the site, or you can add someone below."
        : `${data.total === 1 ? "1 person gets" : `${data.total} people get`} your emails` +
          (off > 0 ? `, and ${off} unsubscribed.` : ".") +
          (data.total >= 900 ? " You're close to the free plan's 1,000." : "");
    // Newest first; Resend's dates sort as text.
    all = [...data.contacts].sort((x, y) =>
      y.createdAt.localeCompare(x.createdAt),
    );
    if (searchWrap !== null) searchWrap.hidden = all.length < SEARCH_FROM;
    draw();
  };

  input.addEventListener("input", () => {
    status.textContent = "";
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (input.readOnly) return;
    const email = input.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      say("That email doesn't look right — check it and try again.");
      input.focus();
      return;
    }
    const btnEl = document.getElementById("list-add-send");
    const btn = btnEl instanceof HTMLButtonElement ? btnEl : null;
    if (btn !== null) btn.disabled = true;
    input.readOnly = true;
    say("Sending…");
    api
      .inviteContact(email)
      .then((r) => {
        if (!r.already && !r.emailed) {
          say(
            `Couldn't send the invite to ${email} just now. Try again in a few minutes.`,
          );
          return;
        }
        input.value = "";
        say(
          r.already
            ? `${email} is already on your list.`
            : `Sent. ${email} joins when they tap the link in that email.`,
        );
      })
      .catch((err: unknown) => {
        say(`Couldn't send it: ${errorMessage(err)}`);
      })
      .finally(() => {
        input.readOnly = false;
        if (btn !== null) btn.disabled = false;
      });
  });

  void load();
}

// The subscriber count, confirmation and receipt all belong to the exact
// words on the screen when she pressed Send.
function wireBroadcast(): void {
  const btn = document.getElementById("email-send");
  const status = document.getElementById("email-status");
  const subject = document.getElementById("email-subject");
  const body = document.getElementById("email-body");
  if (
    !(btn instanceof HTMLButtonElement) ||
    !status ||
    !(subject instanceof HTMLInputElement) ||
    !(body instanceof HTMLTextAreaElement) ||
    btn.dataset.wired
  )
    return;
  btn.dataset.wired = "1";
  const busy = (sending: boolean) => {
    btn.disabled = sending;
    subject.readOnly = body.readOnly = sending;
  };
  const clearReceipt = () => {
    if (!btn.disabled) status.textContent = "";
  };
  subject.addEventListener("input", clearReceipt);
  body.addEventListener("input", clearReceipt);
  btn.addEventListener("click", async () => {
    if (btn.disabled) return;
    const copy = readEmailCopy();
    busy(true);
    status.textContent = "Checking your email list…";
    fadeIn(status);
    try {
      const total = await api.emailSubscriberCount();
      if (!btn.isConnected) return;
      if (total === 0) {
        status.textContent = "Nobody to email yet — no addresses subscribed.";
        return;
      }
      const question =
        total === null
          ? "Couldn't load the subscriber count — send anyway?"
          : `This will email ${total} ${total === 1 ? "subscriber" : "subscribers"}. Are you sure?`;
      if (!window.confirm(question)) {
        status.textContent = "";
        return;
      }
      status.textContent = "Sending…";
      const r = await api.sendCollectorEmail(copy, total);
      if (!btn.isConnected) return;
      if (r.failed) {
        status.textContent =
          "Couldn't send the email just now. Try again in a few minutes.";
      } else if (r.emailTotal === 0) {
        status.textContent = "Nobody to email yet — no addresses subscribed.";
      } else if (r.repeat) {
        status.textContent = "Already emailed. No second copy was sent.";
      } else if (r.emailed) {
        status.textContent = `Emailed ${r.emailTotal === 1 ? "1 subscriber" : `${r.emailTotal} subscribers`}.`;
      } else {
        status.textContent =
          "The email list isn't set up yet — try again later.";
      }
      fadeIn(status);
    } catch (err) {
      if (status.isConnected) {
        status.textContent =
          err instanceof ApiError
            ? err.message
            : "Couldn't confirm delivery. Try again with the same words to check this send.";
        fadeIn(status);
      }
    } finally {
      busy(false);
    }
  });
}

// Subject and body for the email send, trimmed. The server substitutes the
// standard text for each blank field and adds the sign-off and unsubscribe.
function readEmailCopy(): { subject: string; body: string } {
  const subjectEl = document.getElementById("email-subject");
  const bodyEl = document.getElementById("email-body");
  const subject =
    subjectEl instanceof HTMLInputElement ? subjectEl.value.trim() : "";
  const body = bodyEl instanceof HTMLTextAreaElement ? bodyEl.value.trim() : "";
  return { subject, body };
}

// The email preview is rendered by the server from the same template as the
// real send. Typing refetches it after a short debounce. A failed load
// leaves the fallback text.
function wireEmailPreview(): void {
  const boxEl = document.getElementById("email-preview");
  if (!(boxEl instanceof HTMLElement)) return;
  const subjectEl = document.getElementById("email-preview-subject");
  const bodyEl = document.getElementById("email-preview-body");
  const fallbackEl = document.getElementById("email-preview-fallback");
  if (
    !(subjectEl instanceof HTMLElement) ||
    !(bodyEl instanceof HTMLElement) ||
    !(fallbackEl instanceof HTMLElement)
  )
    return;
  let timer: number | null = null;
  let previewGen = 0;
  const clearPreview = () => {
    boxEl.hidden = true;
    subjectEl.textContent = "";
    if (bodyEl instanceof HTMLIFrameElement) bodyEl.removeAttribute("srcdoc");
  };
  const paint = (
    preview: { subject: string; text: string; html: string } | null,
  ): void => {
    if (preview === null || !(bodyEl instanceof HTMLIFrameElement)) {
      clearPreview();
      fallbackEl.hidden = false;
      return;
    }
    subjectEl.textContent = preview.subject;
    // The frame fits the email, with no empty band under it. Scripts stay
    // off in the sandbox; same-origin only lets the page read its height.
    if (bodyEl.dataset.fitWired !== "1") {
      bodyEl.dataset.fitWired = "1";
      bodyEl.addEventListener("load", () => {
        const doc = bodyEl.contentDocument;
        if (doc === null) return;
        // A document is never measured shorter than its frame, so shrink
        // the frame first, then fit it to what's inside.
        bodyEl.style.height = "1px";
        bodyEl.style.height = `${doc.documentElement.scrollHeight + 4}px`;
      });
    }
    // Resend replaces the unsubscribe placeholder at send time, so show a
    // readable stand-in. The iframe is sandboxed from the page.
    bodyEl.srcdoc = preview.html.replace(
      "{{{RESEND_UNSUBSCRIBE_URL}}}",
      "(unsubscribe link added automatically)",
    );
    fallbackEl.hidden = true;
    boxEl.hidden = false;
    fadeIn(boxEl);
  };
  const refresh = (): void => {
    const gen = ++previewGen;
    void api.emailPreview(readEmailCopy()).then((preview) => {
      if (gen !== previewGen || !boxEl.isConnected) return;
      paint(preview);
    });
  };
  refresh();
  for (const id of ["email-subject", "email-body"]) {
    const fieldEl = document.getElementById(id);
    const field =
      fieldEl instanceof HTMLInputElement ||
      fieldEl instanceof HTMLTextAreaElement
        ? fieldEl
        : null;
    if (field !== null && field.dataset.previewWired !== "1") {
      field.dataset.previewWired = "1";
      field.addEventListener("input", () => {
        if (timer !== null) window.clearTimeout(timer);
        // An older response can arrive during the debounce itself.
        previewGen++;
        clearPreview();
        fallbackEl.hidden = true;
        timer = window.setTimeout(refresh, 300);
      });
    }
  }
}

// ClientRouter swaps pages without re-running this bundle, so init runs on
// astro:page-load, which fires on the first load and every navigation. The
// listener persists across swaps, so it needs no guard.
document.addEventListener("astro:page-load", () => void init());
