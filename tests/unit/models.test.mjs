import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync, strFromU8 } from "fflate";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dir = join(root, "public", "models");

describe("Quick Look paintings", () => {
  const files = readdirSync(dir).filter((f) => f.endsWith(".usdz"));
  assert.ok(files.length > 0, "expected committed models");
  for (const file of files) {
    it(`${file} keeps the upright artwork free to snap to a wall`, () => {
      const usdz = readFileSync(join(dir, file));
      assert.ok(usdz.length > 10_000, "USDZ is not a stub");
      const zip = unzipSync(usdz);
      const names = Object.keys(zip);
      const scene = names.find((n) => n.endsWith("model.usda"));
      assert.ok(scene, "usdz holds a scene description");
      const usda = strFromU8(zip[scene]);
      assert.match(usda, /upAxis = "Y"/);
      assert.match(usda, /metersPerUnit = 1\b/);
      // Quick Look rotates even a "vertical" plane anchor (model-viewer#3989).
      assert.doesNotMatch(
        usda,
        /preliminary:(?:anchoring|planeAnchoring):/,
        "leave placement to Quick Look",
      );
      const texture = usda.match(/asset inputs:file = @(?:\.\/)?([^@]+)@/);
      assert.ok(texture && zip[texture[1]]?.length > 10_000, "embedded photo");
    });
  }
});
