import { encodePng } from "../tables/png.js";
import type { PdfPage, PdfPictures, PdfSource, Raster } from "../tables/pdf.js";
import { IMAGE_BOX, WORDS_BOX } from "../image/processor.js";
import type { ImageBox, ImageProcessor, ImageRef, ReportItem } from "../types.js";
import { codeText, isCode } from "./codes.js";
import { areaOf, around, boxOn, clipped, fromPdf, grown, holds, isBeside, isWithin, likeness, overlap, shifted } from "./layout.js";
import { lettersOf, printedPage, usualSize, type PrintedPage } from "./print.js";
import type { IdmlBook } from "./read.js";
import { remembered } from "./remember.js";
import type { Box, Graphic } from "./types.js";

/** A line no thicker than this, in points, on so large a share of the pages dresses them. */
const HAIR = 2;
const RUNNING = 0.2;
const RUNNING_PAGES = 5;
/** Where a line is, as many pages may have it. */
export const spotOf = (rule: number[]): string => rule.map(Math.round).join();

/** The places of the lines that are on many pages, as beside their numbers. One that only left or right pages have is on many of those. */
export function runningLines(pages: PdfPictures[]): Set<string> {
  const counts = new Map<string, [number, number]>();
  for (const [at, { rules = [] }] of pages.entries()) {
    for (const spot of new Set(rules.filter(isThin).map(spotOf))) {
      const count = counts.get(spot) ?? [0, 0];
      count[at % 2]! += 1;
      counts.set(spot, count);
    }
  }
  const isMany = (count: number, of: number): boolean => count >= Math.max(RUNNING_PAGES, RUNNING * of);
  return new Set([...counts].flatMap(([spot, [even, odd]]) => (isMany(even + odd, pages.length) || isMany(Math.max(even, odd), pages.length / 2) ? [spot] : [])));
}
const isThin = ([x0, y0, x1, y1]: number[]): boolean => Math.min(Math.abs(x1! - x0!), Math.abs(y1! - y0!)) <= HAIR;

const boxOf = ([x0, y0, x1, y1]: number[]): Box => ({ x0: Math.min(x0!, x1!), y0: Math.min(y0!, y1!), x1: Math.max(x0!, x1!), y1: Math.max(y0!, y1!) });
const isAcross = ({ x0, y0, x1, y1 }: Box): boolean => x1 - x0 > y1 - y0;
/** The boxes of running lines, as a page may have thousands of others to tell from them. */
const boxesOf = new WeakMap<ReadonlySet<string>, Box[]>();

/** Whether a line is one of `running`, or a part of one, as where something else on the page cuts it short. */
export function isRunningLine(running: ReadonlySet<string>, rule: number[]): boolean {
  if (running.has(spotOf(rule))) return true;
  if (!isThin(rule)) return false;
  const boxes = boxesOf.get(running) ?? [...running].map((spot) => boxOf(spot.split(",").map(Number)));
  boxesOf.set(running, boxes);
  const own = boxOf(rule);
  return boxes.some((line) => isWithin(own, grown(line, 1)) && isAcross(own) === isAcross(line));
}

/** Pixels to the point, 432 to the inch, past which a page takes too much memory to draw. */
const SCALE_MAX = 6;
const SCALE_MIN = 1.5;
/** Finer by less than this is not worth drawing a page again. */
const FINER = 1.05;
/** 150 pixels to the inch. */
const SCALE_LOW = 150 / 72;
const EDGE_LOW = 600;

export const scaled = ({ x0, y0, x1, y1 }: Box, scale: number): Box => ({ x0: x0 * scale, y0: y0 * scale, x1: x1 * scale, y1: y1 * scale });

/** A box in whole pixels, kept to the raster. */
export function inRaster({ width, height }: Raster, { x0, y0, x1, y1 }: Box): Box {
  const kept = (value: number, most: number): number => Math.min(most, Math.max(0, Math.round(value)));
  return { x0: kept(x0, width), y0: kept(y0, height), x1: kept(x1, width), y1: kept(y1, height) };
}

/** What of a box is on the raster, which may be nothing. */
export const cropped = (raster: Raster, box: Box): Raster => {
  const { data, width } = raster;
  const { x0, y0, x1, y1 } = inRaster(raster, box);
  if (x1 <= x0 || y1 <= y0) return { data: new Uint8ClampedArray(0), width: 0, height: 0 };
  const out = new Uint8ClampedArray((x1 - x0) * (y1 - y0) * 4);
  for (let y = y0; y < y1; y += 1) out.set(data.subarray((y * width + x0) * 4, (y * width + x1) * 4), (y - y0) * (x1 - x0) * 4);
  return { data: out, width: x1 - x0, height: y1 - y0 };
};

const WHITE = [255, 255, 255];
/** Colours nearer than this in each channel are one. */
const NEAR = 6;
const isGround = (data: Raster["data"], i: number, ground: number[]): boolean => Math.abs(data[i]! - ground[0]!) < NEAR && Math.abs(data[i + 1]! - ground[1]!) < NEAR && Math.abs(data[i + 2]! - ground[2]!) < NEAR;

/** Where on the raster something is drawn on its ground within a box, but for `marks`, null when nothing is. */
export function inkOf({ data, width }: Raster, box: Box, ground: number[] = WHITE, marks: Box[] = []): Box | null {
  const near = marks.filter((mark) => overlap(mark, box) > 0);
  let [x0, y0, x1, y1] = [box.x1, box.y1, box.x0, box.y0];
  for (let y = box.y0; y < box.y1; y += 1) {
    for (let x = box.x0; x < box.x1; x += 1) {
      // Within what is found already, nothing makes it larger.
      if (x >= x0 && x < x1 && y >= y0 && y < y1) continue;
      const i = (y * width + x) * 4;
      if (isGround(data, i, ground)) continue;
      if (near.some((mark) => x >= mark.x0 && x < mark.x1 && y >= mark.y0 && y < mark.y1)) continue;
      if (x < x0) x0 = x;
      if (x >= x1) x1 = x + 1;
      if (y < y0) y0 = y;
      y1 = y + 1;
    }
  }
  return x1 > x0 ? { x0, y0, x1, y1 } : null;
}

/** Without the bare paper around what is drawn, nor what of `marks` is only on that. */
function tightened(picture: Raster, marks: Box[] = []): Raster {
  const { width, height } = picture;
  const ink = inkOf(picture, { x0: 0, y0: 0, x1: width, y1: height }, WHITE, marks);
  if (!ink) return picture;
  // A code to scan needs the white around it.
  const margin = isBlackOnWhite(picture) ? Math.round(Math.max(ink.x1 - ink.x0, ink.y1 - ink.y0) * QUIET) : 0;
  return cropped(picture, { x0: ink.x0 - margin, y0: ink.y0 - margin, x1: ink.x1 + margin, y1: ink.y1 + margin });
}

/** The paper left around a drawing, in points. */
const MARGIN = 4;
/** A path is told of by its middle, so half of its line, this much at most, stands out of it. */
const STROKE = 2;

/**
 * The box of a drawing with the rest of its outermost lines and some paper around, as far as `most` and what else is printed allow.
 * All in pixels, `scale` to the point.
 */
export function widened(page: Raster, drawing: Box, most: Box, scale: number, ground: number[] = WHITE): Box {
  const box = { ...drawing };
  const sides: ["x0" | "x1" | "y0" | "y1", 1 | -1][] = [["x0", -1], ["x1", 1], ["y0", -1], ["y1", 1]];
  const [stroke, margin] = [Math.ceil(STROKE * scale), Math.round(MARGIN * scale)];
  for (const [side, step] of sides) {
    const way = side[0]!;
    /** Whether the next row of pixels out has nothing but the ground. */
    const isBare = (): boolean => !inkOf(page, { ...box, [`${way}0`]: step < 0 ? box[side] - 1 : box[side], [`${way}1`]: step < 0 ? box[side] : box[side] + 1 }, ground);
    const start = box[side];
    const canGo = (): boolean => (step < 0 ? box[side] > most[side] : box[side] < most[side]);
    while (canGo() && Math.abs(box[side] - start) < stroke && !isBare()) box[side] += step;
    // What goes on further is no line of its own.
    if (canGo() && !isBare()) {
      box[side] = start;
      continue;
    }
    const edge = box[side];
    while (canGo() && Math.abs(box[side] - edge) < margin && isBare()) box[side] += step;
    // Something else begins there, and its first pixels may be too faint to tell.
    if (canGo() && !isBare() && box[side] !== edge) box[side] -= step;
  }
  return box;
}

/** The colour there is most of around a box, as far as `outer`, which is white where nothing is around it. */
export function groundOf({ data, width }: Raster, box: Box, outer: Box): number[] {
  const counts = new Map<number, number>();
  let [best, most] = [0xffffff, 0];
  for (let y = outer.y0; y < outer.y1; y += 1) {
    for (let x = outer.x0; x < outer.x1; x += 1) {
      if (y >= box.y0 && y < box.y1 && x === box.x0) x = box.x1;
      if (x >= outer.x1) break;
      const i = (y * width + x) * 4;
      const colour = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
      const count = (counts.get(colour) ?? 0) + 1;
      counts.set(colour, count);
      if (count > most) [best, most] = [colour, count];
    }
  }
  return [best >> 16, (best >> 8) & 255, best & 255];
}

/** As much of `most` around what is drawn as has no line of `marks` beside it. */
function upTo(most: Box, ink: Box, marks: Box[]): Box {
  const out = { ...most };
  for (const mark of marks) {
    if (mark.y0 < ink.y1 && mark.y1 > ink.y0) {
      if (mark.x1 <= ink.x0) out.x0 = Math.max(out.x0, Math.ceil(mark.x1));
      else if (mark.x0 >= ink.x1) out.x1 = Math.min(out.x1, Math.floor(mark.x0));
    }
    if (mark.x0 < ink.x1 && mark.x1 > ink.x0) {
      if (mark.y1 <= ink.y0) out.y0 = Math.max(out.y0, Math.ceil(mark.y1));
      else if (mark.y0 >= ink.y1) out.y1 = Math.min(out.y1, Math.floor(mark.y0));
    }
  }
  return out;
}

/** How much of a side a photograph or a frame takes, where letters and thin lines take less. */
const SOLID = 0.5;

/** The paper of an old map is no darker than this, on which more white would show as a seam. */
const OLD_PAPER = 200;

/** How many sides of a box, `within` it by some pixels, are mostly other than the ground, and none darker than `least`. */
function solidSides({ data, width }: Raster, box: Box, ground: number[] = WHITE, within = 0, least = 0): number {
  const { x0, y0, x1, y1 } = grown(box, -within);
  if (x1 - x0 < 1 || y1 - y0 < 1) return 0;
  const sides = [{ x0, y0, x1: x0 + 1, y1 }, { x0: x1 - 1, y0, x1, y1 }, { x0, y0, x1, y1: y0 + 1 }, { x0, y0: y1 - 1, x1, y1 }];
  return sides.filter((side) => {
    let count = 0;
    for (let y = side.y0; y < side.y1; y += 1) for (let x = side.x0; x < side.x1; x += 1) {
      const i = (y * width + x) * 4;
      if (Math.min(data[i]!, data[i + 1]!, data[i + 2]!) < least) continue;
      if (!isGround(data, i, ground)) count += 1;
    }
    return count >= SOLID * areaOf(side);
  }).length;
}

/** Whether all sides of a drawing are its own pale paper, and none a darker line around it, of which half may be beyond its box. */
const isOnOwnPaper = (page: Raster, ink: Box, ground: number[], within: number): boolean => solidSides(page, ink, ground, within, OLD_PAPER) === 4
  && Array.from({ length: within }, (_, by) => by).every((by) => solidSides(page, ink, ground, by) === solidSides(page, ink, ground, by, OLD_PAPER));

/** What of `page` is `marks`, as a box cut from it has them. */
const marksIn = (page: Raster, box: Box, marks: Box[]): Box[] => {
  const { x0, y0 } = inRaster(page, box);
  return marks.map((one) => shifted(one, -x0, -y0));
};

/** A drawing cut from its page with paper around, but none of `marks`, the lines of the page. */
export function drawingIn(page: Raster, box: Box, trim: Box, scale: number, marks: Box[] = []): Raster {
  const inPage = (one: Box): Box => inRaster(page, one);
  const whole = cropped(page, box);
  const plain = tightened(whole, marksIn(page, box, marks));
  // One colour is blank, which paper around it would hide, and a code to scan has its own.
  if (!plain.data.length || isBlank(plain) || isBlackOnWhite(whole)) return plain;
  const ring = (MARGIN + STROKE) * scale;
  const [own, most] = [inPage(box), inPage(trim)];
  // At the edge of its page, the colour beyond may be its own ground going on.
  const isAtEdge = own.x0 <= most.x0 || own.y0 <= most.y0 || own.x1 >= most.x1 || own.y1 >= most.y1;
  const ground = isAtEdge ? WHITE : groundOf(page, own, inPage({ x0: box.x0 - ring, y0: box.y0 - ring, x1: box.x1 + ring, y1: box.y1 + ring }));
  const ink = inkOf(page, own, ground, marks);
  // What has a ground of its own to its edges, as an old map on its paper, ends where that does.
  if (!ink || isOnOwnPaper(page, ink, ground, Math.ceil(STROKE * scale))) return plain;
  return cropped(page, widened(page, ink, upTo(most, ink, marks), scale, ground));
}

/**
 * A picture cut from its page without the bare paper around, but for some beside a chart or a drawing, as its frame may leave none:
 * what ends in letters or lines on every side looks cut off with no paper beside it, as no photograph with a pale sky does.
 */
export function pictureIn(page: Raster, box: Box, trim: Box, scale: number, marks: Box[] = []): Raster {
  const own = inRaster(page, box);
  const plain = tightened(cropped(page, box), marksIn(page, box, marks));
  const ink = inkOf(page, own, WHITE, marks);
  if (!ink || isBlank(plain) || isBlackOnWhite(plain) || solidSides(page, ink) > 0) return plain;
  return cropped(page, widened(page, ink, upTo(inRaster(page, trim), ink, marks), scale));
}

/** The white kept around a picture in black on white, to its longer side. */
const QUIET = 0.1;

/** Whether it is all black and white with much of both, as a QR code or a bar code. */
function isBlackOnWhite({ data }: Raster): boolean {
  let [black, white] = [0, 0];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i]! < 70 && data[i + 1]! < 70 && data[i + 2]! < 70) black += 1;
    else if (data[i]! > 225 && data[i + 1]! > 225 && data[i + 2]! > 225) white += 1;
  }
  const all = data.length / 4;
  return black > all * 0.2 && white > all * 0.2 && black + white > all * 0.8;
}

/** The most a grey drawn from black ink strays from grey, which no eye takes for a colour. */
const TINT = 14;
const TINTED_SHARE = 0.001;
/** Near white it strays less, and hardly to the warm side, so a pale ground such as beige is told from it. */
const PALE = { from: 225, tint: 7, warmth: 3, share: 0.01 };

/** In pure greys when it is black and white, since black ink alone is drawn with a cast of its own. */
function untinted(picture: Raster): Raster {
  const { data } = picture;
  let [coloured, pale] = [0, 0];
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    const [least, most] = [Math.min(r, g, b), Math.max(r, g, b)];
    if (most - least > TINT) coloured += 1;
    else if (least >= PALE.from && (most - least > PALE.tint || r - b > PALE.warmth)) pale += 1;
  }
  const all = data.length / 4;
  if (coloured > all * TINTED_SHARE || pale > all * PALE.share) return picture;
  const out = new Uint8ClampedArray(data);
  for (let i = 0; i < out.length; i += 4) out[i] = out[i + 1] = out[i + 2] = Math.round(0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!);
  return { width: picture.width, height: picture.height, data: out };
}

/** Whether nothing but one colour is there. */
const isBlank = ({ data }: Raster): boolean => {
  for (let i = 4; i < data.length; i += 1) if (Math.abs(data[i]! - data[i % 4]!) > 6) return false;
  return true;
};

/** A page is looked at in so many squares across and down, as the grain of paper is no picture. */
const SQUARES = [60, 84] as const;
/** The most the squares of plain paper stray from each other in any colour, which a photograph does four times as much. */
const PLAIN = 12;

/** The mean colour of each of so many squares across and down, three numbers for each. */
export function squaresOf({ data, width, height }: Raster, across: number, down: number): Float64Array {
  const sums = new Float64Array(across * down * 3);
  const counts = new Float64Array(across * down);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = Math.floor((y * down) / height) * across + Math.floor((x * across) / width);
      counts[at]! += 1;
      for (let c = 0; c < 3; c += 1) sums[at * 3 + c]! += data[(y * width + x) * 4 + c]!;
    }
  }
  return sums.map((sum, i) => sum / counts[Math.floor(i / 3)]!);
}

/** Whether a page is of nearly one colour from edge to edge, as the papers of a binding are. */
export function isPlainPaper(page: Raster, box: Box): boolean {
  const shown = cropped(page, box);
  const [across, down] = [Math.min(SQUARES[0], shown.width), Math.min(SQUARES[1], shown.height)];
  if (!across || !down) return true;
  const squares = squaresOf(shown, across, down);
  return [0, 1, 2].every((c) => {
    const means = Array.from({ length: across * down }, (_, i) => squares[i * 3 + c]!);
    const mean = means.reduce((sum, one) => sum + one, 0) / means.length;
    return Math.sqrt(means.reduce((sum, one) => sum + (one - mean) ** 2, 0) / means.length) < PLAIN;
  });
}

/** How light all but the darkest of a pale picture is, to white, and how much that darkest is of it. */
const LIGHT = 0.8;
const DARKEST = 0.01;
/** With more than this of what is on it dark, it is a drawing of thin dark lines. */
const STROKES = 0.1;
/** What is lighter than this is paper with nothing on it. */
const BLANK = 0.985;

const lightAt = (data: Raster["data"], i: number): number => 0.3 * data[i * 4]! + 0.59 * data[i * 4 + 1]! + 0.11 * data[i * 4 + 2]!;

/** Whether what a box shows is pale all over, as a picture printed as a ground is, and is there at all. */
export function isPale(page: Raster, box: Box): boolean {
  const { dark, seen } = tonesIn(page, box);
  return seen > DARKEST && dark <= DARKEST && dark <= STROKES * seen;
}

/** A page with paper over the letters that start at these places on their lines, as large as this. */
export function lettersCovered(page: Raster, spots: { x: number; y: number }[], size: number, scale: number): Raster {
  const out = { width: page.width, height: page.height, data: page.data.slice() };
  for (const { x, y } of spots) {
    const box = inRaster(page, scaled({ x0: x - 0.3 * size, y0: y - 1.3 * size, x1: x + 1.3 * size, y1: y + 0.5 * size }, scale));
    for (let row = box.y0; row < box.y1; row += 1) out.data.fill(255, (row * page.width + box.x0) * 4, (row * page.width + box.x1) * 4);
  }
  return out;
}

/** A drawing on a page takes at least so much of it, and leaves so much of its paper blank. */
const DRAWN = [0.15, 0.5] as const;
/** Whether a pale picture is drawn on paper, as a figure is, and is no ground that covers it. */
export function isDrawnPale(page: Raster, box: Box): boolean {
  const { dark, seen } = tonesIn(page, box);
  return dark <= DARKEST && seen >= DRAWN[0] && seen <= DRAWN[1];
}

/** The shares of a box that are dark, and that are no blank paper. */
function tonesIn(page: Raster, box: Box): { dark: number; seen: number } {
  const { data, width, height } = cropped(page, box);
  const count = width * height;
  let [dark, seen] = [0, 0];
  for (let i = 0; i < count; i += 1) {
    const light = lightAt(data, i);
    if (light < LIGHT * 255) dark += 1;
    if (light < BLANK * 255) seen += 1;
  }
  return count ? { dark: dark / count, seen: seen / count } : { dark: 0, seen: 0 };
}

/** A photograph has at least so many tones besides that of its ground, each in so much of the rest, and most of the rest passes from one into the next. */
const TONES = 8;
const TONE_SHARE = 0.015;
const SOFT = 0.4;
/** What is not ground must be this much of it. */
const SHOWN = 0.05;
/** How many levels of light make one tone, and how many two points beside each other may differ by in what is no edge. */
const LEVELS = 8;
const STEP = 16;

/** Whether the light of a box is even, or passes evenly from one side to another, as that of paper and of a tint do. */
function isEven({ data, width, height }: Raster): boolean {
  const [across, down] = [Math.min(SQUARES[0], width), Math.min(SQUARES[1], height)];
  const squares = squaresOf({ data, width, height }, across, down);
  const light = Array.from({ length: across * down }, (_, i) => (squares[i * 3]! + squares[i * 3 + 1]! + squares[i * 3 + 2]!) / 3);
  const [midX, midY] = [(across - 1) / 2, (down - 1) / 2];
  const mean = light.reduce((sum, one) => sum + one, 0) / light.length;
  // How much it gains by each square to the right and down.
  const slope = (offset: (i: number) => number): number => light.reduce((sum, one, i) => sum + one * offset(i), 0) / (light.reduce((sum, _, i) => sum + offset(i) ** 2, 0) || 1);
  const [x, y] = [(i: number): number => (i % across) - midX, (i: number): number => Math.floor(i / across) - midY];
  const [right, below] = [slope(x), slope(y)];
  return Math.sqrt(light.reduce((sum, one, i) => sum + (one - mean - right * x(i) - below * y(i)) ** 2, 0) / light.length) < PLAIN;
}

/** Whether what a box shows has the many soft tones of a photograph, in colour or grey, which a pattern, a tint or a drawing in lines has not. */
export function isPhotograph(page: Raster, box: Box): boolean {
  const shown = cropped(page, box);
  const { data, width, height } = shown;
  if (!width || !height || isEven(shown)) return false;
  const light = new Float32Array(width * height);
  for (let i = 0; i < light.length; i += 1) light[i] = lightAt(data, i);
  const toneOf = (value: number): number => Math.floor(value / LEVELS);
  const tones = new Array<number>(256 / LEVELS).fill(0);
  for (const value of light) tones[toneOf(value)]! += 1;
  const ground = tones.indexOf(Math.max(...tones));
  const rest = light.length - tones[ground]!;
  if (rest <= SHOWN * light.length) return false;
  let soft = 0;
  light.forEach((value, i) => {
    if (toneOf(value) === ground || (i + 1) % width === 0 || i + width >= light.length) return;
    const step = Math.max(Math.abs(value - light[i + 1]!), Math.abs(value - light[i + width]!));
    if (step >= 1 && step <= STEP) soft += 1;
  });
  return soft >= SOFT * rest && tones.filter((count, tone) => tone !== ground && count > TONE_SHARE * rest).length >= TONES;
}

/** Draws a page once for all that is cut out of it at one scale, and keeps one at a time, as each takes much memory. */
function drawer(pdf: PdfSource): (number: number, scale: number, without?: Without) => Promise<Raster> {
  let last: { key: string; raster?: Raster } = { key: "" };
  return async (number, scale, without) => {
    const key = `${number}@${scale}@${without}`;
    if (last.key !== key) last = { key };
    return (last.raster ??= await (without ? pdf.renderWithout!(number, scale, without) : pdf.render(number, scale)));
  };
}

export type Without = Parameters<NonNullable<PdfSource["renderWithout"]>>[2];

/** All but a picture have words in them, and a page goes in with all the paper its box has. */
type Kind = "picture" | "labelled" | "table" | "page";
const BOXES: Record<Kind, ImageBox> = { picture: IMAGE_BOX, labelled: WORDS_BOX, table: WORDS_BOX, page: IMAGE_BOX };

export interface Cut {
  /** A JPEG, null when nothing is printed there. */
  data: Uint8Array | null;
  /** The size in pixels the PDF has the picture in, when that is too few. */
  low: string | null;
  /** Whether it is a QR code. */
  isCode?: boolean;
  code?: string;
  /** Whether it was put upright, and so is as wide as its box is high. */
  isTurned?: boolean;
}

/** What was read of the pictures on a book's pages, as reading a page takes long, without the outlines that only reading the book asks for. */
const pages = new WeakMap<IdmlBook, Map<number, Promise<PdfPictures>>>();
export async function picturesOn(book: IdmlBook, pdf: PdfSource, number: number): Promise<PdfPictures | undefined> {
  return book.cleared.get(number) ?? (pdf.pictures && remembered(pages, book, number, async () => ({ ...(await pdf.pictures!(number)), covers: undefined })));
}

/** What was cut out of a book, kept however often it is built, as that takes longest and no choice changes it. */
const cuts = new WeakMap<IdmlBook, Map<string, Promise<Cut>>>();

/** Cuts what is in a box, a picture unless `kind` tells otherwise, from the top left of the PDF's page, out of the page as it is drawn, or gives what was cut before. */
export function cutter(book: IdmlBook, pdf: PdfSource, processor: ImageProcessor): (number: number, box: Box, without?: Without, kind?: Kind, marks?: Box[]) => Promise<Cut> {
  const cut = pieceCutter(book, pdf, processor);
  return (number, box, without, kind, marks) => cut([{ number, box, marks }], without, kind);
}

/** The same for what may be on two pages, whose pieces go side by side. */
export function pieceCutter(book: IdmlBook, pdf: PdfSource, processor: ImageProcessor): (pieces: Piece[], without?: Without, kind?: Kind) => Promise<Cut> {
  const cut = pageCutter(book, pdf, processor);
  return (pieces, without, kind = "picture") => remembered(cuts, book, [...pieces.flatMap(({ number, box, marks = [] }) => [number, ...[box, ...marks].flatMap(({ x0, y0, x1, y1 }) => [x0, y0, x1, y1]), ";"]), without, kind].join(), () => cut(pieces, without, kind));
}

/** So many of the letters in a picture, and so much of them all, lying on one side tell that the whole of it does. */
const LYING_LEAST = 20;
const LYING_SHARE = 0.9;
/** A raster is told for a photograph at this many pixels to the point. */
const LOOK_SCALE = 1;

/** Turned by a quarter, so that what is at its left or its right comes to the top. */
export function quarterTurned({ data, width, height }: Raster, top: "left" | "right"): Raster {
  const out = new Uint32Array(width * height);
  const from = new Uint32Array(data.buffer, data.byteOffset, width * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) out[top === "left" ? x * height + height - 1 - y : (width - 1 - x) * height + y] = from[y * width + x]!;
  return { data: new Uint8ClampedArray(out.buffer), width: height, height: width };
}

/** The letters of the running heads on the spread of a page. */
function headsAt({ layout, leftOut }: IdmlBook, page: number): string[] {
  const ofSpread = new Set(layout.pages.filter(({ spread }) => spread === layout.pages[page]!.spread).map(({ label }) => label));
  return leftOut.flatMap(({ reason, page: on, text }) => (reason === "running-head" && on !== null && ofSpread.has(on) ? [lettersOf(text)] : []));
}

/** Which way the letters in a box of a page lie, less the running heads over it, by the glyphs and not by how their lines go, as a column of Chinese has them upright. */
function lyingIn({ items, view }: PdfPage, box: Box, heads: string[]): { all: number; left: number; right: number } {
  const found = { all: 0, left: 0, right: 0 };
  for (const { str, transform } of items) {
    const [a, b, , , e, f] = transform as [number, number, number, number, number, number];
    if (!holds(box, e - view[0]!, view[3]! - f)) continue;
    const letters = lettersOf(str);
    if (heads.some((head) => head.includes(letters))) continue;
    const { length } = letters;
    found.all += length;
    if (Math.abs(b) > Math.abs(a)) found[b > 0 ? "left" : "right"] += length;
  }
  return found;
}

/** The pages with a picture that may lie on its side, which is shown as printed for want of being sure. */
const lying = new WeakMap<IdmlBook, Set<number>>();
export function lyingItems(book: IdmlBook): ReportItem[] {
  const pages = [...(lying.get(book) ?? [])].sort((a, b) => a - b);
  return pages.length ? [{ level: "yellow", code: "picture-lying", message: `有 ${pages.length} 頁的圖可能是側放的，但未能確定方向，已按印刷放入 EPUB，請核對；如需要，請自行轉正`, detail: pages.map((number) => `PDF 第 ${number} 頁`).join("\n"), pages }] : [];
}

/** How far the ink of a line may reach beyond its middle, in points, and where it runs over an image, whose own edge may be beside it. */
const [AROUND, AROUND_OVER] = [1, 0.5];
/** A line of the page that is as long as this share of it parts the text from its edge. */
const RUNS = 0.6;
/** The lines of a page that others have at the same place, but for those of an image: one that runs on past every image it is on, or as far as `trim`, the page itself, is of the page. */
function linesOf({ running }: IdmlBook, found: PdfPictures | null | undefined, view: number[], trim: Box): Box[] {
  const images = (found?.images ?? []).map((one) => fromPdf(one, view));
  const [own, others] = [(found?.rules ?? []).filter((one) => isRunningLine(running, one)), (found?.rules ?? []).filter((one) => isThin(one) && !isRunningLine(running, one)).map((one) => fromPdf(one, view))];
  // A shorter one that ends at another line, as the side of a table or a frame does, is of what those draw.
  const isSide = (line: Box): boolean => others.some((other) => isAcross(other) !== isAcross(line) && isBeside(other, line, AROUND)
    && (isAcross(line) ? Math.min(Math.abs(other.x0 - line.x0), Math.abs(other.x1 - line.x1)) : Math.min(Math.abs(other.y0 - line.y0), Math.abs(other.y1 - line.y1))) <= HAIR);
  const lines = own.flatMap((one) => {
    const line = fromPdf(one, view);
    if (!running.has(spotOf(one)) && isSide(line)) return [];
    const over = images.filter((image) => overlap(image, grown(line, AROUND)) > 0);
    const isPast = (side: "x" | "y", image: Box): boolean => line[`${side}0`] < Math.max(image[`${side}0`] - AROUND, trim[`${side}0`] + AROUND) && line[`${side}1`] > Math.min(image[`${side}1`] + AROUND, trim[`${side}1`] - AROUND);
    // A picture over it may have it drawn in pieces.
    const [way, other] = isAcross(line) ? ["x", "y"] as const : ["y", "x"] as const;
    const all = own.map((piece) => fromPdf(piece, view)).filter((piece) => isAcross(piece) === isAcross(line) && Math.abs(piece[`${other}0`] - line[`${other}0`]) <= HAIR).reduce(around, line);
    const isLong = all[`${way}1`] - all[`${way}0`] >= RUNS * (trim[`${way}1`] - trim[`${way}0`]);
    /** Whether one most of the page long goes through a picture, be it from edge to edge of that. */
    const isThrough = (image: Box): boolean => isLong && line[`${other}0`] > image[`${other}0`] + THIN_MARK && line[`${other}1`] < image[`${other}1`] - THIN_MARK
      && all[`${way}0`] <= image[`${way}0`] + AROUND && all[`${way}1`] >= image[`${way}1`] - AROUND;
    const runsOn = over.every((image) => isPast(way, image) || isThrough(image));
    return runsOn ? [grown(line, over.length ? AROUND_OVER : AROUND)] : [];
  });
  // Nothing of a picture is between two that run side by side.
  return lines.map((line) => lines.filter((other) => isAlongside(line, other)).reduce(around, line));
}
/** Whether two lines run side by side with less between them than a line is thick. */
function isAlongside(a: Box, b: Box): boolean {
  const alike = (from: number, to: number): boolean => Math.abs(from - to) <= AROUND;
  return isBeside(a, b, AROUND) && ((alike(a.y0, b.y0) && alike(a.y1, b.y1)) || (alike(a.x0, b.x0) && alike(a.x1, b.x1)));
}
/** Every pixel that a box reaches into. */
const inPixels = (box: Box, scale: number): Box => {
  const { x0, y0, x1, y1 } = scaled(box, scale);
  return { x0: Math.floor(x0), y0: Math.floor(y0), x1: Math.ceil(x1), y1: Math.ceil(y1) };
};

/** What is on either side of a mark is one ground where no channel of it differs by more. */
const ONE_GROUND = 12;
/** A line with the room around it is no thicker, in points. */
const THIN_MARK = 4;
/** The pixels of a mark by the lines across its shorter side, each of which goes from the ground on one side of it to that on the other. */
function acrossMark({ data, width, height }: Raster, box: Box): Box & { from: number; to: number; low: number; high: number; at: (along: number, across: number) => number; isFar: (one: number, other: number) => boolean } {
  const [x0, y0, x1, y1] = [Math.max(1, Math.floor(box.x0)), Math.max(1, Math.floor(box.y0)), Math.min(width - 2, Math.ceil(box.x1)), Math.min(height - 2, Math.ceil(box.y1))];
  const isUp = y1 - y0 > x1 - x0;
  const at = (along: number, across: number): number => (isUp ? along * width + across : across * width + along) * 4;
  const [from, to, low, high] = isUp ? [y0, y1, x0 - 1, x1 + 1] : [x0, x1, y0 - 1, y1 + 1];
  return { x0, y0, x1, y1, from, to, low, high, at, isFar: (one, other) => [0, 1, 2].some((c) => Math.abs(data[one + c]! - data[other + c]!) > ONE_GROUND) };
}
/** Covers a mark on a page with the ground beside it: line by line across its shorter side where both ends of a line are on one ground, and then, but for a `thin` one, whatever stands free within it, as a letter beside a drawing does. Set on the raster. */
export function coverUp(raster: Raster, box: Box, thin = 0): void {
  const { data, width } = raster;
  const { x0, y0, x1, y1, from, to, low, high, at, isFar } = acrossMark(raster, box);
  let ground = -1;
  for (let along = from; along <= to; along += 1) {
    const first = at(along, low);
    if (isFar(first, at(along, high))) continue;
    for (let across = low + 1; across < high; across += 1) data.copyWithin(at(along, across), first, first + 4);
    if (ground < 0 || data[first]! > data[ground]!) ground = first;
  }
  if (ground < 0 || Math.min(x1 - x0, y1 - y0) <= thin) return;
  const seen = new Set<number>();
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
    if (seen.has(y * width + x) || !isFar((y * width + x) * 4, ground)) continue;
    const piece = [y * width + x];
    seen.add(piece[0]!);
    let isFree = true;
    for (const own of piece) {
      const [left, top] = [own % width, Math.floor(own / width)];
      if (left <= x0 || left >= x1 || top <= y0 || top >= y1) { isFree = false; continue; }
      for (const next of [own - 1, own + 1, own - width, own + width]) {
        if (seen.has(next) || !isFar(next * 4, ground)) continue;
        seen.add(next);
        piece.push(next);
      }
    }
    if (isFree) for (const own of piece) data.copyWithin(own * 4, ground, ground + 4);
  }
}

/** Whether a line of the page is drawn over what a picture has there: most of where its two sides are alike, what is between them is not. */
export function isSeenOver(raster: Raster, box: Box): boolean {
  const { from, to, low, high, at, isFar } = acrossMark(raster, box);
  let [alike, seen] = [0, 0];
  for (let along = from; along <= to; along += 1) {
    if (isFar(at(along, low), at(along, high))) continue;
    alike += 1;
    for (let across = low + 1; across < high; across += 1) if (isFar(at(along, low), at(along, across))) { seen += 1; break; }
  }
  return seen > alike / 2;
}

function pageCutter(book: IdmlBook, pdf: PdfSource, processor: ImageProcessor): (pieces: Piece[], without?: Without, kind?: Kind) => Promise<Cut> {
  const { print, layout } = book;
  const draw = drawer(pdf);
  /** The page as trimmed, both of a spread, in pixels. */
  const { width: across, height: down } = usualSize(layout.pages);
  const trimOf = (number: number, scale: number): Box =>
    scaled(print.filter((one) => one.number === number).map(({ left, top }) => shifted({ x0: 0, y0: 0, x1: across, y1: down }, left, top)).reduce(around), scale);
  let last: { number: number; page: Promise<PdfPage> } | undefined;
  /** Which side of a picture that lies on it is its top. */
  const topOf = async (pieces: Piece[], kind: Kind): Promise<"left" | "right" | null> => {
    const [piece, ...more] = pieces;
    if (!piece || more.length || kind === "page") return null;
    const { number, box } = piece;
    // Only those in the book know where they were set anew.
    const turn = [...book.pictures.values(), ...layout.graphics].find((one) => one.turn && PIXELS.test(one.file) && one.pages.some((page) => {
      const printed = print[page + book.match.offset];
      return printed?.number === number && likeness(one.reset?.box ?? shifted(boxOn(layout, one, page), printed.left, printed.top), box) >= ALIKE;
    }))?.turn;
    if (!turn && print.filter((one) => one.number === number).every(({ hasTurned }) => hasTurned === false)) return null;
    // One at a time, as the text of a page takes much memory.
    if (last?.number !== number) last = { number, page: pdf.page(number) };
    const heads = print.flatMap((one, at) => (one.number === number && layout.pages[at - book.match.offset] ? headsAt(book, at - book.match.offset) : []));
    const letters = lyingIn(await last.page, box, heads);
    const side = letters.left >= letters.right ? "left" : "right";
    const isLying = letters.all > 0 && letters[side] >= LYING_SHARE * letters.all;
    if (isLying && letters.all >= LYING_LEAST) return side;
    // A photograph is turned to put it upright, as the camera was held on its side.
    const isPlaced = !!turn && !isPhotograph(await draw(number, LOOK_SCALE), scaled(box, LOOK_SCALE));
    if (isPlaced && (!letters.all || (isLying && turn === side))) return turn;
    if (isPlaced || isLying) lying.set(book, (lying.get(book) ?? new Set()).add(number));
    return null;
  };
  return async (pieces, without, kind = "picture") => {
    const { number, box } = pieces[0]!;
    const [width, height] = [pieces.reduce((sum, one) => sum + one.box.x1 - one.box.x0, 0), Math.max(...pieces.map((one) => one.box.y1 - one.box.y0))];
    const top = await topOf(pieces, kind);
    const found = await picturesOn(book, pdf, number);
    /** The lines of the page of each piece. */
    const running = await Promise.all(pieces.map(async (one) => linesOf(book, await picturesOn(book, pdf, one.number), printedPage(print, one.number).view, trimOf(one.number, 1))));
    // The halves of a picture may be stored apart, one coarser than the other.
    const each = await Promise.all(pieces.map(async (one) => resolution(await picturesOn(book, pdf, one.number), printedPage(print, one.number).view, one.box)));
    const known = each.filter((one) => one !== null);
    const measured = known.length && (kind === "picture" || kind === "labelled") ? { main: Math.min(...known.map(({ main }) => main)), finest: Math.min(...known.map(({ finest }) => finest)) } : null;
    // Words are as sharp as they are drawn, whatever picture is under them.
    const own = kind === "picture" ? measured : null;
    const isDrawn = own === null && kind !== "page" && !!found?.sizes;
    const extra = isDrawn ? 2 * (MARGIN + STROKE) : 0;
    const most = BOXES[kind];
    const scaleOf = (wide: number, high: number): number => Math.min(SCALE_MAX, most.maxWidth / (wide + extra), most.maxHeight / (high + extra), Math.max(SCALE_MIN, own?.finest ?? Infinity));
    const fit = (wide: number, high: number): number => (top ? scaleOf(high, wide) : scaleOf(wide, high));
    const scale = fit(width, height);
    const drawnAt = async (by: number): Promise<Raster> => {
      if (pieces.length === 1) {
        const at = scaled(box, by);
        // A line under the ground of the page is not seen, and covering it would cut through what is drawn there.
        const isOver = (page: Raster, mark: Box): boolean => Math.min(mark.x1 - mark.x0, mark.y1 - mark.y0) > THIN_MARK || isSeenOver(page, scaled(mark, by));
        const drawn = await draw(number, by, without);
        const marks = (kind === "page" ? pieces[0]!.marks ?? [] : kind === "table" ? [] : running[0]!).filter((mark) => isOver(drawn, mark));
        // The lines of a form may be at one place on many pages, and are its own.
        // The page is kept as it is for what else is cut out of it. The size of an `ImageData` is not its own to be spread.
        const page = marks.length ? { width: drawn.width, height: drawn.height, data: drawn.data.slice() } : drawn;
        for (const mark of marks) coverUp(page, scaled(mark, by), THIN_MARK * by);
        if (kind === "page") return cropped(page, at);
        return (isDrawn ? drawingIn : pictureIn)(page, at, trimOf(number, by), by, running[0]!.map((one) => inPixels(one, by)));
      }
      const halves: Raster[] = [];
      const marks: Box[] = [];
      let left = 0;
      for (const [i, one] of pieces.entries()) {
        const at = scaled(one.box, by);
        // As many rows of each, however their pages lie.
        const y0 = Math.round(at.y0);
        const page = await draw(one.number, by, without);
        const half = cropped(page, { ...at, y0, y1: y0 + Math.floor(height * by) });
        marks.push(...marksIn(page, { ...at, y0 }, running[i]!.map((line) => inPixels(line, by))).map((line) => shifted(clipped(line, { x0: 0, y0: 0, x1: half.width, y1: half.height }), left, 0)));
        halves.push(half);
        left += half.width;
      }
      return tightened(sideBySide(halves), marks);
    };
    let picture = await drawnAt(scale);
    // Without the paper around, what is left may be drawn finer.
    const finer = own && picture.data.length ? fit(picture.width / scale, picture.height / scale) : 0;
    if (finer > scale * FINER) picture = await drawnAt(finer);
    if (!picture.data.length || isBlank(picture)) return { data: null, low: null };
    if (top) picture = quarterTurned(picture, top);
    // The grounds of a table may sort it by colours as faint as the cast of black ink.
    const { data } = await processor.toSrgbJpeg(await encodePng(kind === "table" ? picture : untinted(picture)));
    const isLow = measured !== null && (measured.main < SCALE_LOW || Math.max(width, height) * measured.main < EDGE_LOW);
    const code = kind === "picture" && isCode(picture) ? { isCode: true, code: (await codeText(picture)) ?? undefined } : {};
    return { data, low: isLow ? `${Math.round(width * measured.main)} × ${Math.round(height * measured.main)}` : null, ...code, ...(top && { isTurned: true }) };
  };
}

/** Files that are pixels and nothing else. */
const PIXELS = /\.(?:psd|tiff?|jpe?g|png|bmp|gif)$/i;
/** The box of a picture and what is cut out of the page are the same when they are this alike. */
const ALIKE = 0.8;
/** What is drawn on a picture is of it when it sticks out no further than this, in points, as the edge of a line around it does; the sign of a title may stick out by little more. */
const OUT = 0.8;

/** A part of a picture on one page of the PDF, from the top left of that. */
export interface Piece {
  number: number;
  box: Box;
  /** What of the book is on the page, as its folio, which a picture of the whole goes without. */
  marks?: Box[];
}

/** Where the PDF has a picture, which it may have in halves on two pages, from left to right. */
export function piecesOf({ layout, print, match }: IdmlBook, graphic: Graphic): Piece[] {
  if (graphic.reset) return [{ number: graphic.reset.number, box: graphic.reset.box }];
  const out: Piece[] = [];
  for (const on of [...graphic.pages].sort((a, b) => layout.pages[a]!.left - layout.pages[b]!.left)) {
    const { width, height } = layout.pages[on]!;
    const printed = print[on + match.offset]!;
    const seen = clipped(boxOn(layout, graphic, on), { x0: 0, y0: 0, x1: width, y1: height });
    const piece = { number: printed.number, box: shifted(seen, printed.left, printed.top) };
    const last = out.at(-1);
    if (last?.number === piece.number) last.box = around(last.box, piece.box);
    else out.push(piece);
  }
  return out;
}

/** Puts rasters side by side, all as high as the first. */
function sideBySide(rasters: Raster[]): Raster {
  const [width, height] = [rasters.reduce((sum, one) => sum + one.width, 0), rasters[0]!.height];
  const out = new Uint8ClampedArray(width * height * 4);
  let left = 0;
  for (const one of rasters) {
    for (let y = 0; y < Math.min(height, one.height); y += 1) out.set(one.data.subarray(y * one.width * 4, (y + 1) * one.width * 4), (y * width + left) * 4);
    left += one.width;
  }
  return { data: out, width, height };
}

/** The `at`th picture of the book, counted from 1, as a file of the EPUB. */
export function pictureFile(at: number, data: Uint8Array, alt = ""): ImageRef {
  const id = `image_${String(at).padStart(3, "0")}`;
  return { id, href: `Images/${id}.jpg`, data, mediaType: "image/jpeg", alt };
}

/** A page without its text, where the PDF can be drawn so. */
export const withoutText = (pdf: PdfSource, number: number, scale: number): Promise<Raster> => (pdf.renderWithout ? pdf.renderWithout(number, scale, "text") : pdf.render(number, scale));

/** How wide a letter of a page is, by how far the next or the last of its line stands from it; print tells only where it begins. */
function widthAt({ x, y }: PrintedPage, at: number): number {
  const apart = [at, at - 1].flatMap((i) => (x[i + 1] !== undefined && x[i] !== undefined && Math.abs(y[i + 1]! - y[i]!) < OUT ? [x[i + 1]! - x[i]!] : []));
  return apart.find((own) => own > 0) ?? 0;
}

export interface Captured {
  images: Map<string, ImageRef>;
  /** The pictures that are blank in print, those that are coarse, with their sizes, and those that have letters of the text in them. */
  flaws: Map<string, { number: number; isBlank?: boolean; size?: string; isLettered?: boolean }>;
}

/** The books all of whose pictures were cut out before, which `onPicture` does not tell of again. */
const allCut = new WeakSet<IdmlBook>();

/**
 * Cuts the pictures out of the PDF as it draws them, never the files inside it,
 * which may be cropped, masked, sliced or in the colours of print.
 */
export async function capturePictures(book: IdmlBook, pdf: PdfSource, processor: ImageProcessor, { onPicture, onDone }: { onPicture?: (at: number, total: number) => void; onDone?: (done: number) => void } = {}): Promise<Captured> {
  const images = new Map<string, ImageRef>();
  const flaws: Captured["flaws"] = new Map();
  const cut = pieceCutter(book, pdf, processor);
  const isHeadAlone = ({ page }: Graphic): boolean => headsAt(book, page).some((head) => head.includes(book.print[page + book.match.offset]!.letters));
  /** Whether words or signs of the text reach into a picture that is pixels alone, as a long dash does: "apart" where it can be drawn without them, "mixed" where print has them as one. */
  const besideText = async (graphic: Graphic): Promise<"apart" | "mixed" | null> => {
    // One set anew takes its page, with no words on it but the running head and the folio.
    if (graphic.reset) return pdf.renderWithout && PIXELS.test(graphic.file) && isHeadAlone(graphic) ? "apart" : null;
    const on = (page: number): Box => boxOn(book.layout, graphic, page);
    if (graphic.hasNames || !PIXELS.test(graphic.file) || !pdf.renderWithout || !graphic.pages.some((page) => book.layout.frames.some((frame) => frame.page === page && overlap(frame.box, on(page)) > 0))) return null;
    for (const page of graphic.pages) {
      const printed = book.print[page + book.match.offset];
      if (!printed) continue;
      const { number, view, left, top, x, y } = printed;
      const found = await picturesOn(book, pdf, number);
      // A mask that is drawn would be left out too, and what it shows with it.
      const own = shifted(on(page), left, top);
      if (!found) return null;
      if (found.hasDrawnMask) return x.some((at, i) => holds(own, Math.min(Math.max(at + left, own.x0 + OUT), at + widthAt(printed, i) + left), y[i]! + top, -OUT)) ? "mixed" : null;
      if ([...found.drawings, ...(found.rules ?? [])].map((one) => fromPdf(one, view)).some((one) => holds(own, one.x0, one.y0, OUT) && holds(own, one.x1, one.y1, OUT))) return null;
    }
    return "apart";
  };
  const isAgain = allCut.has(book);
  let at = 0;
  for (const [id, graphic] of [...book.pictures].sort(([, a], [, b]) => a.page - b.page)) {
    at += 1;
    if (!isAgain) onPicture?.(at, book.pictures.size);
    const page = book.print[graphic.page + book.match.offset]!;
    const beside = graphic.isUnderCaption ? "apart" : await besideText(graphic);
    const { data, low: size, isCode: isOne, code, isTurned } = await cut(piecesOf(book, graphic), beside === "apart" ? "all-but-images" : undefined, graphic.isLetter ? "page" : graphic.hasNames ? "labelled" : "picture");
    onDone?.(at);
    if (!data) {
      flaws.set(id, { number: page.number, isBlank: true });
      continue;
    }
    const isLettered = beside === "mixed";
    if (size || isLettered) flaws.set(id, { number: page.number, ...(size && { size }), ...(isLettered && { isLettered }) });
    images.set(id, { ...pictureFile(images.size + 1, data), ...(isOne && { isCode: true, code }), ...(isTurned && { isTurned }), ...(graphic.hasNames && { hasWords: true }) });
  }
  allCut.add(book);
  return { images, flaws };
}

/** Tells of what is wrong with the pictures that are to be in the book. */
export function flawItems(flaws: Captured["flaws"], shown: ReadonlyMap<string, unknown>): ReportItem[] {
  const own = [...flaws].flatMap(([id, flaw]) => (shown.has(id) ? [flaw] : []));
  const low = own.flatMap(({ number, size }) => (size ? [{ number, size }] : []));
  const lettered = own.flatMap(({ number, isLettered }) => (isLettered ? [number] : []));
  const failed = own.flatMap(({ number, isBlank }) => (isBlank ? [number] : []));
  const report: ReportItem[] = [];
  if (low.length) {
    report.push({
      level: "yellow", code: "picture-low-resolution", message: `有 ${low.length} 張圖片解像度偏低，放大會不清晰；如有原圖，請更換`,
      detail: low.map(({ number, size }) => `PDF 第 ${number} 頁：${size}`).join("\n"), pages: low.map(({ number }) => number),
    });
  }
  if (lettered.length) {
    report.push({ level: "yellow", code: "picture-beside-text", message: `有 ${lettered.length} 張圖片的邊緣可能帶有旁邊正文的字（PDF 把字和圖合成一層），請核對；如有原圖，請更換`, detail: lettered.map((number) => `PDF 第 ${number} 頁`).join("\n"), pages: lettered });
  }
  if (failed.length) {
    report.push({ level: "yellow", code: "picture-blank", message: `有 ${failed.length} 張圖片在 PDF 的位置是空白，沒有放入 EPUB，請核對`, detail: failed.map((number) => `PDF 第 ${number} 頁`).join("\n"), pages: failed });
  }
  return report;
}

/** The fewer of an image's pixels to the point across and down; it may lie turned on the page, which its shape tells. */
function density([across, down]: number[], width: number, height: number): number {
  const ways = [[across! / width, down! / height], [down! / width, across! / height]];
  const unevenness = ([a, b]: number[]): number => Math.abs(Math.log(a! / b!));
  return Math.min(...ways.sort((a, b) => unevenness(a) - unevenness(b))[0]!);
}

/** The finest of the pictures in a box takes at least this share of it to tell how it is drawn. */
const FINE_SHARE = 0.1;

/** The pixels to the point of the largest picture the PDF has there, and of the finest, as line art is over a wash; null for a drawing or when not known. */
function resolution(found: PdfPictures | undefined, view: number[], box: Box): { main: number; finest: number } | null {
  if (!found?.sizes) return null;
  const there = found.images.flatMap((image, i) => {
    const size = found.sizes![i];
    const own = fromPdf(image, view);
    const share = overlap(own, box);
    const whole = fromPdf(found.wholes?.[i] ?? image, view);
    return size && share > 0 ? [{ share, scale: density(size, whole.x1 - whole.x0, whole.y1 - whole.y0) }] : [];
  }).sort((a, b) => b.share - a.share);
  if (!there.length) return null;
  const main = there[0]!.scale;
  let share = 0;
  const finest = [...there].sort((a, b) => b.scale - a.scale).find((one) => (share += one.share) >= FINE_SHARE * areaOf(box));
  return { main, finest: Math.max(main, finest?.scale ?? 0) };
}
