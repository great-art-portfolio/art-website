/** Build-time only. The studio overwrites models in place on a resize or
 * photo change. Version each URL by its contents so a browser cannot reuse
 * the previous painting size from its cache. */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

export function modelUrl(ref: string | undefined): string {
  if (!ref || !/^\/models\/[a-z\d][\w .-]*\.(glb|usdz)$/i.test(ref)) return "";
  const path = `public${ref}`;
  if (!existsSync(path)) return "";
  const version = createHash("sha256")
    .update(readFileSync(path))
    .digest("hex")
    .slice(0, 12);
  return `${ref}?v=${version}`;
}
