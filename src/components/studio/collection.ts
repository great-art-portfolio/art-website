import { api, ApiError, publishingKeyExpiry } from "../../lib/api";
import { $, isLocalPreview, maybe } from "../../lib/dom";
import { drawerOpen, wireDrawer, wireDrawers } from "../../lib/drawer";
import { errorMessage } from "../../lib/errors";
import { parseBakedCollection, type BakedRow } from "../../lib/schemas";
import { paintingViewCounts } from "../../lib/metrics-view";
import { keyWarning } from "../../lib/key-expiry";
import { studioRowHtml as rowHtml, viewsLabel } from "../../lib/studio-rows";
import {
  compareGalleryOrder,
  groupByAvailability,
  SITE_URL,
  slugifyTitle,
} from "../../lib/site";
import { requireSamePainting } from "../../lib/painting-save";
import { paintingLabelPath } from "../../lib/painting-label";
import { parsePainting, setOrder } from "../../lib/painting-edit";
import {
  clearPracticeOverlay,
  loadPracticeOverlay,
  practiceCount,
  practiceUpsert,
  type PracticeOverlay,
} from "../../lib/practice";
import { trashExpired, isPublishDue, todayKey } from "../../lib/painting-edit";
import { onStudioPage, setStatus, reveal, useOverlayMode } from "./common";
import { catchUpTranslations } from "./translations";
import { publishDueRows } from "./scheduled";
import { purgeRows, wireRowDelete } from "./trash";
import {
  reorderSlug,
  wireReorder,
  wireReorderHint,
  hideReorderHint,
} from "./reorder";
import { wireSearch, applySearch } from "./search";

/** `/api/status` is public, so it doubles as the API-presence probe. */
async function apiReachable(): Promise<boolean> {
  try {
    await api.status();
    return true;
  } catch {
    return false;
  }
}

export interface LocalPainting {
  slug: string;
  slugHistory?: string | undefined;
  title: string;
  price: number;
  sold: boolean;
  draft: boolean;
  /** Scheduled go-live ("YYYY-MM-DD", "" when none). */
  publishOn: string;
  /** trashedAt is "YYYY-MM-DD", or "" when never trashed. */
  trash: boolean;
  trashedAt: string;
  /** Saved Markdown at the time the row was displayed. */
  snapshot?: string;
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
  uploadId: string;
  photoVersion: string;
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
    baked.uploadId === row.uploadId &&
    !baked.trash &&
    baked.draft === row.draft
  );
}

function rowFor(mdPath: string, content: string | null): LocalPainting[] {
  if (content === null) return [];
  const p = parsePainting(content);
  if (p === null || p.title === "") return [];
  const slug = slugifyTitle(p.title);
  const baked = builtPages?.get(mdPath);
  return [
    {
      slug,
      slugHistory: p.slugHistory,
      title: p.title,
      price: Number(p.price),
      sold: p.sold,
      draft: p.draft,
      publishOn: p.publishOn,
      trash: p.trash,
      trashedAt: p.trashedAt,
      snapshot: content,
      image:
        baked?.uploadId === p.uploadId && baked.photoVersion === p.photoVersion
          ? baked.image
          : "",
      alt: p.alt,
      description: p.description,
      widthIn: p.widthIn,
      heightIn: p.heightIn,
      depthIn: p.depthIn,
      medium: p.medium,
      mdPath,
      uploadId: p.uploadId,
      photoVersion: p.photoVersion,
      views: 0,
      order: p.order,
    },
  ];
}

// A deployment can skip an intermediate rename or replacement. Recheck
// only the matching file on a new build or following a failed read.
const retryDeployment = new WeakSet<LocalPainting>();
async function checkDeployment(
  row: LocalPainting,
  ready: BakedRow,
  active: () => boolean,
): Promise<void> {
  retryDeployment.delete(row);
  const before = row.snapshot;
  try {
    const content = await api.getPaintingFile(row.mdPath);
    if (!active() || row.snapshot !== before) return;
    const [fresh] = rowFor(row.mdPath, content);
    const deployed = builtPages?.get(row.mdPath);
    if (
      fresh &&
      !fresh.trash &&
      pageReady(fresh, ready) &&
      pageReady(fresh, deployed) &&
      fresh.photoVersion === ready.photoVersion &&
      fresh.image
    ) {
      Object.assign(row, fresh, { building: false });
      renderRows(lastRenderedRows);
    }
  } catch {
    if (active() && row.snapshot === before) retryDeployment.add(row);
  }
}

function waitForPages(
  list: HTMLElement,
  rows: LocalPainting[],
  attempt = 0,
): void {
  window.clearTimeout(pageCheck);
  // A photo replacement keeps its editor available during the rebuild.
  const waiting = (row: LocalPainting) =>
    row.building || (!row.trash && row.snapshot && !row.image);
  if (!rows.some(waiting)) return;
  // Poll only the built page. Never run collection cleanup or publishing.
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
              const previous = builtPages;
              builtPages = new Map(baked.map((row) => [row.mdPath, row]));
              let changed = false;
              for (const row of rows) {
                const ready = builtPages.get(row.mdPath);
                if (
                  !waiting(row) ||
                  !ready ||
                  row.uploadId !== ready.uploadId ||
                  ready.trash
                )
                  continue;
                const prior = previous?.get(row.mdPath);
                const changedBuild =
                  !prior ||
                  prior.slug !== ready.slug ||
                  prior.uploadId !== ready.uploadId ||
                  prior.draft !== ready.draft ||
                  prior.trash !== ready.trash ||
                  prior.photoVersion !== ready.photoVersion;
                const samePage = pageReady(row, ready);
                const samePhoto = ready.photoVersion === row.photoVersion;
                if (
                  (!samePage || !samePhoto) &&
                  (changedBuild || retryDeployment.has(row))
                )
                  void checkDeployment(row, ready, active);
                if (!samePage) continue;
                // The editor checks the latest photo itself. Its link only
                // needs a matching file, upload, route and visibility.
                const image = samePhoto ? ready.image : "";
                if (row.building || row.image !== image) changed = true;
                row.building = false;
                row.image = image;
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
      slugHistory: r.slugHistory,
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
      medium: r.medium,
      mdPath: r.mdPath,
      uploadId: r.uploadId,
      photoVersion: r.photoVersion,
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
      slugHistory: prev?.slugHistory,
      // Practice rows skip trash — Delete drops them from the overlay.
      trash: false,
      trashedAt: "",
      image: prev?.image ?? "",
      mdPath: prev?.mdPath ?? "",
      uploadId: prev?.uploadId ?? "",
      photoVersion: prev?.photoVersion ?? "",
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
      if (!clearPracticeOverlay()) {
        setStatus("This browser couldn’t clear your practice changes.", true);
        return;
      }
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
        r.uploadId,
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
    const { qrSvg } = await import("../../lib/qr");
    await Promise.all(
      empty.map(async (el) => {
        const row = el
          .closest(".row-actions")
          ?.querySelector<HTMLButtonElement>(".row-del");
        if (!row?.dataset.md) return;
        const path = await paintingLabelPath(
          row.dataset.md,
          row.dataset.uploadId,
        );
        el.innerHTML = qrSvg(SITE_URL + path, 0);
      }),
    );
  } catch {
    // Leave the plain link.
  }
}

function renderRows(rows: LocalPainting[]): void {
  const list = $("edit-list");
  $("collection-refresh").hidden = true;
  lastRenderedRows = rows;
  applyViewCounts(list, rows);
  waitForPages(list, rows);
  // These are idempotent, so they also cover the server-rendered first paint.
  wireReorder(list, persistOrder);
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
  wireReorder(list, persistOrder);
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
  const list = rows.closest("#edit-list");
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
    // Every slot matters, including ones the drag didn't touch. Another
    // tab may have moved one of those paintings into a slot we're taking.
    // Check the displayed order before merging any unrelated edits.
    const changed =
      "The gallery changed in another tab. Check the updated order and try again.";
    const checked = await Promise.all(
      slugs.map(async (slug, i) => {
        const row = bySlug.get(slug);
        if (!row?.mdPath) throw new Error(changed);
        const content = await api.getPaintingFile(row.mdPath);
        if (content === null) throw new Error(changed);
        const latest = requireSamePainting(
          parsePainting(content),
          row.uploadId,
        );
        if (
          latest.order !== row.order ||
          latest.title !== row.title ||
          latest.sold !== row.sold ||
          latest.trash ||
          latest.draft
        )
          throw new Error(changed);
        return { row, content, i };
      }),
    );
    const files: Array<{ path: string; blob: string }> = [];
    const expected: Record<string, string> = {};
    for (const { row, content, i } of checked) {
      if (row.order === i) continue;
      expected[row.mdPath] = content;
      files.push({ path: row.mdPath, blob: setOrder(content, i) });
    }
    if (files.length === 0) return;
    setStatus(
      `Saving the ${kind.toLowerCase()} order… (live in a few minutes)`,
    );
    await api.commitFiles("Reorder gallery", files, [], expected);
    if (!list?.isConnected) return;
    // Update rows locally. Re-reading from the API can briefly return the
    // old order.
    for (const { row, i } of checked) {
      if (row.order === i) continue;
      row.order = i;
      if (row.snapshot) row.snapshot = setOrder(row.snapshot, i);
    }
    renderRows(lastRenderedRows);
    setStatus(`${kind} order saved — live in a few minutes.`);
  } catch (err) {
    if (!list?.isConnected) return;
    // Dragging moved the card without changing the render key. Restore
    // the last confirmed order even if the follow-up read also fails.
    lastRowsKey = null;
    renderRows(lastRenderedRows);
    setStatus(errorMessage(err), true);
    await refreshCollection(false).catch(() => undefined);
  }
}

async function showCollectionLoadError(
  err: unknown,
  list: HTMLElement,
  active: () => boolean,
): Promise<void> {
  const retry = maybe("collection-refresh");
  if (!active() || retry === null) return;
  // The error replaces the cards. A successful retry must draw them
  // again even when every file still matches the built page.
  lastRowsKey = null;
  lastRenderedRows = [];
  window.clearTimeout(pageCheck);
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
let publishingDue: ReturnType<typeof publishDueRows> | undefined;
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
  const rows = contents.flatMap(({ f, content }) =>
    rowFor(`src/content/paintings/${f}`, content),
  );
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
      const latest = await publishingDue;
      live = live.flatMap((row) => {
        const content = latest.get(row.mdPath);
        return content === undefined ? [row] : rowFor(row.mdPath, content);
      });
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

// Keep a single response for this visit. Rows and analytics can arrive in
// either order, and a later re-render must keep the same counts.
let pageViews: Array<{ slug: string; views: number }> = [];
function applyViewCounts(list: HTMLElement, rows: LocalPainting[]) {
  const counts = paintingViewCounts(rows, pageViews);
  for (const row of rows) row.views = counts.get(row.slug) ?? 0;
  // Patch the existing markup too. A count change shouldn't reload photos.
  for (const el of list.querySelectorAll<HTMLElement>("[data-views-for]")) {
    const count = counts.get(el.dataset.viewsFor ?? "") ?? 0;
    const next = count > 0 ? ` · ${viewsLabel(count)}` : "";
    if (el.textContent !== next) el.textContent = next;
  }
}

async function refreshRowViews(list: HTMLElement): Promise<void> {
  try {
    const { views } = await api.paintingViews();
    if (!list.isConnected) return;
    pageViews = views;
    applyViewCounts(list, lastRenderedRows);
  } catch {
    // Counts are optional. Leave this visit's rows unnumbered.
  }
}

onStudioPage("edit-list", () => {
  $("collection-refresh").addEventListener(
    "click",
    () => void refreshCollection(),
  );
  wireRowDelete(
    () => lastRenderedRows,
    refreshCollection,
    renderLocalCollection,
  );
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
  lastRenderedRows = [];
  pageViews = [];
  builtPages = null;
  localRows = null;
  // Clear any tooltip left from the previous page.
  hideReorderHint();
  seedRowsKey();
  void refreshCollection();
  void refreshRowViews($("edit-list"));
});
