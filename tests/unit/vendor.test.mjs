import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { VENDOR_HASHES } from "../../src/lib/vendor-hashes.ts";

// The gallery and AR rebuild specs exercise the actual bundles. Here guard
// their cache-busting URLs, which stay valid only while the hashes match.
test("vendored 3D bundles use their current hashes", () => {
  for (const file of ["model-viewer.js", "ar-tooling.js"]) {
    const bundle = readFileSync(
      new URL(`../../public/js/${file}`, import.meta.url),
    );
    const hash = createHash("sha256").update(bundle).digest("hex").slice(0, 12);
    assert.equal(VENDOR_HASHES[file], hash, `Rebuild ${file} with pnpm vendor`);
  }
});
