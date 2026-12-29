import { it } from "node:test";
import assert from "node:assert/strict";
import jsQR from "jsqr";
import sharp from "sharp";
import { dryBrushQr } from "../../src/lib/painting-qr.ts";
import {
  paintedQrSvg,
  paintingPageUrl,
  qrMatrix,
  qrSvg,
} from "../../src/lib/qr.ts";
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

async function scanCode(input, px, bg = "#ffffff") {
  const pad = 20;
  const { data, info } = await sharp(Buffer.from(input), {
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

it("keeps the painting's colours on their own sides of a scannable dry-brush label", async () => {
  // A pale warm left half and a dark blue right half. A shared palette,
  // reshuffled colours or the wrong photo would lose that split.
  const photo = await sharp({
    create: { width: 80, height: 50, channels: 3, background: "#ffbf89" },
  })
    .composite([
      {
        input: {
          create: { width: 40, height: 50, channels: 3, background: "#164575" },
        },
        left: 40,
        top: 0,
      },
    ])
    .png()
    .toBuffer();
  const path = await paintingLabelPath("example.md");
  for (const [format, locale] of [
    ["print", "en"],
    ["screen", "fr"],
  ]) {
    const url = paintingPageUrl("example", locale, path);
    const code = await dryBrushQr(url, photo, format);
    const { data, info } = await sharp(code)
      .raw()
      .toBuffer({ resolveWithObject: true });
    let warmLeft = 0;
    let coolRight = 0;
    for (let i = 0; i < data.length; i += info.channels) {
      const delta = data[i] - data[i + 2];
      if ((i / info.channels) % info.width < info.width / 2) warmLeft += delta;
      else coolRight -= delta;
    }
    assert.ok(Math.min(warmLeft, coolRight) > info.width * info.height * 3);
    // Check all four centres separately. A flat black alignment dot would
    // otherwise pass both the overall colour test and the scan checks.
    const n = qrMatrix(url).getModuleCount();
    const unit = info.width / (n + 8);
    for (const [x, y] of [
      [3, 3],
      [n - 4, 3],
      [3, n - 4],
      [n - 7, n - 7],
    ]) {
      const px = Math.floor((x + 4.5) * unit);
      const py = Math.floor((y + 4.5) * unit);
      const i = (py * info.width + px) * info.channels;
      const warmth = data[i] - data[i + 2];
      assert.ok(
        x < n / 2 ? warmth > 15 : warmth < -15,
        `${format} marker at ${x},${y}`,
      );
    }
    for (const px of format === "print" ? [240, 960, info.width] : [112]) {
      assert.equal(await scanCode(code, px), url, `${format} at ${px}px`);
    }
  }
});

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
      assert.equal(await scanCode(svg, 240), expected ?? url, `print: ${url}`);
      assert.equal(
        await scanCode(svg, 600),
        expected ?? url,
        `enlarged: ${url}`,
      );
      assert.equal(
        await scanCode(svg, 112, "#171512"),
        expected ?? url,
        `dark: ${url}`,
      );
    }
  });
}
