import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import sharp from "sharp";
import service from "../../src/lib/image-service.ts";

test("each AVIF keeps the smaller equal-quality encode and the painting's colour profile", async () => {
  const input = readFileSync(
    new URL(
      "../fixtures/site/content/paintings/2510x2478.jpg",
      import.meta.url,
    ),
  );
  const { icc } = await sharp(input).metadata();
  assert.ok(icc);
  // The winning effort can vary by width and by platform.
  for (const width of [160, 400]) {
    const resize = sharp(input)
      .rotate()
      .keepIccProfile()
      .resize({ width, withoutEnlargement: true });
    const fast = await resize.clone().avif({ effort: 2 }).toBuffer();
    const compact = await resize.clone().avif({ effort: 6 }).toBuffer();
    const result = await service.transform(
      input,
      { format: "avif", width },
      { service: {} },
      { warn: (message) => assert.fail(message) },
    );
    assert.equal(result.format, "avif");
    const expected = compact.length < fast.length ? compact : fast;
    assert.ok(expected.equals(result.data));
    const metadata = await sharp(result.data).metadata();
    assert.equal(metadata.width, width);
    assert.deepEqual(metadata.icc, icc);
  }
});
