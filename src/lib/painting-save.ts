import type { PendingUpload } from "./autosave";
import { parsePainting, type ParsedPainting } from "./painting-edit";

export interface FieldSet {
  title: string;
  price: number;
  alt: string;
  description: string;
  medium: string;
  widthIn: number | null;
  heightIn: number | null;
  depthIn: number | null;
  sold: boolean;
  /** Scheduled go-live ("YYYY-MM-DD", "" when none). */
  publishOn: string;
}

export type MergedFields = Pick<ParsedPainting, keyof FieldSet>;

/** The form supplies only the changes. Missing means keep the latest saved
 * value. A null measurement means the artist explicitly removed it. */
export function mergePainting(
  fresh: ParsedPainting,
  changed: Partial<FieldSet>,
): MergedFields {
  const dim = (mine: number | null | undefined, saved: string) =>
    mine === undefined ? saved : String(mine ?? "");
  return {
    title: changed.title ?? fresh.title,
    price: changed.price?.toFixed(2) ?? fresh.price,
    description: changed.description ?? fresh.description,
    alt: changed.alt ?? fresh.alt,
    medium: changed.medium ?? fresh.medium,
    sold: changed.sold ?? fresh.sold,
    widthIn: dim(changed.widthIn, fresh.widthIn),
    heightIn: dim(changed.heightIn, fresh.heightIn),
    depthIn: dim(changed.depthIn, fresh.depthIn),
    publishOn: changed.publishOn ?? fresh.publishOn,
  };
}

/** A retry is allowed to create only if the original path is still free.
 * Recovered writes go through the edit path, which cannot announce again. */
type UploadOutcome =
  | { kind: "missing" }
  | { kind: "occupied" }
  | { kind: "changed" }
  | { kind: "different-visibility"; draft: boolean }
  | { kind: "recover"; content: string; parsed: ParsedPainting };

export function inspectUpload(
  upload: PendingUpload,
  content: string | null,
  draft: boolean,
): UploadOutcome {
  if (content === null) return { kind: "missing" };
  const parsed = parsePainting(content);
  if (parsed?.uploadId !== upload.id) return { kind: "occupied" };
  if (
    parsed.trash ||
    (upload.content && content !== upload.content && content !== upload.before)
  )
    return { kind: "changed" };
  if (parsed.draft !== draft)
    return { kind: "different-visibility", draft: parsed.draft };
  return { kind: "recover", content, parsed };
}

/** Ordinary edits and visibility changes share the same latest-file guard.
 * Only a replacement depends on the identity of the photo we opened. */
export function checkEdit(
  latest: ParsedPainting,
  draft: boolean,
  replacing: ParsedPainting | null,
) {
  if (latest.trash) return "trash";
  if (
    replacing &&
    (latest.image !== replacing.image ||
      latest.uploadId !== replacing.uploadId ||
      latest.photoVersion !== replacing.photoVersion)
  )
    return "photo";
  if (latest.draft !== draft) return "visibility";
  return "ready";
}

/** Visibility changes always end the previous schedule. Only a transition
 * from a draft to a live painting can request an announcement. */
export type VisibilityChange =
  | { kind: "publish"; announce: boolean; draft: false; dateAdded: string }
  | { kind: "unpublish"; announce: false; draft: true };

export function visibilityChange(
  current: Pick<ParsedPainting, "draft">,
  email: boolean,
  today: string,
): VisibilityChange {
  if (current.draft)
    return { kind: "publish", announce: email, draft: false, dateAdded: today };
  return { kind: "unpublish", announce: false, draft: true };
}
