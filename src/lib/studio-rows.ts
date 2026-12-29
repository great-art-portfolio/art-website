import { dollarsToCents, formatPriceCAD } from "./money";
import { groupByAvailability, compareGalleryOrder } from "./site";
import { viewsLabel } from "./views";

/** One dashboard row. The server and client share this renderer so their
 * markup matches. */
export interface StudioRowInput {
  slug: string;
  title: string;
  price: number;
  image: string;
  mdPath: string;
  uploadId: string;
  /** Drafts link the photo and title to the studio room, since they have
   * no buyer page. */
  draft: boolean;
  /** Scheduled publish date ("YYYY-MM-DD", "" when none), shown on drafts. */
  publishOn: string;
  /** Trashed rows offer Restore and Delete forever only. */
  trash: boolean;
  building?: boolean;
  /** Views over the past 30 days. 0 when unknown, which hides the count. */
  views: number;
}

const pencilIcon =
  `<svg class="ico" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">` +
  `<path d="M11.2 2.3l2.5 2.5L6 12.5l-3.4.9.9-3.4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" /></svg>`;
const trashIcon =
  `<svg class="ico" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">` +
  `<path d="M2.5 4h11M6.5 4V2.5h3V4M4 4l.8 10h6.4L12 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>`;
const undoIcon =
  `<svg class="ico" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">` +
  `<path d="M6 3.5L2.5 7l3.5 3.5M2.5 7H10a3.5 3.5 0 010 7H7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>`;

export { viewsLabel } from "./views";

export function studioRowHtml(r: StudioRowInput): string {
  const esc = (s: string): string =>
    s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const cents = dollarsToCents(Number(r.price));
  const price = cents === null ? "Price?" : formatPriceCAD(cents);
  // Practice uploads keep text locally, without a photo, editor or public
  // page. A painting already in the build still has its usual edit link.
  const practiceOnly = r.mdPath === "";
  const viewHref =
    r.mdPath && r.draft
      ? `/admin/paintings/${esc(r.slug)}`
      : `/paintings/${esc(r.slug)}`;
  const link = (cls: string, content: string): string =>
    r.trash || r.building || practiceOnly
      ? `<span class="${cls}">${content}</span>`
      : `<a class="${cls}" href="${viewHref}" aria-label="${esc(r.title)}">${content}</a>`;
  const photo =
    r.image === ""
      ? ""
      : link(
          "row-photo",
          `<img class="thumb" src="${esc(r.image)}" alt="" loading="lazy" />`,
        );
  // View counts load separately and are patched into this span, which is
  // hidden until then so the row doesn't shift.
  const views =
    `<span class="row-views" data-views-for="${esc(r.slug)}">` +
    (r.views > 0 ? ` · ${viewsLabel(r.views)}` : "") +
    `</span>`;
  // Trashed rows offer Restore and Delete forever. Other rows offer Edit
  // and Delete, which moves to trash for 30 days. Published rows also link
  // to their printable QR card.
  const qr =
    !r.trash && !r.draft && !r.building && !practiceOnly
      ? `<a class="row-qr" href="/admin/qr-codes#qr-${esc(r.slug)}">` +
        `<span class="qr-mini" aria-hidden="true"></span>QR code</a>`
      : "";
  const target = `data-slug="${esc(r.slug)}" data-title="${esc(r.title)}" data-md="${esc(r.mdPath)}" data-upload-id="${esc(r.uploadId)}"`;
  const actions = r.trash
    ? `<button type="button" class="row-restore" ${target}>${undoIcon}Restore</button>` +
      `<button type="button" class="row-del" data-purge="1" ${target}>${trashIcon}Delete forever</button>`
    : (practiceOnly
        ? '<span class="hint">Practice only. There’s no saved photo or page to edit.</span>'
        : r.building
          ? '<span class="hint" role="status">Saved. Preparing the page…</span>'
          : `<a class="row-edit" href="/admin/paintings/${esc(r.slug)}">${pencilIcon}Edit</a>`) +
      qr +
      `<button type="button" class="row-del" ${target}>${trashIcon}Delete</button>`;
  // Scheduled drafts show their publish date.
  const schedule =
    !r.trash && r.draft && r.publishOn !== ""
      ? `<span> · goes live ${esc(r.publishOn)}</span>`
      : "";
  return (
    `<li class="row-card">${photo}<span class="row-body">` +
    link("row-title", `<strong>${esc(r.title)}</strong>`) +
    // Price, schedule, and views share one line under the title.
    `<span class="row-meta">${price}${schedule}${views}</span>` +
    `<span class="row-actions">${actions}</span></span></li>`
  );
}

type CollectionRow = StudioRowInput & {
  sold: boolean;
  order: number | null;
};

/** Both the initial page and each refresh use the same grouping, order,
 * counts and actions. Values from paintings are escaped in studioRowHtml. */
export function studioCollectionHtml(rows: CollectionRow[]): string {
  if (!rows.length)
    return '<p class="list-plain">Nothing here yet — tap Add painting above.</p>';
  const byTitle = (a: CollectionRow, b: CollectionRow) =>
    a.title.localeCompare(b.title);
  const live = rows.filter((r) => !r.trash);
  const { available, sold } = groupByAvailability(live.filter((r) => !r.draft));
  const drafts = live.filter((r) => r.draft).sort(byTitle);
  const trash = rows.filter((r) => r.trash).sort(byTitle);
  const cards = (group: CollectionRow[]) =>
    `<ul class="group-rows">${group.map(studioRowHtml).join("") || '<li class="list-plain">Nothing available right now.</li>'}</ul>`;
  const fold = (
    group: "drafts" | "sold" | "trash",
    paintings: CollectionRow[],
    label: string,
  ) => {
    if (!paintings.length) return "";
    const tools =
      group === "trash"
        ? '<div class="fold-tools"><button type="button" class="row-empty">Empty trash</button></div>' +
          '<p class="hint">Anything here over 30 days old clears itself. Deleted forever is forever.</p>'
        : "";
    return (
      `<details class="${group}-fold" data-group="${group}"${group === "trash" ? "" : " open"}>` +
      `<summary>${paintings.length} ${label}</summary>` +
      tools +
      cards(paintings) +
      "</details>"
    );
  };
  return (
    `<div class="list-group" data-group="available">${cards(available.sort(compareGalleryOrder))}</div>` +
    fold("drafts", drafts, drafts.length === 1 ? "draft" : "drafts") +
    fold("sold", sold.sort(compareGalleryOrder), "sold") +
    fold("trash", trash, "trashed")
  );
}

/** The studio list shows its search box past this many paintings. */
export const SEARCH_FROM = 12;

/** True when a title matches what she typed: every word, anywhere, with
 * case and accents ignored ("riviere" finds "Rivière"). */
export function matchesSearch(title: string, query: string): boolean {
  const fold = (s: string): string =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const haystack = fold(title);
  return fold(query)
    .split(/\s+/)
    .filter((w) => w !== "")
    .every((w) => haystack.includes(w));
}
