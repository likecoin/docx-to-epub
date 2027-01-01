import type { PdfSource } from "../tables/pdf.js";
import type { ImageProcessor } from "../types.js";
import { cutter, isDrawnPale, pictureFile, scaled } from "./capture.js";
import { shifted } from "./layout.js";
import { pagesOf } from "./lists.js";
import { insideTrim, ownedIn, wordsOn, type TitlePages } from "./openers.js";
import { originsOf } from "./origins.js";
import type { IdmlBook } from "./read.js";
import { remembered } from "./remember.js";
import type { Box } from "./types.js";

/** So many such pages are a design of the book. */
const PAGES = 3;
/** Pixels to the point are enough to tell. */
const SCALE = 1;

const drawnPale = new WeakMap<IdmlBook, Map<number, Promise<boolean>>>();

/**
 * Cuts out the pages among the text that have nothing but a pale drawing, as a figure that fills the end of a chapter, numbered on from `count` and but for those `taken`.
 * The model has them for a ground or for a picture by turns, so it is not asked. What a ground is covers its paper, which such a drawing leaves in sight.
 */
export async function cutFigurePages(book: IdmlBook, pdf: PdfSource, processor: ImageProcessor, titles: ReadonlySet<number>, taken: ReadonlySet<number>, count: number): Promise<TitlePages> {
  const { paragraphs, layout, print, match } = book;
  const out: TitlePages = { plates: [], alone: [], report: [] };
  if (!pdf.renderWithout) return out;
  const own = [...titles].map((index) => paragraphs[index]!.page);
  if (!own.length) return out;
  const first = Math.min(...own);
  const ownedOn = ownedIn(book);
  const last = Math.max(...paragraphs.map(({ page }) => page));
  const bare: { page: number; number: number; box: Box; at: Box }[] = [];
  for (let page = first + 1; page <= last; page += 1) {
    const printed = print[page + match.offset];
    // One without so much as a folio may be blank, or a photograph of a whole page.
    if (taken.has(page) || !printed?.letters || wordsOn(paragraphs, page).length || print.filter(({ number }) => number === printed.number).length > 1) continue;
    if ([...originsOf(book, page + match.offset, ownedOn(page + match.offset)).values()].some((origin) => origin !== "head")) continue;
    const box = insideTrim(layout.pages[page]!);
    bare.push({ page, number: printed.number, box, at: shifted(box, printed.left, printed.top) });
  }
  if (bare.length < PAGES) return out;
  const found: typeof bare = [];
  for (const one of bare) if (await remembered(drawnPale, book, one.number, async () => isDrawnPale(await pdf.render(one.number, SCALE), scaled(one.at, SCALE)))) found.push(one);
  if (found.length < PAGES) return out;
  const cut = cutter(book, pdf, processor);
  for (const { page, number, box, at } of found) {
    // All its letters are the running head and the folio.
    const { data } = await cut(number, at, "text", "page");
    if (!data) continue;
    out.plates.push({ image: pictureFile(count + out.plates.length + 1, data), page, box, isFull: true, isImageOnly: false, caption: [], words: [] });
    out.alone.push(number);
  }
  const pages = pagesOf(out.alone);
  if (pages.length) out.report.push({ level: "green", code: "figure-pages", message: `有 ${pages.length} 頁只有淡色插圖、沒有正文，已收入整頁`, detail: `PDF 第 ${pages.join("、")} 頁`, pages });
  return out;
}
