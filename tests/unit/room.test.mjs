import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { roomLayout, SOFA_WIDTH_IN } from "../../src/lib/room.ts";
import { ROOM } from "../../src/lib/room-data.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Back from percentages to render pixels. */
function artPx(l) {
  return {
    left: (l.art.left / 100) * ROOM.width,
    top: (l.art.top / 100) * ROOM.height,
    width: (l.art.width / 100) * ROOM.width,
    height: (l.art.height / 100) * ROOM.height,
  };
}

describe("roomLayout", () => {
  it("centres each painting at true size 9 in above the sofa", () => {
    const inchPx = 0.0254 * ROOM.pxPerMeter;
    for (const [w, h] of [
      [12, 12],
      [36, 16],
      [30, 40],
    ]) {
      const l = roomLayout(w, h);
      const a = artPx(l);
      // The light box spans the whole render, offset by the painting.
      assert.ok(Math.abs((l.light.width * l.art.width) / 100 - 100) < 0.01);
      assert.ok(
        Math.abs((-l.light.left * l.art.width) / 100 - l.art.left) < 0.01,
      );
      assert.ok(Math.abs(a.width - w * inchPx) < 0.1);
      assert.ok(Math.abs(a.height - h * inchPx) < 0.1);
      assert.ok(Math.abs(a.left + a.width / 2 - ROOM.wallOriginX) < 0.1);
      const bottomM = (ROOM.wallOriginY - (a.top + a.height)) / ROOM.pxPerMeter;
      assert.ok(Math.abs(bottomM - (ROOM.sofaTopM + 9 * 0.0254)) < 0.001);
    }
  });

  it("keeps crops inside the room at different canvas sizes and photo shapes", () => {
    const small = roomLayout(12, 12);
    const big = roomLayout(60, 40);
    assert.ok(big.stage.width < small.stage.width);
    const crops = [0.75, 1, 1.25, 2.2].map((aspect) => {
      const crop = roomLayout(24, 24, aspect);
      assert.equal(crop.aspect, aspect);
      return crop;
    });
    for (const { stage, aspect } of [small, big, ...crops]) {
      const left = (-stage.left / stage.width) * 100;
      const top = (-stage.top / stage.height) * 100;
      assert.ok(left >= -0.01 && top >= -0.01);
      assert.ok(left + 10000 / stage.width <= 100.01);
      assert.ok(top + 10000 / stage.height <= 100.01);
      // The render in crop percent keeps the render's own shape.
      const renderAspect = (stage.width * aspect) / stage.height;
      assert.ok(Math.abs(renderAspect - ROOM.width / ROOM.height) < 0.01);
    }
  });

  it("keeps all comparisons inside the original frame at the same scale", () => {
    const sizes = [
      { widthIn: 36, heightIn: 16 },
      { widthIn: 24, heightIn: 24 },
      { widthIn: 42, heightIn: 24 },
      { widthIn: 30, heightIn: 48 },
    ];
    for (const aspect of [2.25, 1, 0.6]) {
      const { stage } = roomLayout(36, 16, aspect, sizes);
      for (const { widthIn, heightIn } of sizes) {
        const { art } = roomLayout(widthIn, heightIn);
        const left = stage.left + (stage.width * art.left) / 100;
        const top = stage.top + (stage.height * art.top) / 100;
        assert.ok(left > 0 && top > 0);
        assert.ok(left + (stage.width * art.width) / 100 < 100);
        assert.ok(top + (stage.height * art.height) / 100 < 100);
      }
    }
  });

  it("skips paintings without a size", () => {
    assert.equal(roomLayout(0, 24), null);
    assert.equal(roomLayout(Number.NaN, 24), null);
  });

  it("has its assets and a sensible sofa", () => {
    for (const f of ["1000", "1600", "2000", "light"])
      assert.ok(
        existsSync(join(root, "public", "rooms", `living-room-${f}.webp`)),
      );
    assert.ok(SOFA_WIDTH_IN > 60 && SOFA_WIDTH_IN < 90);
  });
});
