import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  compareGalleryOrder,
  groupByAvailability,
  isPublished,
  isTitleTaken,
  metaDescription,
  slugifyTitle,
} from "../../src/lib/site.ts";

describe("metaDescription", () => {
  it("uses plain text with an alt-text fallback", () => {
    assert.equal(
      metaDescription("Deep *teal* and\ngreen.", "alt"),
      "Deep teal and green.",
    );
    assert.equal(metaDescription("  ", "A teal painting"), "A teal painting");
  });
  it("cuts long text at a sentence end", () => {
    const a =
      "Layers of deep teal and green crossed by fine pale lines, like rain.";
    const long = `${a} ${"More words follow here. ".repeat(8)}`;
    const out = metaDescription(long, "");
    assert.ok(out.length <= 160);
    assert.ok(out.endsWith("."));
    assert.ok(out.startsWith(a));
  });
  it("cuts at a word with an ellipsis when no sentence ends early", () => {
    const out = metaDescription("word ".repeat(60), "");
    assert.ok(out.length <= 161);
    assert.ok(out.endsWith("word…"));
  });
});

it("buyers see published work, including sold paintings, but never drafts or trash", () => {
  assert.equal(isPublished({}), true);
  assert.equal(isPublished({ draft: false, sold: true }), true);
  assert.equal(isPublished({ draft: true }), false);
  assert.equal(isPublished({ draft: false, trash: true }), false);
});

it("gallery order breaks ties by title and puts unordered work last", () => {
  const rows = [
    { title: "B", order: null },
    { title: "E", order: 1 },
    { title: "D", order: 0 },
    { title: "A" },
    { title: "C", order: 0 },
  ];
  assert.deepEqual(
    rows.sort(compareGalleryOrder).map((r) => r.title),
    ["C", "D", "E", "A", "B"],
  );
});

it("splitting out sold work preserves the order within each group", () => {
  const a = { title: "A", sold: true };
  const b = { title: "B", sold: false };
  const c = { title: "C", sold: true };
  const d = { title: "D", sold: false };
  assert.deepEqual(groupByAvailability([a, b, c, d]), {
    available: [b, d],
    sold: [a, c],
  });
});

describe("isTitleTaken", () => {
  const taken = ["Prairie Moon", "Night Reeds"];

  it("compares buyer links across punctuation and case", () => {
    assert.equal(isTitleTaken(taken, "prairie moon!", null), true);
    assert.equal(isTitleTaken(taken, "Night—Reeds", null), true);
    assert.equal(isTitleTaken(taken, "First Thaw", null), false);
  });

  it("exempts the painting being renamed", () => {
    assert.equal(isTitleTaken(taken, "Prairie Moon", "prairie-moon"), false);
    assert.equal(isTitleTaken(taken, "Night Reeds", "prairie-moon"), true);
  });
});

describe("slugifyTitle", () => {
  it("normalizes accents and reserves studio routes", () => {
    assert.equal(slugifyTitle("Café du Lac"), "cafe-du-lac");
    assert.equal(slugifyTitle("Create"), "create-painting");
    assert.equal(slugifyTitle("Edit"), "edit-painting");
  });

  it("gives letterless titles a stable, non-empty link", () => {
    const a = slugifyTitle("🌸");
    assert.match(a, /^painting-[0-9a-z]+$/);
    assert.equal(slugifyTitle("🌸"), a);
    assert.notEqual(slugifyTitle("夜"), a);
    assert.equal(isTitleTaken(["!!!"], "???", null), false);
    assert.equal(isTitleTaken(["🌸"], "🌸", null), true);
  });
});
