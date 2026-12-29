import { it } from "node:test";
import assert from "node:assert/strict";
import jsQR from "jsqr";
import sharp from "sharp";
import { paintedQrSvg, paintingPageUrl, qrSvg } from "../../src/lib/qr.ts";
import {
  favouriteKey,
  paintingLabelPath,
} from "../../src/lib/painting-label.ts";

it("keeps printed links and favourites with their upload when a filename is reused", async () => {
  const first = await paintingLabelPath("item.md", "abc");
  assert.equal(first, await paintingLabelPath("renamed.md", "abc"));
  assert.notEqual(first, await paintingLabelPath("item.md", "def"));
  assert.notEqual(first, await paintingLabelPath("item.md"));
  assert.equal(await favouriteKey("paintings/item.md"), "item.md");
  assert.equal(await favouriteKey("paintings/item.md", "abc"), first);
  assert.notEqual(await favouriteKey("item.md", "def"), first);
  assert.equal(
    await paintingLabelPath("src/content/paintings/1943x1967.md"),
    "/q/178ab337a2010fed",
  );
});

async function scanRasterSvg(svg, px, bg = "#ffffff") {
  const pad = 20;
  const { data, info } = await sharp(Buffer.from(svg), {
    density: Math.max(72, Math.round((px * 72) / 240)),
  })
    .resize(px, px, { kernel: sharp.kernel.lanczos3 })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: bg })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return (
    jsQR(new Uint8ClampedArray(data), info.width, info.height, {
      inversionAttempts: "dontInvert",
    })?.data ?? null
  );
}

it("leaves four clear modules on each side for print", () => {
  const url = paintingPageUrl("night-reeds");
  const width = (svg) => Number(svg.match(/viewBox="0 0 (\d+)/)[1]);
  assert.equal(width(qrSvg(url)) - width(qrSvg(url, 0)), 8);
});

for (const [style, render] of [
  ["plain", qrSvg],
  ["painted", paintedQrSvg],
]) {
  it(`scans ${style} codes on print cards and small dark screens to the intended live page`, async () => {
    const longSlug =
      "a-very-long-painting-title-about-the-prairie-in-winter-light";
    for (const [url, expected] of [
      ["https://barbart.ca" + (await paintingLabelPath("1943x1967.md"))],
      [
        paintingPageUrl("first-thaw", "fr", "/q/178ab337a2010fed"),
        "https://barbart.ca/fr/q/178ab337a2010fed",
      ],
      [
        paintingPageUrl("night-reeds"),
        "https://barbart.ca/paintings/night-reeds",
      ],
      [
        paintingPageUrl("endurance-under-pressure", "ja"),
        "https://barbart.ca/ja/paintings/endurance-under-pressure",
      ],
      [
        paintingPageUrl(longSlug, "en"),
        `https://barbart.ca/paintings/${longSlug}`,
      ],
      ["https://www.instagram.com/barbara.straka.fine.art.yyc/"],
    ]) {
      const svg = render(url);
      // Many cards can share a page without their SVG IDs colliding.
      assert.doesNotMatch(svg, /\sid=/i);
      assert.equal(
        await scanRasterSvg(svg, 240),
        expected ?? url,
        `print: ${url}`,
      );
      assert.equal(
        await scanRasterSvg(svg, 600),
        expected ?? url,
        `enlarged: ${url}`,
      );
      assert.equal(
        await scanRasterSvg(svg, 112, "#171512"),
        expected ?? url,
        `dark: ${url}`,
      );
    }
  });
}
