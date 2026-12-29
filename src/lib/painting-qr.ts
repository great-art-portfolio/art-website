/** Build-time only. All the colour comes from the original painting.
 * Keep the image inline: a missing or slow second request must never leave a
 * blank card when she presses Print. The small wall code uses the same art. */
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import sharp from "sharp";
import { parsePainting } from "./painting-edit";
import { qrMatrix, qrRandom } from "./qr";

type Output = "print" | "screen";

export async function paintingQrSrc(
  url: string,
  mdPath: string,
  output: Output,
) {
  const photo = parsePainting(await readFile(mdPath, "utf8"))?.image;
  if (!photo) throw new Error(`Missing painting photo for ${mdPath}`);
  const bytes = await dryBrushQr(url, resolve(dirname(mdPath), photo), output);
  return `data:image/webp;base64,${bytes.toString("base64")}`;
}

type Colour = readonly [number, number, number];

/** Build time only. Paint at 32 samples per module, including a four-module border. */
export async function dryBrushQr(
  url: string,
  source: string | Buffer,
  output: Output,
) {
  const code = qrMatrix(url);
  const n = code.getModuleCount();
  const unit = 32,
    side = (n + 8) * unit;

  const random = qrRandom(url);
  const jitter = (scale: number) => (random() - 0.5) * scale * 2;
  const pigment = new Uint8ClampedArray(side * side * 3);
  const height = new Float32Array(side * side);
  // Match the colour at each end of a stroke to the same area of the photo.
  const image = await sharp(source)
    .rotate()
    .resize(n, n, { fit: "fill" })
    .toColourspace("srgb")
    .removeAlpha()
    .raw()
    .toBuffer();
  const sample = (x: number, y: number): Colour => {
    const start = (y * n + x) * 3;
    return [image[start] ?? 0, image[start + 1] ?? 0, image[start + 2] ?? 0];
  };
  const used = new Set<number>();
  const open = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < n &&
    y < n &&
    !used.has(y * n + x) &&
    code.isDark(y, x);

  // u follows the brush along a run of black squares. v follows its bristles.
  function stroke(
    x: number,
    y: number,
    vertical: boolean,
    len: number,
    corner: boolean,
    fixed?: Colour,
  ) {
    const reach = random();
    const lastX = x + (vertical ? 0 : len - 1),
      lastY = y + (vertical ? len - 1 : 0);
    const base = fixed ?? (reach < 0.5 ? sample(x, y) : sample(lastX, lastY));
    const wash =
      fixed ?? (random() < 0.45 ? sample(lastX, lastY) : sample(x, y));
    const colourAt = jitter(0.44);
    const fat = fixed ? 0.5 : 0.485;
    const end = corner ? len + 0.72 : len;
    const bend = jitter(fixed ? 0.043 : 0.154);
    const tilt = jitter(fixed ? 0.012 : 0.12);
    const wave = random() * 6.28;
    const groove = jitter(0.32);
    const fibres = Array.from({ length: unit + 10 }, () => {
      const amount = fixed ? 0.018 : 0.15;
      return {
        start: jitter(amount * 0.6),
        end: jitter(amount),
        thick: jitter(0.135),
        light: jitter(7),
      };
    });
    const pad = 6;
    for (let j = -pad; j < (corner ? 2 : 1) * unit + pad; j++) {
      for (let i = -pad; i < len * unit + pad; i++) {
        const a = (i + 0.5) / unit,
          b = (j + 0.5) / unit;
        let u = a,
          v = b - 0.5;
        if (corner) {
          // The last two dabs turn through a quarter circle.
          const r = 0.65,
            dx = a - (len - 0.5 - r),
            dy = b - (0.5 + r);
          if (dy > 0) {
            u = end - (2 - b);
            v = len - 0.5 - a;
          } else if (dx > 0) {
            u = len - 0.5 - r + r * Math.atan2(dx, -dy);
            v = r - Math.sqrt(dx * dx + dy * dy);
          }
        }
        const t = u / end;
        v -=
          tilt * (t - 0.5) +
          bend * 4 * t * (1 - t) +
          0.021 * Math.sin(wave + 5 * u) +
          0.012 * Math.cos(wave + 11 * u);
        const f = fibres[Math.floor((v + 0.5) * unit) + 5];
        if (!f) continue;
        const edge =
          fat -
          Math.abs(v) +
          0.019 * Math.sin(7 * u + v * 6 + wave) +
          jitter(0.017);
        const front = u - f.start + v * tilt,
          back = end - u + f.end - v * tilt;
        const boundary = Math.min(edge, front, back);
        if (boundary < 0) continue;
        const row = (y + 4) * unit + (vertical ? i : j);
        const col = (x + 4) * unit + (vertical ? j : i);
        const off = row * side + col;
        const mix =
          Math.max(0, 1 - 6 * Math.abs(v - colourAt)) * (fixed ? 0 : 0.94);
        const pool = Math.max(0, 1 - 14 * Math.abs(v - groove));
        const light =
          f.light + pool * 8 + jitter(3) + Math.sin(24 * v + wave) * 4;
        pigment[off * 3] = base[0] * (1 - mix) + wash[0] * mix + light;
        pigment[off * 3 + 1] = base[1] * (1 - mix) + wash[1] * mix + light;
        pigment[off * 3 + 2] = base[2] * (1 - mix) + wash[2] * mix + light;
        height[off] =
          1.05 +
          f.thick +
          pool * 0.54 +
          0.093 * Math.sin(wave + 34 * v) +
          jitter(0.05) +
          Math.max(0, 1 - boundary * 10) * 0.6;
      }
    }
  }

  // Keep all three position squares solid under the paint.
  for (const [ox, oy] of [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ] as const) {
    const c = sample(ox + 3, oy + 3);
    for (let j = 0; j < 7; j++)
      for (let i = 0; i < 7; i++) used.add((oy + j) * n + ox + i);
    for (const inset of [0, 2]) {
      const x = ox + inset,
        y = oy + inset,
        z = 7 - inset * 2;
      if (inset === 2) stroke(x, y + 1, false, 3, false, c);
      stroke(x, y, false, z, false, c);
      stroke(x + z - 1, y, true, z, false, c);
      stroke(x, y + z - 1, false, z, false, c);
      stroke(x, y, true, z - 1, false, c);
    }
  }

  // Permanent label URLs, including their translations, use version 3.
  // Its single alignment target sits seven modules from the far corner.
  const ax = n - 9,
    frame = sample(ax + 2, ax + 2);
  for (let j = 0; j < 5; j++)
    for (let i = 0; i < 5; i++) used.add((ax + j) * n + ax + i);
  stroke(ax, ax, false, 5, false, frame);
  stroke(ax + 4, ax, true, 5, false, frame);
  stroke(ax, ax + 4, false, 5, false, frame);
  stroke(ax, ax, true, 4, false, frame);
  stroke(ax + 2, ax + 2, true, 1, false, frame);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (!open(x, y)) continue;
      const along = open(x + 1, y),
        down = open(x, y + 1);
      const vertical = along === down ? random() < 0.5 : down;
      const dx = vertical ? 0 : 1,
        dy = 1 - dx;
      let len = 1;
      while (len < 6 && open(x + dx * len, y + dy * len)) len++;
      for (let k = 0; k < len; k++) used.add((y + dy * k) * n + x + dx * k);
      const ex = x + dx * (len - 1) + dy,
        ey = y + dy * (len - 1) + dx;
      const corner = len >= 2 && open(ex, ey) && random() < 0.13;
      if (corner) used.add(ey * n + ex);
      stroke(x, y, vertical, len, corner);
    }

  // Raking light on the paint ridges. Keep the solid modules and the light
  // background in separate luminance ranges, even where two brush tips meet.
  const linen: Colour = [250, 248, 243];
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const index = y * side + x;
      const h = height[index] ?? 0;
      const mx = Math.floor(x / unit) - 4,
        my = Math.floor(y / unit) - 4;
      const inside = mx >= 0 && mx < n && my >= 0 && my < n;
      const dark = inside && code.isDark(my, mx);
      const delta =
        Math.hypot((x % unit) + 0.5 - unit / 2, (y % unit) + 0.5 - unit / 2) /
        unit;
      const marker =
        (mx < 7 && my < 7) ||
        (mx >= n - 7 && my < 7) ||
        (mx < 7 && my >= n - 7) ||
        (mx >= ax && mx < ax + 5 && my >= ax && my < ax + 5);
      const safe = marker || delta < 0.362;
      const ix = x % unit,
        iy = y % unit;
      // Bridge interior seams only. Leave the bristle tips free at the edges.
      const joined =
        dark &&
        ((iy > 6 &&
          iy < unit - 7 &&
          ((ix < 7 && mx > 0 && code.isDark(my, mx - 1)) ||
            (ix >= unit - 7 && mx < n - 1 && code.isDark(my, mx + 1)))) ||
          (ix > 6 &&
            ix < unit - 7 &&
            ((iy < 7 && my > 0 && code.isDark(my - 1, mx)) ||
              (iy >= unit - 7 && my < n - 1 && code.isDark(my + 1, mx)))));
      // Rounding the alignment dot avoids a ragged last scanline after resizing.
      const center = mx === ax + 2 && my === ax + 2;
      const ink = center
        ? Math.hypot(
            Math.max(0, Math.abs(ix + 0.5 - unit / 2) - 11),
            Math.max(0, Math.abs(iy + 0.5 - unit / 2) - 11),
          ) <= 5
        : safe || !inside
          ? dark
          : joined || h > 0;
      const left = height[index - 1] ?? 0,
        top = height[index - side] ?? 0;
      if (ink) {
        const slope = (h - left) * 0.65 + (h - top) * 0.85;
        const glint = Math.max(0, slope - 0.18);
        const shine = (slope * 42 + glint * 226) * (marker ? 0.54 : 1);
        // Change brightness while retaining differences between the original
        // channels. Only the outside bristles can pick up a lighter highlight.
        const lum =
          (pigment[3 * index] ?? 0) * 0.213 +
          (pigment[3 * index + 1] ?? 0) * 0.715 +
          (pigment[3 * index + 2] ?? 0) * 0.072;
        const guide = marker && mx >= ax && my >= ax;
        const target = h
          ? marker
            ? 37 + Math.max(-5, Math.min(5, shine))
            : Math.min(87, 16 + lum * 0.42) + Math.max(-9, Math.min(9, shine))
          : 38;
        for (let c = 0; c < 3; c++) {
          const tint = (pigment[index * 3 + c] ?? 0) - lum;
          const paint = target + tint * (marker ? 0.5 : 0.97);
          const highlight =
            marker || delta < 0.32
              ? 0
              : Math.min(1, Math.max(0, (shine + 1) * 0.07));
          const bristle = 0.48;
          pigment[index * 3 + c] = guide
            ? 28
            : paint + Math.max(0, lum - target) * bristle * highlight;
        }
      } else {
        const shadow = marker
          ? 0
          : left || top
            ? 15
            : height[index - side * 2 - 2]
              ? 10
              : height[index - side * 3 - 3]
                ? 5
                : 0;
        const texture = marker
          ? 0
          : jitter(2) + (x % 3 === 0 ? 1 : -1) * (y % 3 === 0 ? 3 : -2);
        for (let c = 0; c < 3; c++)
          pigment[index * 3 + c] = (linen[c] ?? 240) + texture - shadow;
      }
    }
  return sharp(Buffer.from(pigment.buffer), {
    raw: { width: side, height: side, channels: 3 },
  })
    .resize(output === "print" ? side : side / 4)
    .webp({ quality: 80 })
    .toBuffer();
}
