import { errorMessage } from "../../lib/errors";
import { setStatus } from "./common";
import { searchQuery } from "./search";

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

export function reorderSlug(card: Element): string | null {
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

export function wireReorder(
  list: HTMLElement,
  persistOrder: (rows: Element | null, moved: string) => Promise<void>,
): void {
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
    const slug = dragSlug;
    const target = reorderSlug(card);
    dragSlug = null;
    if (!target) return;
    // Queue the move, not the DOM order. The preceding save may redraw
    // the cards or roll back a failed drop before this one runs.
    reorderQueue = reorderQueue
      .then(() => {
        if (!list.isConnected) return;
        const moving = draggedCard(list, slug);
        const anchor = draggedCard(list, target);
        const group = anchor?.closest(".group-rows");
        if (!moving || !anchor || !group || moving.parentElement !== group)
          return;
        group.insertBefore(moving, after ? anchor.nextSibling : anchor);
        return persistOrder(group, slug);
      })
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

export function hideReorderHint(): void {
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

export function wireReorderHint(list: HTMLElement): void {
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
