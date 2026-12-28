import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  GALLERY_PATH,
  INSTAGRAM_FILE,
  isReadableFile,
  PAINTING_FILE,
  PHOTO_FILE,
} from "../../functions/_lib/gallery-paths.ts";

describe("gallery path guards", () => {
  it("allows gallery files including Finder copies, photos, models and site text", () => {
    for (const stem of ["1 copy 2", "prairie-moon"]) {
      const path = "src/content/paintings/" + stem;
      assert.ok(PAINTING_FILE.test(path + ".md"));
      assert.ok(GALLERY_PATH.test(path + ".md"));
      assert.ok(PHOTO_FILE.test(path + ".jpg"));
    }
    assert.equal(GALLERY_PATH.test("src/content/announcement.txt"), true);
    assert.equal(GALLERY_PATH.test(INSTAGRAM_FILE), true);
    assert.equal(isReadableFile(INSTAGRAM_FILE), true);
    for (const ok of [
      "src/content/paintings/prairie-moon.JPG",
      "src/content/paintings/x.heic",
      "public/models/prairie-moon.glb",
      "public/models/prairie-moon.usdz",
      "src/content/translations/img_5667.json",
    ])
      assert.equal(GALLERY_PATH.test(ok), true, ok);
  });

  it("rejects directory escapes, scripts and non-gallery paths", () => {
    for (const bad of [
      "src/content/paintings/../.env",
      "src/content/paintings/evil.mjs",
      "public/models/x.glb",
      "src/content/paintings/ leading-space.md",
    ]) {
      assert.equal(PAINTING_FILE.test(bad), false, bad);
    }
    assert.equal(PHOTO_FILE.test("src/content/paintings/x.svg"), false);
    for (const bad of [
      "src/content/paintings/../.env",
      "wrangler.toml",
      "public/models/x.html",
      "public/models/x.js",
      "public/models/x.svg",
      "src/content/paintings/x.astro",
      "src/content/paintings/x.svg",
      "src/content/paintings/x.ts",
    ])
      assert.equal(GALLERY_PATH.test(bad), false, bad);
  });
});
