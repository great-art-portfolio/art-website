import { createHash } from "node:crypto";

/** Printed labels have to survive title changes and reuse. Older listings
 * predate upload IDs and keep their original filename through renames. */
export function paintingLabelPath(file: string, uploadId?: string): string {
  const id = uploadId ? `upload:${uploadId}` : `file:${file}`;
  return "/q/" + createHash("sha256").update(id).digest("hex").slice(0, 16);
}
