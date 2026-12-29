import { $, maybe } from "../../lib/dom";
import { drawerOpen, snapDrawer } from "../../lib/drawer";
import { SEARCH_FROM, matchesSearch } from "../../lib/studio-rows";

/** Studio search: once the list is long, a box filters every group by
 * title. Folds with a match open while she searches and go back to how
 * she left them when the box is cleared. */
export function searchQuery(): string {
  return maybe("collection-search")?.value.trim() ?? "";
}

export function foldBeforeSearch(group: HTMLDetailsElement): boolean {
  return group.dataset.openBefore === undefined
    ? drawerOpen(group)
    : group.dataset.openBefore === "1";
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
  // A bulk deletion would also remove paintings hidden by this search.
  const tools = list.querySelector(".fold-tools");
  if (tools instanceof HTMLElement)
    tools.hidden = list.querySelector(".trash-fold .row-card[hidden]") !== null;
  for (const group of list.querySelectorAll("[data-group]")) {
    if (!(group instanceof HTMLElement)) continue;
    const any = group.querySelector(".row-card:not([hidden])") !== null;
    group.hidden = query !== "" && !any;
    if (group instanceof HTMLDetailsElement) {
      if (query !== "" && any) {
        if (group.dataset.openBefore === undefined)
          group.dataset.openBefore = drawerOpen(group) ? "1" : "0";
        snapDrawer(group, true);
      } else if (query === "" && group.dataset.openBefore !== undefined) {
        snapDrawer(group, foldBeforeSearch(group));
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
