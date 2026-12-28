import { it } from "node:test";
import assert from "node:assert/strict";
import { assertGlb, assertUsdz } from "../model-checks.ts";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePainting } from "../../src/lib/painting-edit.ts";
import { modelUrl } from "../../src/lib/model-files.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dir = join(root, "src", "content", "paintings");
const files = readdirSync(dir);
const models = readdirSync(join(root, "public", "models"));

// An uppercase filename can work on a Mac but 404 on a case-sensitive host.
it("artwork filenames are lowercase", () => {
  const invalid = [...files, ...models].filter(
    (name) =>
      /\.(md|jpe?g|glb|usdz)$/i.test(name) && name !== name.toLowerCase(),
  );
  assert.deepEqual(invalid, []);
});

it("leaves the viewer off for dangling, empty or absent model references", () => {
  for (const ref of ["/models/no-such-painting.glb", "/models/", "", undefined])
    assert.equal(modelUrl(ref), "");
});

it("every painting has its photos and models at the measured size when supplied", () => {
  const paintings = files.filter((name) => name.endsWith(".md"));
  assert.ok(paintings.length > 0, "expected committed paintings");
  const modelPaths = new Set(models.map((name) => `/models/${name}`));
  for (const file of paintings) {
    assert.doesNotThrow(() => {
      const fm = parsePainting(readFileSync(join(dir, file), "utf8"));
      assert.ok(fm, "Missing frontmatter");
      for (const name of [fm.image, ...(fm.detailPhotos ?? [])])
        assert.ok(files.includes(name), `Missing photo ${name}`);
      // A failed rebuild deliberately removes both references until retry.
      if (!fm.modelGlb && !fm.modelUsdz) return;
      assert.ok(
        fm.modelGlb.endsWith(".glb") && modelPaths.has(fm.modelGlb),
        `Missing GLB ${fm.modelGlb}`,
      );
      assert.equal(modelUrl(fm.modelGlb).split("?")[0], fm.modelGlb);
      if (fm.modelUsdz)
        assert.ok(
          fm.modelUsdz.endsWith(".usdz") && modelPaths.has(fm.modelUsdz),
          `Missing USDZ ${fm.modelUsdz}`,
        );
      const glb = readFileSync(join(root, "public", fm.modelGlb));
      assertGlb(glb, fm);
    }, file);
  }
});

it("every Quick Look model contains its photo and can snap upright to a wall", () => {
  const files = models.filter((f) => f.endsWith(".usdz"));
  assert.ok(files.length > 0, "expected committed models");
  for (const file of files) {
    assert.doesNotThrow(() => {
      const usdz = readFileSync(join(root, "public", "models", file));
      assertUsdz(usdz);
    }, file);
  }
});
