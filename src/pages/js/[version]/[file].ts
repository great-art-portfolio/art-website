import { readFileSync } from "node:fs";
import type { APIRoute } from "astro";
import { VENDOR_HASHES } from "../../../lib/vendor-hashes";

// A query string on a shared filename can still serve the previous
// deployment's bytes. Give each build of a bundle its own static path.
// Keep public/js/ in place for pages already open during the change.
export function getStaticPaths() {
  return Object.entries(VENDOR_HASHES).map(([file, version]) => ({
    params: { version, file },
    props: { file },
  }));
}

export const GET: APIRoute<{ file: keyof typeof VENDOR_HASHES }> = ({
  props,
}) =>
  new Response(readFileSync(`public/js/${props.file}`, "utf8"), {
    headers: { "Content-Type": "text/javascript; charset=utf-8" },
  });
