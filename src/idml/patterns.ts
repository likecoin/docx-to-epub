import type { PdfSource, Raster } from "../tables/pdf.js";
import type { ReportItem } from "../types.js";
import { withoutText } from "./capture.js";
import type { Layout } from "./layout.js";
import { append, pagesOf } from "./lists.js";
import { letterBox, lettersOf, type PrintedPage } from "./print.js";
import { textOf } from "./stories.js";
import type { Box, StoryPara } from "./types.js";

/** Letters this small, in points, cannot be read in print. */
const TINY = 5;
/** Nor easily this small, or where there are so many, so that what is as faint is told of but stays. */
const NEARLY = { size: 7.5, many: 100 } as const;
/** What names them, printed as faint, is no larger than this. */
const NAMING = 10;
/** With fewer letters in print there is no pattern of them. */
const MANY = 200;
/** A frame over all its page comes this near to its edges, in points. */
const EDGE = 1;
/** Letters that run off a page are this near to its edge, in their own sizes. */
const OFF = 2;
/** Nearly the colour of what they stand on: no channel is further off, of 255. */
const FAINT = 64;
/** What makes no difference to the page was not seen at all, so how faint it is cannot be told. */
const SEEN = 4;
/** So many of the letters are to be faint. */
const MOST = 0.9;
/** Pixels to the point that show a stroke of such a letter in its own colour. */
const SCALE = 4;

interface Candidate {
  story: string;
  page: number;
  isWhole: boolean;
  size: number;
  /** Which letters of its page are its. */
  spots: number[];
}

export interface Patterns {
  /** The stories that print has as a pattern alone. */
  gone: { story: string; page: number }[];
  /** Those that may be, which stay. */
  unsure: { story: string; page: number }[];
}

/** How much the letters of a page differ from what they are printed on, each by the channel that differs most. */
function inkOf(page: PrintedPage, spots: number[], em: number, isVertical: boolean, [whole, bare]: [Raster, Raster]): number[] {
  const { width, height, data } = whole;
  const under = bare.data;
  return spots.map((i) => {
    const box = letterBox(page.left + page.x[i]!, page.top + page.y[i]!, em, isVertical);
    let most = 0;
    for (let y = Math.max(0, Math.floor(box.y0 * SCALE)); y < Math.min(height, box.y1 * SCALE); y += 1)
      for (let x = Math.max(0, Math.floor(box.x0 * SCALE)); x < Math.min(width, box.x1 * SCALE); x += 1)
        for (let at = (y * width + x) * 4, c = 0; c < 3; c += 1) most = Math.max(most, Math.abs(data[at + c]! - under[at + c]!));
    return most;
  });
}

/**
 * The stories printed as a pattern and not to be read: in letters too small for it, or running off every side of their page, and in either case
 * so faint that they hardly differ from their ground. Small print that is as dark as text, as of an imprint or under a table, is neither told nor touched.
 */
export async function patternsIn(stories: Map<string, StoryPara[]>, { layout, print, offset, upright }: { layout: Layout; print: PrintedPage[]; offset: number; upright: ReadonlySet<string> }, pdf: PdfSource): Promise<Patterns> {
  const out: Patterns = { gone: [], unsure: [] };
  const frames = new Map<string, Layout["frames"]>();
  for (const frame of layout.frames) append(frames, frame.story, frame);
  const isIn = ({ x, y }: PrintedPage, i: number, { x0, y0, x1, y1 }: Box): boolean => x[i]! >= x0 - 1 && x[i]! <= x1 + 1 && y[i]! >= y0 - 1 && y[i]! <= y1 + 1;

  const byPage = new Map<number, Candidate[]>();
  for (const [story, paragraphs] of stories) {
    const own = frames.get(story);
    const page = own?.[0]!.page;
    const printed = page === undefined ? undefined : print[page + offset];
    // A row of a table, or what holds a picture or a note, is never taken out.
    if (!own || page === undefined || !printed || own.some((one) => one.page !== page) || paragraphs.some(({ table, inlines }) => table !== null || inlines.some(({ kind }) => kind === "graphic" || kind === "note"))) continue;
    const sizes = paragraphs.filter((para) => lettersOf(textOf(para))).map(({ size }) => size ?? Infinity);
    if (!sizes.length) continue;
    const { width, height } = layout.pages[page]!;
    const size = Math.max(...sizes);
    const covers = own.some(({ box }) => box.x0 <= EDGE && box.y0 <= EDGE && box.x1 >= width - EDGE && box.y1 >= height - EDGE);
    if (!covers && size > NAMING) continue;
    const others = covers ? layout.frames.filter((one) => one.page === page && one.story !== story).map(({ box }) => box) : [];
    const spots = Array.from(printed.letters, (_, i) => i).filter((i) => own.some(({ box }) => isIn(printed, i, box)) && !others.some((box) => isIn(printed, i, box)));
    const near = OFF * size;
    const isWhole = covers && spots.length > 0 && spots.some((i) => printed.x[i]! <= near) && spots.some((i) => printed.x[i]! >= width - near) && spots.some((i) => printed.y[i]! <= near) && spots.some((i) => printed.y[i]! >= height - near);
    if (isWhole || size <= NAMING) append(byPage, page, { story, page, isWhole, size, spots });
  }

  for (const [page, all] of byPage) {
    const printed = print[page + offset]!;
    const isTiny = ({ isWhole, size }: Candidate): boolean => !isWhole && size <= TINY;
    const hasTiny = all.filter(isTiny).reduce((sum, { spots }) => sum + spots.length, 0) >= MANY;
    const main = all.filter((one) => (one.isWhole ? one.spots.length >= MANY : hasTiny && isTiny(one)));
    const small = all.filter((one) => !main.includes(one) && (one.isWhole || one.size <= NEARLY.size));
    const nearly = small.reduce((sum, { spots }) => sum + spots.length, 0) >= NEARLY.many ? small : [];
    if (!main.length && !nearly.length) continue;
    const drawn: [Raster, Raster] = [await pdf.render(printed.number, SCALE), await withoutText(pdf, printed.number, SCALE)];
    const isFaint = ({ story, size, spots }: Candidate): boolean | null => {
      const ink = inkOf(printed, spots, size, upright.has(story), drawn);
      const seen = ink.filter((one) => one >= SEEN);
      return seen.length < MOST * ink.length || !seen.length ? null : seen.filter((one) => one <= FAINT).length >= MOST * seen.length;
    };
    const told = main.map((one) => ({ one, faint: isFaint(one) }));
    const gone = told.filter(({ faint }) => faint).map(({ one }) => one);
    out.unsure.push(...told.filter(({ one, faint }) => faint === null || (!faint && one.isWhole)).map(({ one }) => one));
    if (gone.some(isTiny)) gone.push(...all.filter((one) => !main.includes(one) && isFaint(one)));
    out.gone.push(...gone);
    out.unsure.push(...nearly.filter((one) => !gone.includes(one) && isFaint(one)));
  }
  return out;
}

/** Tells of both by their pages. */
export function patternItems({ gone, unsure }: Patterns, lettersOfStory: ReadonlyMap<string, number>, numberOf: (page: number) => number | null): ReportItem[] {
  return ([
    ["pattern-left-out", gone, (count: number): string => `有 ${count} 字是底紋：字極小或鋪滿整頁，顏色又跟底色很接近，印刷時不是給人閱讀的，沒有放入 EPUB，請按頁碼核對`],
    ["pattern-unsure", unsure, (count: number): string => `有 ${count} 字可能是底紋，未能確定，仍保留在 EPUB，請按頁碼核對；如是底紋，請自行刪去`],
  ] as const).flatMap(([code, own, message]): ReportItem[] => {
    const counts = new Map<number, number>();
    for (const { story, page } of own) counts.set(page, (counts.get(page) ?? 0) + lettersOfStory.get(story)!);
    if (!counts.size) return [];
    const all = [...counts].flatMap(([page, count]) => { const number = numberOf(page); return number === null ? [] : [{ number, count }]; }).sort((a, b) => a.number - b.number);
    return [{ level: "yellow", code, message: message(all.reduce((sum, { count }) => sum + count, 0)), detail: all.map(({ number, count }) => `PDF 第 ${number} 頁：${count} 字`).join("\n"), pages: pagesOf(all.map(({ number }) => number)) }];
  });
}
