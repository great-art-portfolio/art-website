/** Brushwork for the three finder squares and the smaller alignment target.
 * All distances below are pixels on the 32-pixel-per-module print canvas.
 * Downsampling happens only after the full symbol has been painted. */
export const unit = 32;
export type Colour = readonly [number, number, number];

function blend(a: Colour, b: Colour, t: number): Colour {
  return [
    a[0] * (1 - t) + b[0] * t,
    a[1] * (1 - t) + b[1] * t,
    a[2] * (1 - t) + b[2] * t,
  ];
}

function brightness([r, g, b]: Colour) {
  return r * 0.213 + g * 0.715 + b * 0.072;
}

type Canvas = {
  pigment: Uint8ClampedArray;
  side: number;
  sample: (x: number, y: number) => Colour;
  random: () => number;
};

export function paintMarker(
  { pigment, side, sample, random }: Canvas,
  [ox, oy, span]: readonly [number, number, 5 | 7],
) {
  const alignment = span === 5;
  const size = unit * span;
  const middle = Math.floor(span / 2);
  const base = sample(ox + middle, oy + middle);
  const jitter = (scale: number) => (random() - 0.5) * scale * 2;
  const index = (x: number, y: number) =>
    3 * (((oy + 4) * unit + y) * side + (ox + 4) * unit + x);

  // Adjust lightness without changing the sampled hue. Limit saturation
  // on dark strokes so a channel clipping to zero won't wash out the ink.
  function dab(
    at: number,
    colour: Colour,
    value: number,
    saturation: number,
    floor = 0,
  ) {
    const lum = brightness(colour);
    const tint = floor
      ? Math.min(
          saturation,
          (value - floor) / Math.max(0.001, lum - Math.min(...colour)),
        )
      : saturation;
    pigment[at] = value + tint * (colour[0] - lum);
    pigment[at + 1] = value + tint * (colour[1] - lum);
    pigment[at + 2] = value + tint * (colour[2] - lum);
  }

  // Paint one edge, rotating the brush a quarter turn at each corner.
  // Two overlapping passes fill the three-module centre of each finder.
  function sweep(turn: number, centre = false) {
    const inset = centre ? 2 * unit : 0;
    const length = size - 2 * inset;
    const width = centre ? length / 2 + 4 : unit;
    const amount = alignment ? 0.5 : 1;
    const far = span - 1;
    const from = sample(
      ox + (turn === 1 || turn === 2 ? far : 0),
      oy + (turn > 1 ? far : 0),
    );
    const to = sample(
      ox + (turn === 0 || turn === 1 ? far : 0),
      oy + (turn === 1 || turn === 2 ? far : 0),
    );
    const phase = random() * Math.PI * 2;
    const tilt = jitter(3.1) * amount;
    const bend = jitter(2.1) * amount;
    const ridge = random() * 0.48 + 0.24;
    const fibres = Array.from({ length: width + 16 }, () => {
      const fibre = {
        start: random() ** 2 * 3,
        end: random() ** 2 * 4.5,
        light: jitter(5),
        shine: random() ** 5,
      };
      random(); // Keep the seeded spacing of the original brush's bristles.
      return fibre;
    });
    for (let i = -6; i < length + 6; i++) {
      const t = i / length;
      const wave =
        amount *
          (0.85 * Math.sin(i * 0.042 + phase) +
            0.43 * Math.cos(i * 0.134 + phase) +
            0.24 * Math.sin(0.28 * i + phase)) +
        bend * 4 * t * (1 - t) +
        tilt * (t - 0.5);
      for (let j = -7; j < width + 7; j++) {
        let x = inset + i,
          y = inset + j;
        if (turn === 1) [x, y] = [size - 1 - y, x];
        if (turn === 2) [x, y] = [size - 1 - x, size - 1 - y];
        if (turn === 3) [x, y] = [y, size - 1 - x];
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const v = j - wave;
        const z = v / width;
        const f = fibres[Math.round(v * 0.85 + j * 0.15) + 8];
        if (!f) continue;
        const head = (f.start - 2.5 + 3 * Math.cos(phase + 4 * z)) * amount;
        const tail = (f.end - 1.7 + 3 * Math.sin(phase + 4 * z)) * amount;
        const cross = Math.min(v, width - 1 - v);
        const edge = Math.min(
          cross -
            amount * 1.5 * 0.45 +
            (Math.sin(i * 0.126 + phase) * 0.48 + jitter(0.9)) * amount,
          i - head,
          length - i - 1 - tail,
        );
        const body =
          i >= 6 * amount &&
          i <= length - 1 - 6 * amount &&
          j >= 4 * amount &&
          j < width - 4 * amount;
        if (edge < 0 && !body) continue;
        const wash = blend(
          from,
          to,
          0.5 + 0.42 * Math.sin(z * 8 + phase + t * 2),
        );
        const colour = blend(base, wash, centre ? 0.5 : 0.69);
        const groove = Math.max(0, 1 - Math.abs(z - ridge) * 9);
        const edgeLight = Math.max(0, 1 - Math.abs(edge - 1) / 1.9);
        const dryTip = Math.max(0, 1 - Math.min(i, length - 1 - i) / 11);
        const lighting =
          f.light +
          3 * Math.sin(0.085 * i + phase) +
          Math.cos(z * 13 + phase) * 6 +
          jitter(4) +
          groove * 23;
        const glint =
          (0.32 + 0.65 * Math.abs(Math.sin(t * 5 + phase))) * f.shine * 49 +
          edgeLight * 33 +
          dryTip * f.shine * 68;
        const tone =
          (alignment ? 27 : Math.min(68, 18 + brightness(colour) * 0.29)) +
          amount * (lighting + glint);
        // Keep variation low in the middle, even at full print resolution.
        const target = centre ? 36 : alignment ? 31 : 48;
        const relief = centre
          ? Math.max(-6, Math.min(6, (tone - 57) * 0.2))
          : Math.max(-13, Math.min(16, (tone - target) * 0.6));
        dab(index(x, y), colour, target + relief, alignment ? 0.98 : 1.2, 3);
      }
    }
  }

  for (let turn = 0; turn < 4; turn++) sweep(turn);
  if (!alignment) {
    const turn = random() < 0.5 ? 0 : 1;
    sweep(turn, true);
    sweep(turn + 2, true);
  }

  // Fill gaps and soften stray tips along the axes and diagonals where
  // readers measure the dark/light runs. Keep the other edges irregular.
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const frame = Math.min(x + 0.5, y + 0.5, size - 0.5 - x, size - 0.5 - y);
      if (alignment && frame > 2 * unit) continue;
      const dark = frame < unit || frame > 2 * unit;
      const at = index(x, y);
      const lum = brightness([
        pigment[at] ?? 0,
        pigment[at + 1] ?? 0,
        pigment[at + 2] ?? 0,
      ]);
      if (dark ? lum <= 155 : lum >= 155) continue;
      const dx = Math.abs(x + 0.5 - size / 2),
        dy = Math.abs(y + 0.5 - size / 2);
      const distance = Math.min(Math.min(dx, dy) - 30, Math.abs(dx - dy) - 16);
      const strength =
        (frame > 1.5 * unit ? 0.23 : 0.96) *
        Math.min(1, Math.max(0, distance / 9));
      const colour = sample(
        ox + Math.floor(x / unit),
        oy + Math.floor(y / unit),
      );
      dab(at, colour, dark ? 55 + strength * 170 : 205 - strength * 150, 0.6);
    }

  if (!alignment) return;
  // One module across. Round the core to avoid a ragged last scanline
  // after resizing. Only pale bristle tips may reach into the light band.
  const other = sample(ox + 4, oy + 3);
  const bristles = Array.from({ length: unit + 10 }, () => ({
    start: jitter(2.25),
    end: jitter(2.25),
    shine: jitter(7),
    mix: random() * 0.2,
  }));
  for (let y = -4; y < unit + 4; y++)
    for (let x = -4; x < unit + 4; x++) {
      const f = bristles[y + 4];
      if (!f) continue;
      const arc = 0.8 * Math.sin(0.16 * x + 0.4);
      const edge = Math.min(
        x - f.start,
        unit - 1 - x - f.end,
        y - arc,
        unit - 1 - y + arc,
      );
      const solid =
        Math.hypot(
          Math.max(0, Math.abs(x + 0.5 - unit / 2) - 11),
          Math.max(0, Math.abs(y + 0.5 - unit / 2) - 11),
        ) <= 5;
      if (edge < 0 && !solid) continue;
      const colour = blend(
        base,
        other,
        0.25 + 0.21 * Math.cos(y * 0.42) + f.mix,
      );
      const light =
        46 +
        f.shine +
        7 * Math.cos(0.51 * y) +
        jitter(3) +
        Math.sin(0.16 * x) * 2;
      const inside = x >= 0 && x < unit && y >= 0 && y < unit;
      const value = solid
        ? edge < 0
          ? 82
          : Math.max(25, Math.min(55, light - 6))
        : inside
          ? 237
          : 181;
      dab(
        index(2 * unit + x, 2 * unit + y),
        colour,
        value,
        solid ? 1.34 : 0.48,
        2,
      );
    }
}
