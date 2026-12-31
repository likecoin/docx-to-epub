import type { PdfCover, PdfPictures } from "../tables/pdf.js";
import type { ReportItem } from "../types.js";
import { clipped, likeness, onTrimmed, type Layout } from "./layout.js";
import { PROBE_MIN, letterBox, lettersOf, ownersOf, type PrintedPage } from "./print.js";
import type { BookPara } from "./read.js";
import { textOf } from "./stories.js";
import { append } from "./lists.js";
import { told } from "./structure.js";

/** A shape of the file is the one that print has where they are this alike. */
const ALIKE = 0.8;
/** How far within a letter the points are that have to be covered, as a share of it. */
const [INSET, MIDDLE] = [0.2, 0.5];
/** With more of its letters in sight, a paragraph is only touched by what lies over it. */
const MOSTLY = 0.5;
/** A letter drawn again is this near to itself, in points. */
const SAME = 0.5;

/** Whether a point is within outlines, by how often they go around it or, `isEvenOdd`, how many do. */
export function isInside({ outlines, isEvenOdd, box: [x0, y0, x1, y1] }: PdfCover, x: number, y: number): boolean {
  if (x < x0! || x > x1! || y < y0! || y > y1!) return false;
  let [turns, crossings] = [0, 0];
  for (const line of outlines) {
    for (let i = 0; i < line.length; i += 2) {
      const [ax, ay, bx, by] = [line[i]!, line[i + 1]!, line[(i + 2) % line.length]!, line[(i + 3) % line.length]!];
      if (ay > y === by > y || x >= ax + ((y - ay) / (by - ay)) * (bx - ax)) continue;
      crossings += 1;
      turns += by > ay ? 1 : -1;
    }
  }
  return isEvenOdd ? crossings % 2 === 1 : turns !== 0;
}

export interface Covered {
  /** The paragraphs that print has under a solid shape, all of each. */
  gone: BookPara[];
  /** Those that may be, which stay. */
  unsure: BookPara[];
  /** Whether a letter of a printed page is of one of `gone`. */
  isGone: (page: number, i: number) => boolean;
}

/**
 * The paragraphs that no reader of the print sees, as a shape in one solid colour was drawn over them. pdf.js does not tell what is printed over
 * other inks and so lets them show, which only the shape in the file does; where it has none there, that is not known.
 */
export function coveredIn(paragraphs: BookPara[], { print, layout, offset, upright }: { print: PrintedPage[]; layout: Layout; offset: number; upright: ReadonlySet<string> }, found: (PdfPictures | undefined)[]): Covered {
  const out: Covered = { gone: [], unsure: [], isGone: () => false };
  const on = (page: number): PdfPictures | undefined => print[page] && found[print[page]!.number - 1];
  if (!found.some((one) => one?.covers)) return out;
  const gone = new Map<number, Set<number>>();
  const owners = ownersOf(paragraphs, print);
  const known = new Map<BookPara, string>();
  const lettersIn = (para: BookPara): string => {
    const letters = known.get(para) ?? lettersOf(textOf(para));
    known.set(para, letters);
    return letters;
  };
  /** Of the frames of the file, those drawn first come first. */
  const drawnAt = new Map<string, number>();
  layout.frames.forEach(({ story }, i) => drawnAt.set(story, Math.min(drawnAt.get(story) ?? i, i)));
  const byPage = new Map<number, BookPara[]>();
  for (const para of paragraphs) append(byPage, para.place?.page ?? para.page + offset, para);
  for (const [page, all] of byPage) {
    const { covers, letters: drawn } = on(page) ?? {};
    const own = print[page];
    const size = layout.pages[page - offset];
    // Where the two count otherwise, which is drawn first is not known.
    if (!own?.before || !covers || own.drawn !== drawn || !size) continue;
    const owned = owners.get(page) ?? new Map<number, number>();
    /** When a letter is drawn, and drawn again over itself. */
    const timesOf = (i: number): number[] => [own.before![i]!, ...(own.again ?? []).filter((one) => Math.hypot(one.x - own.x[i]!, one.y - own.y[i]!) < SAME).map(({ before }) => before)];
    /** The shapes drawn over a letter after that time, each of which covers all of it. */
    const over = (i: number, time: number, em: number, isVertical: boolean): PdfCover[] => {
      const [x, y] = [own.x[i]!, own.y[i]!];
      const box = letterBox(x, y, em, isVertical);
      const pointAt = (across: number, down: number): [number, number] => [own.view[0]! + own.left + box.x0 + across * (box.x1 - box.x0), own.view[3]! - own.top - box.y0 - down * (box.y1 - box.y0)];
      const near = covers.filter((one) => one.under > time && isInside(one, ...pointAt(MIDDLE, MIDDLE)));
      if (!near.length) return near;
      const points = [INSET, MIDDLE, 1 - INSET].flatMap((across) => [INSET, MIDDLE, 1 - INSET].map((down) => pointAt(across, down)));
      return near.filter((one) => points.every(([px, py]) => isInside(one, px, py)));
    };
    const solid = new Map<PdfCover, boolean>();
    const isSolid = (cover: PdfCover): boolean => {
      const known = solid.get(cover) ?? isPlain(cover, own, size, [...layout.shapes.filter(({ isOutline }) => !isOutline), ...layout.papers].filter((one) => one.page === page - offset));
      solid.set(cover, known);
      return known;
    };
    const alike = new Map<string, BookPara[]>();
    for (const para of all) if (lettersIn(para)) append(alike, lettersIn(para), para);
    for (const [letters, paras] of alike) {
      const [{ size: em = 10, story }] = paras as [BookPara];
      const at = placesOf(own.letters, letters).map((from) => Array.from(letters, (_, i) => from + i)).filter((one) => one.every((i) => !owned.has(i) || lettersIn(paragraphs[owned.get(i)!]!) === letters));
      // One with numbers of notes among its letters is there all the same.
      const spots = at.length ? at : paras.flatMap((para) => [[...owned].flatMap(([i, one]) => (paragraphs[one] === para ? [i] : []))]).filter((one) => one.length);
      const found = spots.flatMap((spot): { spot: number[]; state: "gone" | "unsure" | "seen" }[] => timesOf(spot[0]!).map((_, nth) => {
        const shapes = spot.map((i) => over(i, timesOf(i)[nth] ?? Infinity, em ?? 10, upright.has(story)));
        const count = shapes.filter((one) => one.length).length;
        const isWhole = spot.length >= letters.length && shapes.every((one) => one.some(isSolid));
        return { spot, state: isWhole ? "gone" : count >= spot.length * MOSTLY ? "unsure" : "seen" };
      }));
      const under = found.filter(({ state }) => state === "gone");
      const isUnsure = found.some(({ state }) => state === "unsure");
      // As many stay as print shows, and of the same words those that the file draws first are the ones under the others.
      const spare = Math.min(under.length, paras.length - (found.length - under.length));
      const lowest = [...paras].sort((a, b) => (drawnAt.get(a.story) ?? 0) - (drawnAt.get(b.story) ?? 0)).slice(0, Math.max(0, spare));
      for (const para of lowest) (canGo(para) ? out.gone : out.unsure).push(para);
      if (isUnsure && letters.length >= PROBE_MIN) out.unsure.push(...paras.filter((para) => !lowest.includes(para)));
      if (lowest.some(canGo)) gone.set(page, new Set([...(gone.get(page) ?? []), ...under.filter(({ spot }) => !found.some((one) => one.spot === spot && one.state !== "gone")).flatMap(({ spot }) => spot)]));
    }
  }
  const placeOf = new Map(paragraphs.map((para, i) => [para, i]));
  for (const list of [out.gone, out.unsure]) list.sort((a, b) => a.page - b.page || placeOf.get(a)! - placeOf.get(b)!);
  out.isGone = (page, i): boolean => !!gone.get(page)?.has(i);
  return out;
}

/** A row of a table, or what holds a picture or a note, is never taken out. */
const canGo = (para: BookPara): boolean => para.table === null && !para.inlines.some(({ kind }) => kind === "graphic" || kind === "note");

/** Where some letters are among others, each apart from the next. */
function placesOf(all: string, letters: string): number[] {
  const out: number[] = [];
  for (let at = all.indexOf(letters); at >= 0; at = all.indexOf(letters, at + letters.length)) out.push(at);
  return out;
}

/** Whether the file has a shape where print has this one, and prints it over nothing that would show. */
function isPlain(cover: PdfCover, page: PrintedPage, { width, height }: { width: number; height: number }, shapes: Layout["papers"]): boolean {
  const box = clipped(onTrimmed(cover.box, page), { x0: 0, y0: 0, x1: width, y1: height });
  const same = shapes.filter((one) => likeness(one.box, box) >= ALIKE);
  return same.length > 0 && !same.some(({ overprints }) => overprints);
}

/** Tells of both, with all their text, as someone may want it back. */
export function coveredItems({ gone, unsure }: Pick<Covered, "gone" | "unsure">, numberOf: (page: number) => number | null): ReportItem[] {
  const line = (para: BookPara): { number: number | null; said: string } => ({ number: numberOf(para.page), said: `「${textOf(para).trim().replace(/\s+/g, " ")}」` });
  return [
    ...told("covered-left-out", `有 ${gone.length} 段文字在印刷時被不透明的色塊完全蓋住，讀者看不見，沒有放入 EPUB，請核對；如需要保留，請自行補回`, gone.map(line)),
    ...told("covered-unsure", `有 ${unsure.length} 段文字可能被色塊蓋住，未能確定印刷時是否看得見，仍保留在 EPUB，請核對`, unsure.map(line)),
  ];
}
