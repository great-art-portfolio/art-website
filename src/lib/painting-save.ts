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
  | { kind: "missing"; detailCount: number }
  | { kind: "occupied" }
  | { kind: "changed" }
  | { kind: "different-visibility"; draft: boolean }
  | {
      kind: "recover";
      content: string;
      parsed: ParsedPainting;
      missingPhoto: boolean;
      missingDetails: boolean;
    };

export function inspectUpload(
  upload: PendingUpload,
  content: string | null,
  draft: boolean,
): UploadOutcome {
  if (content === null) {
    // The backup keeps the intended names, but a reload loses the files.
    const attempted = upload.content ? parsePainting(upload.content) : null;
    return {
      kind: "missing",
      detailCount: attempted?.detailPhotos?.length ?? 0,
    };
  }
  const parsed = parsePainting(content);
  if (parsed?.uploadId !== upload.id) return { kind: "occupied" };
  if (
    parsed.trash ||
    (upload.content && content !== upload.content && content !== upload.before)
  )
    return { kind: "changed" };
  if (parsed.draft !== draft)
    return { kind: "different-visibility", draft: parsed.draft };
  // The last request may have reached the server or failed before writing.
  // Only the new photoVersion proves that the replacement went through.
  const attempted =
    content === upload.before && upload.content
      ? parsePainting(upload.content)
      : null;
  return {
    kind: "recover",
    content,
    parsed,
    missingPhoto: !!attempted && attempted.photoVersion !== parsed.photoVersion,
    missingDetails:
      !!attempted &&
      (attempted.detailPhotos ?? []).join() !==
        (parsed.detailPhotos ?? []).join(),
  };
}

/** A purged painting's filename can be used again. A new upload always
 * has an ID, even when the original predates upload IDs. */
export function requireSamePainting(
  latest: ParsedPainting | null,
  uploadId: string,
) {
  if (!latest || latest.uploadId !== uploadId)
    throw new Error(
      "This painting has been replaced or is no longer available. Reopen it from the collection before making changes.",
    );
  return latest;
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
