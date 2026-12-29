import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parseBakedCollection,
  parseBannerPreview,
  parsePracticeOverlay,
} from "../../src/lib/schemas.ts";

const row = {
  slug: "night-reeds",
  title: "Night Reeds",
  price: 250,
  sold: false,
  alt: "Reeds at night",
  description: "Fresh from the studio.",
  widthIn: 24,
  heightIn: null,
  depthIn: 1.5,
  draft: false,
  publishOn: "",
  trash: false,
  trashedAt: "",
  image: "/img.jpg",
  order: null,
  mdPath: "src/content/paintings/night-reeds.md",
  views: 0,
};

it("collection data keeps valid rows and rejects a malformed list", () => {
  const rows = parseBakedCollection(JSON.stringify([{ nope: true }, row]));
  assert.deepEqual(
    rows?.map(({ slug, title }) => [slug, title]),
    [[row.slug, row.title]],
  );
  assert.equal(parseBakedCollection("{}"), null);
  assert.equal(parseBakedCollection("nope"), null);
});

describe("parsePracticeOverlay", () => {
  it("accepts a practiced painting", () => {
    const overlay = parsePracticeOverlay({
      upserts: {
        a: {
          slug: "a",
          title: "A",
          price: 10,
          sold: false,
          alt: "",
          description: "",
          widthIn: "",
          heightIn: "",
          depthIn: "",
          medium: "",
          draft: true,
        },
      },
      deletes: ["b"],
    });
    assert.deepEqual(overlay?.deletes, ["b"]);
    // An overlay without a schedule field parses as having no schedule.
    assert.equal(overlay?.upserts["a"]?.publishOn, "");
  });

  it("resets garbage to absent", () => {
    assert.equal(parsePracticeOverlay(null), null);
    assert.equal(parsePracticeOverlay({ upserts: { a: { slug: 1 } } }), null);
  });
});

it("the banner preview requires text but no expiry", () => {
  assert.deepEqual(parseBannerPreview({ text: "Hi", expires: null }), {
    text: "Hi",
    expires: null,
  });
  const scheduled = {
    text: "Open",
    starts: "2026-10-01",
    expires: "2026-10-03",
  };
  assert.deepEqual(parseBannerPreview(scheduled), scheduled);
  assert.equal(parseBannerPreview({ text: "" }), null);
  assert.equal(parseBannerPreview({}), null);
});
