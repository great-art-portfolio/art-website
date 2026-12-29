/** The same permanent address in the build, studio and Pages Functions.
 * Older listings keep their original filename through renames. Keep the
 * exact format of the labels already printed for the gallery. */
export async function paintingLabelPath(
  file: string,
  uploadId?: string,
): Promise<string> {
  const id = uploadId ? `upload:${uploadId}` : `file:${file}`;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(id),
  );
  return (
    "/q/" +
    Array.from(new Uint8Array(digest, 0, 8), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("")
  );
}

/** Keep existing hearts on legacy works. A replacement at the same path
 * has its own upload ID, just as it has its own printed label. */
export async function favouriteKey(
  file: string,
  uploadId?: string,
): Promise<string> {
  return uploadId
    ? paintingLabelPath(file, uploadId)
    : file.slice(file.lastIndexOf("/") + 1);
}
