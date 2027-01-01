import type { PdfSource, Raster } from "../tables/pdf.js";
import { cropped, scaled, withoutText, type Piece } from "./capture.js";
import { grown, shifted } from "./layout.js";
import type { IdmlBook } from "./read.js";
import { remembered } from "./remember.js";
import { textOf } from "./stories.js";

/** The page beside another, and the two cut as one picture, the left one first. */
export interface Fold {
  page: number;
  /** Its page of the PDF, counted from 1. */
  number: number;
  pieces: Piece[];
}

/** Pages are side by side that lie this near to each other, in points. */
const BESIDE = 1;
/** Pixels to the point to look at the fold by, and how far from it, as a crop mark or the end of a ground may show right at the trim. */
const SCALE = 1;
const FROM_FOLD = 2;
/** The fold is told by squares this high and wide, over which the grain of a ground evens out, but for those at its ends. */
const [HIGH, WIDE] = [6, 4];
/** Down both sides of the fold the colours go up and down by so much, as those of a plain ground do not, */
const LIVELY = 4;
/** go together, as those of two drawings do not, and differ no more than this. */
const TOGETHER = 0.75;
const APART = 12;
/** The outer edges are cut this much within the trim. */
const CUT = 1.5;

/** The colours of the squares down a page, from so far across it, one channel after the other. */
function squaresDown({ data, width, height }: Raster, from: number): number[][] {
  const means = [0, 1, 2].map((): number[] => []);
  for (let top = HIGH; top + 2 * HIGH < height; top += HIGH) {
    for (const [c, own] of means.entries()) {
      let sum = 0;
      for (let y = top; y < top + HIGH; y += 1) for (let x = from; x < from + WIDE; x += 1) sum += data[(y * width + x) * 4 + c]!;
      own.push(sum / (HIGH * WIDE));
    }
  }
  return means;
}

/** Whether something drawn goes on from the one page to the other, as a pattern or a plain ground that both have does not tell. */
function goesOver(left: Raster, right: Raster): boolean {
  const least = FROM_FOLD + WIDE;
  if (left.width < least || right.width < least) return false;
  const sides = [squaresDown(left, left.width - least), squaresDown(right, FROM_FOLD)];
  const count = Math.min(...sides.map(([own]) => own!.length));
  if (!count) return false;
  const [one, other] = sides.map((side) => side.flatMap((all) => {
    const own = all.slice(0, count);
    const mean = own.reduce((sum, value) => sum + value, 0) / count;
    return own.map((value) => ({ value, off: value - mean }));
  })) as [{ value: number; off: number }[], { value: number; off: number }[]];
  const total = (of: (i: number) => number): number => one.reduce((sum, _, i) => sum + of(i), 0) / one.length;
  const [a, b] = [Math.sqrt(total((i) => one[i]!.off ** 2)), Math.sqrt(total((i) => other[i]!.off ** 2))];
  return Math.min(a, b) >= LIVELY && total((i) => one[i]!.off * other[i]!.off) >= TOGETHER * a * b && total((i) => Math.abs(one[i]!.value - other[i]!.value)) <= APART;
}

const folds = new WeakMap<IdmlBook, Map<string, Promise<Fold | null>>>();

/** The page that faces another and has one picture with it over the fold, and no words of its own; null where there is none. */
export const acrossFold = (book: IdmlBook, pdf: PdfSource, page: number): Promise<Fold | null> => remembered(folds, book, String(page), async () => {
  const { layout, print, match, paragraphs } = book;
  const own = layout.pages[page]!;
  const isBeside = (at: number): boolean => {
    const one = layout.pages[at];
    if (!one || one.spread !== own.spread || Math.abs(one.top - own.top) > BESIDE || Math.abs(one.height - own.height) > BESIDE) return false;
    return Math.min(Math.abs(one.left - own.left - own.width), Math.abs(own.left - one.left - one.width)) <= BESIDE;
  };
  const other = [page - 1, page + 1].find(isBeside);
  if (other === undefined) return null;
  const [here, there] = [print[page + match.offset], print[other + match.offset]];
  // Both halves of a sheet are seen as one already.
  if (!here || !there || here.number === there.number || there.letters || paragraphs.some((para) => para.page === other && !para.isPicture && textOf(para).trim())) return null;
  const halves = [{ at: page, printed: here }, { at: other, printed: there }].sort((a, b) => layout.pages[a.at]!.left - layout.pages[b.at]!.left).map(({ at, printed: { number, left, top } }) => {
    const { width, height } = layout.pages[at]!;
    return { number, trim: shifted({ x0: 0, y0: 0, x1: width, y1: height }, left, top) };
  });
  const rasters = await Promise.all(halves.map(async ({ number, trim }) => cropped(await withoutText(pdf, number, SCALE), scaled(trim, SCALE))));
  if (!goesOver(rasters[0]!, rasters[1]!)) return null;
  const pieces = halves.map(({ number, trim }, i): Piece => {
    const within = grown(trim, -CUT);
    return { number, box: i ? { ...within, x0: trim.x0 } : { ...within, x1: trim.x1 } };
  });
  return { page: other, number: there.number, pieces };
});
