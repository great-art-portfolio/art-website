import { $, maybe } from "../../lib/dom";
import { SEARCH_FROM, matchesSearch } from "../../lib/studio-rows";

/** Studio search: once the list is long, a box filters every group by
 * title. Folds with a match open while she searches and go back to how
 * she left them when the box is cleared. */
export function searchQuery(): string {
  return maybe("collection-search")?.value.trim() ?? "";
}

export function applySearch(list: HTMLElement): void {
  const wrap = maybe("collection-search-wrap");
  if (wrap === null) return;
  const cards = list.querySelectorAll(".row-card");
  const long = cards.length > SEARCH_FROM;
  wrap.hidden = !long;
  // A hidden search must not keep blocking drag-to-reorder.
  const search = maybe("collection-search");
  if (!long && search) search.value = "";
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

export function wireSearch(list: HTMLElement): void {
  const input = maybe("collection-search");
  if (input === null || input.dataset.wired === "1") return;
  input.dataset.wired = "1";
  input.addEventListener("input", () => applySearch(list));
}

/** Available sits on top, with Drafts, Sold, and Trash in folds below.
 * Only Available and Sold can be dragged to reorder. */
