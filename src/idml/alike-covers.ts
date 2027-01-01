import type { Raster } from "../tables/pdf.js";
import type { Box } from "./types.js";

/** How many points across and down a cover is compared by. */
const [ACROSS, DOWN] = [96, 136];
/** A square of so many of these is looked at for what only the page has. */
const SQUARE = 8;
/** How far a line of text may have moved, in points, and how like what the cover has there it is where that says the same. */
const [NEAR, SAID] = [4, 0.6];
/** As much of a cover's edge may be cut off in the other, and as far may it have moved, as shares of it. */
const [CUTS, MOVES] = [[0, 0.02, 0.04, 0.06], [-0.03, -0.015, 0, 0.015, 0.03]];
/** A page with less light and shade than this is of one ground with little on it, such as a sign. */
const FLAT = 12;

export interface Part { x: number; y: number; width: number; height: number }

/** How light a part of a picture is at each point, its pixels evened out. */
function lightOf({ data, width, height }: Raster, part: Part = { x: 0, y: 0, width, height }, across = ACROSS, down = DOWN): Float64Array {
  const out = new Float64Array(across * down);
  for (let row = 0; row < down; row += 1) for (let column = 0; column < across; column += 1) {
    const [x0, y0] = [part.x + (column * part.width) / across, part.y + (row * part.height) / down].map((one) => Math.max(0, Math.floor(one))) as [number, number];
    const [x1, y1] = [Math.min(width, Math.max(x0 + 1, Math.floor(part.x + ((column + 1) * part.width) / across))), Math.min(height, Math.max(y0 + 1, Math.floor(part.y + ((row + 1) * part.height) / down)))];
    let [sum, count] = [0, 0];
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) {
      const i = (y * width + x) * 4;
      sum += 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
      count += 1;
    }
    out[row * across + column] = count ? sum / count : 255;
  }
  return out;
}

const meanOf = (all: ArrayLike<number>): number => Array.prototype.reduce.call(all, (sum, one) => (sum as number) + (one as number), 0) as number / all.length;
const spreadOf = (all: ArrayLike<number>): number => {
  const mean = meanOf(all);
  return Math.sqrt(meanOf(Array.from(all, (one) => (one - mean) ** 2)));
};
const evened = (all: Float64Array): Float64Array => {
  const [mean, spread] = [meanOf(all), spreadOf(all) || 1];
  return all.map((one) => (one - mean) / spread);
};
const productOf = (a: Float64Array, b: Float64Array): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i]! * b[i]!;
  return sum / a.length;
};

export interface Likeness {
  /** How alike the two are whatever their colours, up to 1. */
  alike: number;
  /** The most that a square of the page has drawn where the cover has next to nothing. */
  extra: number;
  /** The part of the cover that the page shows. */
  part: Part;
}

/** Whether a page has little on it. */
export const isFlat = (page: Raster): boolean => spreadOf(lightOf(page)) < FLAT;

/** How alike a page and a cover are, null for a page with little on it. */
export function coverLikeness(page: Raster, cover: Raster): Likeness | null {
  const light = lightOf(page);
  if (spreadOf(light) < FLAT) return null;
  const own = evened(light);
  let best = { alike: -1, light: own, part: { x: 0, y: 0, width: cover.width, height: cover.height } };
  for (const cut of CUTS) for (const right of MOVES) for (const down of MOVES) {
    const part = { x: cover.width * (cut + right), y: cover.height * (cut + down), width: cover.width * (1 - 2 * cut), height: cover.height * (1 - 2 * cut) };
    const other = evened(lightOf(cover, part));
    const alike = productOf(own, other);
    if (alike > best.alike) best = { alike, light: other, part };
  }
  let extra = 0;
  for (let y = 0; y < DOWN; y += SQUARE) for (let x = 0; x < ACROSS; x += SQUARE) {
    const at = Array.from({ length: SQUARE * SQUARE }, (_, i) => (y + Math.floor(i / SQUARE)) * ACROSS + x + (i % SQUARE));
    const [a, b] = [own, best.light].map((all) => spreadOf(at.map((i) => all[i]!))) as [number, number];
    extra = Math.max(extra, a - b);
  }
  return { alike: best.alike, extra, part: best.part };
}

/** Whether the cover shows what a box of the page does, in the part of it that the page is. The box is in points, of which the page has so many pixels each. */
export function isOnCover(page: Raster, scale: number, box: Box, cover: Raster, part: Part): boolean {
  const [across, down] = [box.x1 - box.x0, box.y1 - box.y0].map((one) => Math.max(1, Math.round(one))) as [number, number];
  const own = evened(lightOf(page, { x: box.x0 * scale, y: box.y0 * scale, width: across * scale, height: down * scale }, across, down));
  const [wide, high] = [(part.width * scale) / page.width, (part.height * scale) / page.height];
  for (let y = -NEAR; y <= NEAR; y += 1) for (let x = -NEAR; x <= NEAR; x += 1) {
    const there = lightOf(cover, { x: part.x + (box.x0 + x) * wide, y: part.y + (box.y0 + y) * high, width: across * wide, height: down * high }, across, down);
    if (productOf(own, evened(there)) >= SAID) return true;
  }
  return false;
}
