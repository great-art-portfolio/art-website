import { todayKey } from "./studio-date.ts";
export { todayKey, STUDIO_TIME_ZONE } from "./studio-date.ts";

/** Frontmatter parsing and patching, shared by both edit flows. Edits are
 * line-based, so unknown keys pass through untouched. */

export interface ParsedPainting {
  title: string;
  price: string;
  alt: string;
  description: string;
  widthIn: string;
  heightIn: string;
  depthIn: string;
  medium: string;
  draft: boolean;
  sold: boolean;
  /** Scheduled publish date ("YYYY-MM-DD", "" when none). */
  publishOn: string;
  /** The draft's email choice. Only publication can trigger delivery. */
  alertOnPublish: string;
  announcementId: string;
  uploadId: string;
  photoVersion: string;
  /** Previous slugs that still resolve after a rename ("a, b", "" when
   * none). */
  slugHistory: string;
  /** trashedAt is "YYYY-MM-DD", or "" when never trashed. */
  trash: boolean;
  trashedAt: string;
  /** Photo filename and AR model refs, used when rebuilding models after a
   * dimension change. */
  image: string;
  detailPhotos?: string[];
  modelGlb: string;
  modelUsdz: string;
  /** Gallery position from `order:`. Null until first reordered. */
  order: number | null;
}

/** Repo paths a permanent delete removes: the .md, photos, and AR models. */
export function paintingFilePaths(mdPath: string, p: ParsedPainting): string[] {
  const paths = [mdPath];
  if (p.image !== "") paths.push(`src/content/paintings/${p.image}`);
  for (const file of p.detailPhotos ?? [])
    paths.push("src/content/paintings/" + file);
  for (const m of [p.modelGlb, p.modelUsdz]) {
    if (m.startsWith("/models/")) paths.push(`public${m}`);
  }
  return paths;
}

/** Discard a retired preview in the same commit that drops its references.
 * A later purge can no longer discover it. Only the painting's own file
 * stem is safe here, since older entries can borrow another work's models. */
export function retiredModels(
  mdPath: string,
  before: ParsedPainting,
  after: string,
): string[] {
  const next = parsePainting(after);
  if (!next) return [];
  const stem = mdPath.split("/").pop()?.replace(/\.md$/, "");
  const removed: string[] = [];
  for (const ext of ["glb", "usdz"]) {
    const ref = `/models/${stem}.${ext}`;
    if (
      [before.modelGlb, before.modelUsdz].includes(ref) &&
      ![next.modelGlb, next.modelUsdz].includes(ref)
    )
      removed.push("public" + ref);
  }
  return removed;
}

export interface PaintingEdits {
  detailPhotos?: string[];
  title: string;
  price: string;
  alt: string;
  description: string;
  widthIn: string;
  heightIn: string;
  depthIn: string;
  medium: string;
  draft: boolean;
  sold: boolean;
  /** A date sets the schedule, "" clears it, and undefined leaves it. */
  publishOn?: string;
  /** The draft's email choice (formatAlerts). An empty string clears it. */
  alertOnPublish?: string;
  /** A history string sets the previous slugs, and "" clears them. */
  slugHistory?: string | undefined;
  photoVersion?: string;
  /** The day it went live ("YYYY-MM-DD"); undefined leaves the date. */
  dateAdded?: string;
  /** Set after an AR rebuild. When omitted, existing refs are kept. */
  modelGlb?: string;
  modelUsdz?: string;
}

/** Quotes a one-line YAML string with escapes. Line breaks of any kind,
 * including the U+2028/U+2029 separators pasted text can carry, become
 * spaces: one would end the line in some readers and not others, and
 * corrupt the file on the next save. */
export function yamlQuote(s: string): string {
  const oneLine = s.replace(/[\r\n\u2028\u2029]+/g, " ");
  return `"${oneLine.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Runs `edit` on the frontmatter only (between the --- fences), so a
 * description line that happens to start with "medium:" or "order:" is
 * never touched. Files without frontmatter pass through. */
function inFront(md: string, edit: (front: string) => string): string {
  const m = /^(---\r?\n)([\s\S]*?)(\r?\n---)/.exec(md);
  if (m === null) return md;
  const [whole, open = "", front = "", close = ""] = m;
  return open + edit(front) + close + md.slice(whole.length);
}

/** An older studio tab can still send a replacement with unchanged markdown.
 * Require a new version in the same commit so the markdown check protects
 * the photo and models too. Initial uploads already use create-only saves. */
export function unversionedReplacement(
  before: string | null,
  after: string,
  files: readonly { path: string }[],
): boolean {
  if (before === null) return false;
  const saved = parsePainting(before);
  if (
    !saved?.image ||
    !files.some((f) => f.path === `src/content/paintings/${saved.image}`)
  )
    return false;
  const version = parsePainting(after)?.photoVersion;
  return !version || version === saved.photoVersion;
}

/** A whole frontmatter line for `key`, with its line break. */
const keyLine = (key: string): RegExp =>
  new RegExp(`^${key}:[^\\r\\n]*(\\r?\\n)?`, "m");

/** Removes a frontmatter key's line. */
function dropKey(md: string, key: string): string {
  return inFront(md, (front) =>
    front.replace(keyLine(key), "").replace(/\r?\n$/, ""),
  );
}

/** Whether the frontmatter has `key`. */
function hasKey(md: string, key: string): boolean {
  let found = false;
  inFront(md, (front) => {
    found = keyLine(key).test(front);
    return front;
  });
  return found;
}

function unquote(s: string): string {
  const t = s.trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    return t.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  return t;
}

/** What a painting saved without a description says on its page. */
export const DEFAULT_DESCRIPTION = "Fresh from the studio.";

// As with slugHistory, use a quoted list so formatting the Markdown keeps
// it on one line. Only a studio-created detail file can be removed here.
export function parseDetailPhotos(value: string): string[] {
  const parsed = value.split(",").map((part) => part.trim());
  if (!parsed.every((v) => /^detail-[a-f0-9-]{36}\.jpg$/.test(v))) {
    throw new Error("Couldn't read the extra photos for this painting.");
  }
  return parsed;
}

export function parsePainting(md: string): ParsedPainting | null {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (m === null) return null;
  const frontmatter = m[1] ?? "";
  const data: Record<string, string> = {};
  for (const line of frontmatter.split(/\r?\n/)) {
    if (line.startsWith("#")) continue;
    const i = line.indexOf(":");
    if (i > 0) data[line.slice(0, i).trim()] = unquote(line.slice(i + 1));
  }
  return {
    title: data["title"] ?? "",
    price: data["price"] ?? "",
    alt: data["alt"] ?? "",
    description: (m[2] ?? "").trim(),
    widthIn: data["widthIn"] ?? "",
    heightIn: data["heightIn"] ?? "",
    depthIn: data["depthIn"] ?? "",
    medium: data["medium"] ?? "",
    draft: (data["draft"] ?? "false").trim() === "true",
    sold: (data["sold"] ?? "false").trim() === "true",
    publishOn: normalizePublishOn(data["publishOn"] ?? ""),
    alertOnPublish: formatAlerts(parseAlerts(data["alertOnPublish"] ?? "")),
    announcementId: data["announcementId"] ?? "",
    uploadId: data["uploadId"] ?? "",
    photoVersion: data["photoVersion"] ?? "",
    slugHistory: formatSlugHistory(parseSlugHistory(data["slugHistory"] ?? "")),
    trash: (data["trash"] ?? "false").trim() === "true",
    trashedAt: (data["trashedAt"] ?? "").trim(),
    image: data["image"] ?? "",
    ...(data["detailPhotos"] !== undefined
      ? { detailPhotos: parseDetailPhotos(data["detailPhotos"]) }
      : {}),
    modelGlb: data["modelGlb"] ?? "",
    modelUsdz: data["modelUsdz"] ?? "",
    order: parseOrder(data["order"]),
  };
}

/** Parses the gallery position. Null when absent or not an integer. */
function parseOrder(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const n = Number(raw.trim());
  return Number.isInteger(n) ? n : null;
}

/** Sets or clears the gallery `order:` key without leaving a blank line. */
export function setOrder(md: string, order: number | null): string {
  if (order === null) return dropKey(md, "order");
  const line = `order: ${order}`;
  if (hasKey(md, "order")) return patchKey(md, "order", String(order));
  return inFront(md, (front) =>
    front.replace(
      /^(title:[^\r\n]*)(\r?\n)/m,
      (_, t: string, nl: string) => `${t}${nl}${line}${nl}`,
    ),
  );
}

/** Normalizes a publish date. Anything but a valid calendar date becomes "". */
export function normalizePublishOn(raw: string): string {
  const t = raw.trim().replace(/^"|"$/g, "").trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (m === null) return "";
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  const back = new Date(Date.UTC(Number(m[1]), month - 1, day));
  if (
    back.getUTCFullYear() !== Number(m[1]) ||
    back.getUTCMonth() !== month - 1 ||
    back.getUTCDate() !== day
  ) {
    return "";
  }
  return t;
}

/** True when the publish date is today or earlier. YYYY-MM-DD strings
 * compare correctly as text. */
export function isPublishDue(publishOn: string, today: string): boolean {
  const due = normalizePublishOn(publishOn);
  return due !== "" && due <= today;
}

export const scheduleHint =
  "Choose a future date to schedule this painting, or clear the date to keep it private.";

/** Only drafts can be scheduled. An older tab mustn't introduce an
 * already-due date or carry one through Unpublish. Existing schedules
 * still run normally even if the studio was closed on the chosen day. */
export function scheduleError(
  before: string | null,
  after: string,
): string | null {
  const next = parsePainting(after);
  if (!next?.publishOn || next.trash) return null;
  const prior = before === null ? null : parsePainting(before);
  if (prior?.draft === next.draft && prior.publishOn === next.publishOn)
    return null;
  if (!next.draft || prior?.draft === false)
    return "Unpublish without a date first. You can schedule the draft afterwards.";
  return isPublishDue(next.publishOn, todayKey()) ? scheduleHint : null;
}

/** Parses previous slugs, newest first, capped at ten. */
export function parseSlugHistory(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const unquoted =
    raw.trim().startsWith('"') && raw.trim().endsWith('"')
      ? raw.trim().slice(1, -1)
      : raw;
  for (const bit of unquoted.split(",")) {
    const s = bit.trim().toLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s) || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= 10) break;
  }
  return out;
}

/** Current titles own their URLs. A former title belongs to a painting only
 * when no other work has used it. Keep the ambiguous names for matching
 * old inquiries, never to choose a painting by collection order. */
export function paintingAddresses<
  T extends { slug: string; slugHistory?: string | undefined },
>(paintings: readonly T[]) {
  const claimed = new Set(paintings.map((p) => p.slug));
  const reused = new Set<string>();
  const rows = paintings.map((p) => {
    const history = parseSlugHistory(p.slugHistory ?? "").filter(
      (name) => name !== p.slug,
    );
    for (const old of history) {
      if (claimed.has(old)) reused.add(old);
      claimed.add(old);
    }
    return { p, history };
  });
  return rows.map(({ p, history }) => ({
    ...p,
    aliases: history.filter((name) => !reused.has(name)),
    reusedSlugs: history.filter((name) => reused.has(name)),
  }));
}

export function formatSlugHistory(slugs: string[]): string {
  return parseSlugHistory(slugs.join(", ")).join(", ");
}

/** Adds an old slug to the history, deduped, newest first, capped at ten. */
export function appendSlugHistory(current: string, oldSlug: string): string {
  return formatSlugHistory([oldSlug, ...parseSlugHistory(current)]);
}

/** Which alerts a scheduled painting sends on its day. Older files may
 * also say "push" (browser alerts, since removed); it's ignored. */
export interface AlertChoice {
  email: boolean;
}

export function parseAlerts(raw: string): AlertChoice {
  const bits = raw.split(",").map((b) => b.trim());
  return { email: bits.includes("email") };
}

export function formatAlerts(choice: AlertChoice): string {
  return choice.email ? "email" : "";
}

/** Publishes a due draft and removes its schedule and remembered alerts
 * (read them first with parsePainting). Runs when the studio loads, and
 * nightly from scripts/publish-due.mjs; whichever publishes it sends the
 * alerts. */
export function publishDue(md: string, today: string = todayKey()): string {
  let next = hasKey(md, "draft") ? patchKey(md, "draft", "false") : md;
  // Dated the day it goes live, so the homepage features it as her newest
  // painting rather than as of the day she drafted it.
  if (hasKey(next, "dateAdded")) next = patchKey(next, "dateAdded", today);
  const email = parseAlerts(parsePainting(md)?.alertOnPublish ?? "").email;
  return markPublication(
    dropKey(dropKey(next, "publishOn"), "alertOnPublish"),
    email,
  );
}

/** Persist the request with the winning publication. A later release of
 * the same work has its own id. Plain edits keep the original id. */
export function markPublication(md: string, email: boolean): string {
  return email
    ? patchKey(md, "announcementId", yamlQuote(crypto.randomUUID()))
    : dropKey(md, "announcementId");
}

/** Trash dates are UTC calendar days. A missing or invalid date never expires. */
export function trashExpired(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const stamp = Date.parse(date + "T00:00:00Z");
  return (
    Number.isFinite(stamp) &&
    new Date(stamp).toISOString().startsWith(date) &&
    Date.now() - stamp >= 31 * 86400000
  );
}

/** Permanent removal requires the same trashed file the dashboard showed.
 * Automatic cleanup must also pass the retention check on the server. */
export function eligibleTrash(
  current: string | null,
  snapshot: string | undefined,
  automatic: boolean,
): ParsedPainting | null {
  if (current === null || current !== snapshot) return null;
  const parsed = parsePainting(current);
  return parsed?.trash && (!automatic || trashExpired(parsed.trashedAt))
    ? parsed
    : null;
}

/** Sets the trash flag. Trashing records today's date, and restoring
 * removes both keys. */
export function setTrash(
  md: string,
  trash: boolean,
  date: string | null,
): string {
  if (!trash) {
    // Restoring a draft must never release it or email the list, even if
    // the scheduled day passed while it was in Trash.
    const restored = dropKey(dropKey(md, "trash"), "trashedAt");
    return parsePainting(md)?.draft
      ? dropKey(dropKey(restored, "publishOn"), "alertOnPublish")
      : restored;
  }
  let next = patchKey(dropKey(md, "announcementId"), "trash", "true");
  // Quoted because Astro's YAML loader parses a bare date as a Date, which
  // fails the string schema at build time.
  if (date !== null) next = patchKey(next, "trashedAt", yamlQuote(date));
  return next;
}

/** Marks a painting sold after an online payment. Other keys are kept. */
export function markSold(md: string, session = ""): string {
  const sold = patchKey(md, "sold", "true");
  return session === ""
    ? sold
    : patchKey(sold, "soldSession", yamlQuote(session));
}

/** The Stripe checkout session that sold the painting, or "". */
export function soldSessionOf(md: string): string {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const line = m?.[1]?.match(/^soldSession:(.*)$/m);
  return line === null || line === undefined ? "" : unquote(line[1] ?? "");
}

/** Rewrites one frontmatter key in place, preserving the other lines. */
function patchKey(md: string, key: string, value: string): string {
  const re = new RegExp(`^${key}:[^\\r\\n]*`, "m");
  // Replacer functions, so a "$'" or "$&" in her text stays literal instead
  // of splicing the file into the line.
  const line = `${key}: ${value}`;
  return inFront(md, (front) =>
    re.test(front)
      ? front.replace(re, () => line)
      : front === ""
        ? line
        : `${line}\n${front}`,
  );
}

/** Applies the merged fields. An empty measurement deliberately removes it. */
export function patchPainting(md: string, edits: PaintingEdits): string {
  let next = md;
  if (edits.detailPhotos !== undefined)
    next = edits.detailPhotos.length
      ? patchKey(next, "detailPhotos", yamlQuote(edits.detailPhotos.join(", ")))
      : dropKey(next, "detailPhotos");
  next = patchKey(next, "title", yamlQuote(edits.title));
  next = patchKey(next, "price", edits.price);
  next = patchKey(next, "alt", yamlQuote(edits.alt));
  next = patchKey(next, "sold", edits.sold ? "true" : "false");
  next = patchKey(next, "draft", edits.draft ? "true" : "false");
  if (edits.draft) next = dropKey(next, "announcementId");
  // Publishing consumes both the schedule and the preference.
  if (!edits.draft) {
    next = dropKey(dropKey(next, "publishOn"), "alertOnPublish");
  }
  if (edits.draft && edits.publishOn !== undefined) {
    const due = normalizePublishOn(edits.publishOn);
    next =
      due === ""
        ? dropKey(next, "publishOn")
        : patchKey(next, "publishOn", yamlQuote(due));
  }
  if (edits.draft && edits.alertOnPublish !== undefined) {
    const alerts = formatAlerts(parseAlerts(edits.alertOnPublish));
    next =
      alerts === ""
        ? dropKey(next, "alertOnPublish")
        : patchKey(next, "alertOnPublish", yamlQuote(alerts));
  }
  // Same set-or-clear handling as publishOn.
  if (edits.photoVersion !== undefined)
    next = patchKey(next, "photoVersion", yamlQuote(edits.photoVersion));
  if (edits.slugHistory !== undefined) {
    const history = formatSlugHistory(parseSlugHistory(edits.slugHistory));
    if (history === "") {
      next = dropKey(next, "slugHistory");
    } else {
      next = patchKey(next, "slugHistory", yamlQuote(history));
    }
  }
  // Medium is optional. An empty field removes the key rather than storing
  // a blank string.
  if (edits.medium.trim() === "") {
    next = dropKey(next, "medium");
  } else {
    next = patchKey(next, "medium", yamlQuote(edits.medium.trim()));
  }
  if (edits.dateAdded !== undefined && hasKey(next, "dateAdded"))
    next = patchKey(next, "dateAdded", edits.dateAdded);
  // AR model refs, present only after a rebuild. "" drops stale refs when a
  // replaced photo's rebuild fails so the file won't point to the old photo.
  if (edits.modelGlb === "") {
    next = dropKey(next, "modelGlb");
  } else if (edits.modelGlb !== undefined) {
    next = patchKey(next, "modelGlb", yamlQuote(edits.modelGlb));
  }
  if (edits.modelUsdz === "") {
    next = dropKey(next, "modelUsdz");
  } else if (edits.modelUsdz !== undefined) {
    next = patchKey(next, "modelUsdz", yamlQuote(edits.modelUsdz));
  }
  for (const [key, raw] of [
    ["widthIn", edits.widthIn],
    ["heightIn", edits.heightIn],
    ["depthIn", edits.depthIn],
  ] as const) {
    const n = measurement(raw);
    if (raw.trim() === "") next = dropKey(next, key);
    else if (n !== null) next = patchKey(next, key, String(n));
  }
  // Keep a blank line after the closing fence so saved files pass
  // `format:check`.
  const fenceAt = next.search(/\r?\n---\r?\n?[\s\S]*$/);
  if (fenceAt >= 0) {
    const body =
      edits.description.trim() === ""
        ? DEFAULT_DESCRIPTION
        : edits.description.trim();
    next = `${next.slice(0, fenceAt)}\n---\n\n${body}\n`;
  }
  return next;
}

/** Round before checking positivity so tiny values never save as zero. */
export function measurement(raw: string): number | null {
  const n = Math.round(Number(raw) * 10) / 10;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Untouched fields already carry the latest saved values. Never fall back
 * to the old dimensions when she has cleared an input. */
export function modelUpdate(
  before: ParsedPainting,
  edits: Pick<PaintingEdits, "widthIn" | "heightIn" | "depthIn">,
): "keep" | "clear" | "rebuild" {
  const changed = (["widthIn", "heightIn", "depthIn"] as const).some(
    (key) => measurement(before[key]) !== measurement(edits[key]),
  );
  if (
    measurement(edits.widthIn) === null ||
    measurement(edits.heightIn) === null
  )
    return changed ? "clear" : "keep";
  return changed || !before.modelGlb || !before.modelUsdz ? "rebuild" : "keep";
}

/** Builds the .md for a new painting, draft or published. */
export function buildMarkdown(input: {
  uploadId?: string;
  title: string;
  price: number;
  sold?: boolean;
  alt: string;
  description: string;
  imageFile: string;
  detailPhotos?: string[];
  widthIn: number | null;
  heightIn: number | null;
  depthIn: number | null;
  medium: string;
  draft: boolean;
  /** Scheduled publish date, "" when none. */
  publishOn: string;
  /** Preference for either a manual or a scheduled publication. */
  alertOnPublish?: string;
  modelGlb: string;
  modelUsdz: string;
}): string {
  // Her calendar day: in the evening UTC is already tomorrow.
  const today = todayKey();
  const lines = [
    "---",
    `title: ${yamlQuote(input.title)}`,
    `dateAdded: ${today}`,
    `image: ${yamlQuote(input.imageFile)}`,
    ...(input.detailPhotos?.length
      ? [`detailPhotos: ${yamlQuote(input.detailPhotos.join(", "))}`]
      : []),
    `alt: ${yamlQuote(input.alt)}`,
    `sold: ${input.sold === true ? "true" : "false"}`,
    `draft: ${input.draft ? "true" : "false"}`,
    `price: ${input.price.toFixed(2)}`,
  ];
  if (input.uploadId) lines.push(`uploadId: ${yamlQuote(input.uploadId)}`);
  const due = normalizePublishOn(input.publishOn ?? "");
  if (input.draft && due !== "") lines.push(`publishOn: ${yamlQuote(due)}`);
  const alerts = formatAlerts(parseAlerts(input.alertOnPublish ?? ""));
  if (input.draft && alerts !== "")
    lines.push(`alertOnPublish: ${yamlQuote(alerts)}`);
  if (input.widthIn !== null) lines.push(`widthIn: ${input.widthIn}`);
  if (input.heightIn !== null) lines.push(`heightIn: ${input.heightIn}`);
  if (input.depthIn !== null) lines.push(`depthIn: ${input.depthIn}`);
  if (input.medium.trim() !== "")
    lines.push(`medium: ${yamlQuote(input.medium.trim())}`);
  if (input.modelGlb !== "")
    lines.push(`modelGlb: ${yamlQuote(input.modelGlb)}`);
  if (input.modelUsdz !== "")
    lines.push(`modelUsdz: ${yamlQuote(input.modelUsdz)}`);
  lines.push(
    "---",
    "",
    input.description === "" ? DEFAULT_DESCRIPTION : input.description,
    "",
  );
  return lines.join("\n");
}
