import type { PdfSource, Raster } from "../tables/pdf.js";
import { unspaced } from "../text/letters.js";
import type { ReportItem } from "../types.js";
import { boxOfRun, readPage } from "./blank-signs.js";
import { cropped, scaled } from "./capture.js";
import { pagesOf } from "./lists.js";
import type { PrintedPage, Run } from "./print.js";
import type { BookPara } from "./read.js";
import { textOf } from "./stories.js";
import type { LeftOut } from "./types.js";

// A PDF may have the code of a letter that its font has no strokes for, which nobody sees in print. Its text says nothing of it, so the page itself is looked at.
// Only a paragraph of a line of its own is left out so; one letter within a line may be there to be read, and its font at fault.

/** Longer ones are seldom of a font without them, and each page takes a while to draw. */
const LONGEST = 8;
/** Pixels to the point. */
const SCALE = 2;
/** Where no pixel is further from another than this in any colour, nothing is drawn. */
const SAME = 4;
/** More of them tell that it is the font which cannot be drawn here. */
const MOST = 3;

/** So few of the other words of its page are not drawn either, where the page can be drawn. */
const NOT_DRAWN = 0.1;

const isFlat = ({ data, width, height }: Raster): boolean => width > 0 && height > 0 && [0, 1, 2].every((c) => {
  let [least, most] = [255, 0];
  for (let i = c; i < width * height * 4; i += 4) {
    const level = data[i]!;
    if (level < least) least = level;
    if (level > most) most = level;
    if (most - least > SAME) return false;
  }
  return true;
});

/** Takes out the paragraphs whose letters print has only as codes, and tells of each. Where there are many, they stay and are told of. */
export async function dropBlankLines(paragraphs: BookPara[], pdf: PdfSource, { print, offset }: { print: PrintedPage[]; offset: number }, nameOf: (page: number) => string): Promise<{ leftOut: LeftOut[]; report: ReportItem[] }> {
  const likely = new Map<number, { para: BookPara; text: string }[]>();
  for (const para of paragraphs) {
    const text = unspaced(textOf(para));
    const number = print[para.place?.page ?? para.page + offset]?.number;
    if (number === undefined || !para.place || !text || [...text].length > LONGEST || para.table !== null || para.inlines.some(({ kind }) => kind !== "text" && kind !== "break")) continue;
    likely.set(number, [...(likely.get(number) ?? []), { para, text }]);
  }
  const blank: { para: BookPara; text: string; number: number }[] = [];
  for (const [number, own] of likely) {
    const { runs } = await readPage(pdf, number);
    const found = own.flatMap(({ para, text }) => {
      const [run, ...more] = runs.filter((one) => unspaced(one.text) === text);
      if (!run || more.length) return [];
      return [{ para, text, run }];
    });
    if (!found.length) continue;
    const page = await pdf.render(number, SCALE);
    const isBlank = (run: Run): boolean => isFlat(cropped(page, scaled(boxOfRun(run), SCALE)));
    const gone = found.filter(({ run }) => isBlank(run));
    if (!gone.length) continue;
    const others = runs.filter((one) => unspaced(one.text) && !found.some(({ run }) => run === one));
    // Where the others are not drawn either, it is the page that is not.
    if (others.length && others.filter(isBlank).length <= NOT_DRAWN * others.length) blank.push(...gone.map(({ para, text }) => ({ para, text, number })));
  }
  if (!blank.length) return { leftOut: [], report: [] };
  const isKept = blank.length > MOST;
  const item: ReportItem = {
    level: "yellow", code: isKept ? "lines-blank-kept" : "lines-blank",
    message: isKept ? `有 ${blank.length} 段文字在 PDF 有字碼，但頁面上看不見，未能確定原因，仍保留在 EPUB，請核對` : `有 ${blank.length} 段文字在 PDF 有字碼，但頁面上看不見，沒有放入 EPUB，請核對`,
    detail: blank.map(({ number, para }) => `PDF 第 ${number} 頁：${textOf(para).trim()}`).join("\n"), pages: pagesOf(blank.map(({ number }) => number)),
  };
  if (isKept) return { leftOut: [], report: [item] };
  for (const { para } of blank) {
    const at = paragraphs.indexOf(para);
    paragraphs.splice(at, 1);
    const next = paragraphs[at];
    if (para.startsPage && next?.story === para.story) next.startsPage = true;
    if (para.opensPage && next?.page === para.page) next.opensPage = true;
  }
  return { leftOut: blank.map(({ para }) => ({ reason: "no-glyph", text: textOf(para).trim(), page: nameOf(para.page) })), report: [item] };
}
