import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import type { ParsedPainting } from "../src/lib/painting-edit";

const IN_TO_M = 0.0254;
type Size = Pick<ParsedPainting, "widthIn" | "heightIn" | "depthIn">;
type Point = [number, number, number];
type Accessor = { count: number; min?: Point; max?: Point };

/** Check both files saved by the studio and models in the collection. */
export function assertGlb(glb: Buffer, size: Size) {
  assert.ok(glb.length > 10_000, "model is not a stub");
  // The viewer needs only a 1024px texture. Catch oversized downloads.
  assert.ok(glb.length < 512 * 1024, `model is bloated: ${glb.length} bytes`);
  assert.equal(glb.toString("ascii", 0, 4), "glTF", "GLB magic");
  // Until she enters both sides the buyer page hides the estimated model.
  if (!(Number(size.widthIn) > 0 && Number(size.heightIn) > 0)) return;

  const jsonLen = glb.readUInt32LE(12);
  const json: { accessors: Accessor[] } = JSON.parse(
    glb.toString("utf8", 20, 20 + jsonLen),
  );
  const box = json.accessors.find(
    (a) => a.count === 24 && Array.isArray(a.min),
  );
  assert.ok(box?.min && box.max, "frame-box position accessor (24 verts)");
  // The studio uses a 1½-inch frame when she supplies only width and height.
  const inches = [
    Number(size.widthIn),
    Number(size.heightIn),
    size.depthIn === "" ? 1.5 : Number(size.depthIn),
  ] as const;
  const axes = ["width", "height", "depth"];
  for (const i of [0, 1, 2] as const) {
    const got: number = box.max[i] - box.min[i];
    const want = inches[i] * IN_TO_M;
    assert.ok(
      Math.abs(got - want) < 0.002,
      `${axes[i]}: got ${got.toFixed(4)}m, want ${want.toFixed(4)}m`,
    );
  }
}

export function assertUsdz(usdz: Buffer) {
  assert.ok(usdz.length > 10_000, "USDZ is not a stub");
  const zip = unzipSync(usdz);
  const scene = Object.keys(zip).find((n) => n.endsWith("model.usda"));
  const bytes = scene && zip[scene];
  assert.ok(bytes, "usdz holds a scene description");
  const usda = strFromU8(bytes);
  assert.match(usda, /upAxis = "Y"/);
  assert.match(usda, /metersPerUnit = 1\b/);
  // Quick Look rotates even a "vertical" plane anchor (model-viewer#3989).
  assert.doesNotMatch(
    usda,
    /preliminary:(?:anchoring|planeAnchoring):/,
    "leave placement to Quick Look",
  );
  const texture = usda.match(/asset inputs:file = @(?:\.\/)?([^@]+)@/)?.[1];
  const photo = texture && zip[texture];
  assert.ok(photo && photo.length > 10_000, "embedded photo");
}
