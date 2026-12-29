import { createHash } from "node:crypto";

/** Printed labels have to survive title changes and reuse. Older listings
 * predate upload IDs and keep their original filename through renames. */
export function paintingLabelPath(file: string, uploadId?: string): string {
  const id = uploadId ? `upload:${uploadId}` : `file:${file}`;
  return "/q/" + createHash("sha256").update(id).digest("hex").slice(0, 16);
}

/** Keep existing hearts on legacy works. A replacement at the same path
 * has its own upload ID, just as it has its own printed label. */
export function favouriteKey(file: string, uploadId?: string): string {
  return uploadId
    ? paintingLabelPath(file, uploadId)
    : file.slice(file.lastIndexOf("/") + 1);
}
