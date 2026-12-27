import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePainting } from "../../src/lib/painting-edit.ts";
import { modelGlbOrEmpty } from "../../src/lib/model-files.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const IN_TO_M = 0.0254;

/** Overall min/max of the 24-vertex frame box inside a .glb. */
function boxExtents(glb) {
  assert.equal(glb.subarray(0, 4).toString(), "glTF", "GLB magic");
  const jsonLen = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString("utf8"));
  const box = json.accessors.find(
    (a) => a.count === 24 && Array.isArray(a.min),
  );
  assert.ok(box, "frame-box position accessor (24 verts)");
  return { min: box.min, max: box.max };
}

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
    assert.equal(modelGlbOrEmpty(ref), "");
});

describe("committed paintings", () => {
  const paintings = files.filter((name) => name.endsWith(".md"));
  assert.ok(paintings.length > 0, "expected committed paintings");
  const modelPaths = new Set(models.map((name) => `/models/${name}`));
  for (const file of paintings) {
    it(`${file} has matching files and a true-size GLB when measured`, () => {
      const fm = parsePainting(readFileSync(join(dir, file), "utf8"));
      assert.ok(fm, "Missing frontmatter");
      for (const name of [fm.image, ...(fm.detailPhotos ?? [])])
        assert.ok(files.includes(name), `Missing photo ${name}`);
      assert.ok(
        fm.modelGlb.endsWith(".glb") && modelPaths.has(fm.modelGlb),
        `Missing GLB ${fm.modelGlb}`,
      );
      assert.equal(modelGlbOrEmpty(fm.modelGlb), fm.modelGlb);
      if (fm.modelUsdz)
        assert.ok(
          fm.modelUsdz.endsWith(".usdz") && modelPaths.has(fm.modelUsdz),
          `Missing USDZ ${fm.modelUsdz}`,
        );
      const glb = readFileSync(join(root, "public", fm.modelGlb));
      assert.ok(glb.length > 10_000, "model is not a stub");
      // 1024px JPEG textures keep each model to a few hundred KB. Catch size
      // regressions before buyers have to download them.
      assert.ok(
        glb.length < 512 * 1024,
        `model is bloated: ${glb.length} bytes`,
      );
      // Unmeasured, the model is a 24-inch-wide guess and the buyer page
      // hides it (PaintingPage.astro): there's no tape size to match yet.
      if (!(Number(fm.widthIn) > 0 && Number(fm.heightIn) > 0)) return;
      const { min, max } = boxExtents(glb);
      const want = [
        Number(fm.widthIn) * IN_TO_M,
        Number(fm.heightIn) * IN_TO_M,
        Number(fm.depthIn) * IN_TO_M,
      ];
      const got = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
      for (let i = 0; i < 3; i += 1) {
        const err = Math.abs(got[i] - want[i]);
        assert.ok(
          err < 0.002,
          `axis ${i}: got ${got[i].toFixed(4)}m, want ${want[i].toFixed(4)}m`,
        );
      }
    });
  }
});
