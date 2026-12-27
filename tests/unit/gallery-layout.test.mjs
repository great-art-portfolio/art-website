import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  desktopSlots,
  galleryTiles,
  pickFeatured,
} from "../../src/lib/gallery-layout.ts";

const square = (inches) => ({ aspect: 1, widthIn: inches, heightIn: inches });

describe("galleryTiles", () => {
  it("sizes tiles relative to the collection, even for a pair", () => {
    assert.deepEqual(galleryTiles([square(12), square(30)]), ["normal", "big"]);
    // Once 24 in squares are the norm, they are normal and only a much
    // larger canvas stands out.
    assert.deepEqual(
      galleryTiles([square(24), square(24), square(24), square(48)]),
      ["normal", "normal", "normal", "big"],
    );
  });

  it("spans wide photos across two columns, wider still when big", () => {
    const wide = (w, h) => ({ aspect: w / h, widthIn: w, heightIn: h });
    assert.deepEqual(
      galleryTiles([square(12), square(12), wide(24, 12), wide(48, 24)]),
      ["normal", "normal", "wide", "big-wide"],
    );
  });

  it("leaves unmeasured paintings normal and out of the typical size", () => {
    const unmeasured = { aspect: 1, widthIn: null, heightIn: null };
    assert.deepEqual(galleryTiles([unmeasured, square(12), square(30)]), [
      "normal",
      "normal",
      "big",
    ]);
    assert.deepEqual(galleryTiles([unmeasured, unmeasured]), [
      "normal",
      "normal",
    ]);
  });
  it("keeps a tall narrow canvas normal, since its height is capped", () => {
    const tall = { aspect: 12 / 36, widthIn: 12, heightIn: 36 };
    assert.deepEqual(galleryTiles([square(12), square(12), tall]), [
      "normal",
      "normal",
      "normal",
    ]);
  });
});

describe("desktopSlots", () => {
  const spans = (items) => desktopSlots(items).map((s) => s.span);
  const rows = (items) => {
    // Sum spans into rows of 12 to prove nothing leaves a hole.
    const out = [];
    let sum = 0;
    for (const s of desktopSlots(items)) {
      sum += s.span;
      if (sum >= 12) {
        out.push(sum);
        sum = 0;
      }
    }
    if (sum > 0) out.push(sum);
    return out;
  };
  const wide = (w, h) => ({ aspect: w / h, widthIn: w, heightIn: h });

  it("repeats the stagger for paintings of one size", () => {
    const ten = Array.from({ length: 10 }, () => square(12));
    assert.deepEqual(spans(ten), [7, 5, 4, 4, 4, 5, 7, 4, 4, 4]);
    const lifts = desktopSlots(ten).map((slot) => slot.lift);
    assert.ok(lifts.some((lift) => lift > 0));
    assert.equal(lifts.at(-1), 0);
  });

  it("centres a lone final painting and balances a pair", () => {
    const n = (count) => Array.from({ length: count }, () => square(12));
    assert.deepEqual(spans(n(3)), [7, 5, 6]);
    assert.equal(desktopSlots(n(3))[2]?.start, 4);
    assert.deepEqual(spans(n(4)), [7, 5, 6, 6]);
    assert.deepEqual(spans(n(9)).slice(-2), [6, 6]);
  });

  it("puts the next small painting beside a big one", () => {
    const items = [square(12), square(12), square(30), square(12), square(12)];
    assert.deepEqual(spans(items), [7, 5, 8, 4, 6]);
  });

  it("never leaves a hole when big and wide paintings bunch up", () => {
    const items = [
      square(12),
      wide(36, 12),
      wide(36, 12),
      wide(36, 12),
      square(6),
      square(40),
      wide(48, 24),
      square(12),
      square(12),
      square(12),
    ];
    for (const sum of rows(items).slice(0, -1)) assert.equal(sum, 12);
  });

  it("gives the larger of a pair the larger slot", () => {
    assert.deepEqual(spans([square(8), square(12), square(12)]), [5, 7, 6]);
    assert.deepEqual(spans([square(12), square(12)]), [7, 5]);
  });

  it("gives a big wide canvas the whole row", () => {
    assert.deepEqual(spans([square(12), square(12), wide(48, 24)]), [7, 5, 12]);
  });
});

describe("pickFeatured", () => {
  const on = (iso) => ({ dateAdded: new Date(iso) });

  it("features the first newest painting, or none for an empty gallery", () => {
    const latest = on("2026-09-05");
    assert.equal(
      pickFeatured([on("2020-01-01"), latest, latest, on("2024-03-01")]),
      1,
    );
    assert.equal(pickFeatured([]), -1);
  });
});
