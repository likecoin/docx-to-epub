import type { PdfSource, Raster } from "../tables/pdf.js";
import type { BuildInput, ImageProcessor, ReportItem } from "../types.js";
import { coverLikeness, isFlat, isOnCover } from "./alike-covers.js";
import { cropped, cutter, pictureFile, scaled } from "./capture.js";
import { around, boxOn, grown, overlap, shifted } from "./layout.js";
import { boxesAt, ownedIn, sparseOn, wordsOn } from "./openers.js";
import type { Plate } from "./plates.js";
import { lettersOf } from "./print.js";
import type { IdmlBook } from "./read.js";
import { textOf } from "./stories.js";

/** So many pixels to the point tell what a page looks like. */
const SCALE = 1.5;
/** A page and a cover of one design are this much alike, in whatever colours; two designs are far less. */
const SAME = 0.5;
/** A page this like its cover would show what only it has: a square with so much more drawn. */
const EXTRA = (alike: number): number => 0.2 + 3 * (1 - alike);
/** A cover has no more letters than this on it. */
const MOST_LETTERS = 80;
/** So much of a page that is as light as this is paper, and of a cover little is. */
const [PAPER, MOST_PAPER] = [245, 0.5];
/** A picture takes so much of the page that is a cover. */
const FILLED = 0.9;
const SENTENCE = /[。！？]/;
const COVER_BOX = { maxWidth: 800, maxHeight: 1200 };
/** So far within the trim a page is cut, in points, as the next one or a crop mark may begin there. */
const CUT = 0.5;

export interface InnerCover {
  /** Its page in the InDesign file, and the number of that in the PDF, with whether no other page is on it; null where there is none. */
  at: { page: number; number: number; isAlone: boolean } | null;
  /** The picture of it, where it stays. */
  plates: Plate[];
  /** Its words where it goes, as the cover says them. */
  words: number[];
  report: ReportItem[];
}

const paperOn = ({ data }: Raster): number => {
  let light = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i]! >= PAPER && data[i + 1]! >= PAPER && data[i + 2]! >= PAPER) light += 1;
  return light / (data.length / 4);
};

/** What becomes of the first page of a book where it is the cover once more: it goes where the cover someone gave shows the same, and is kept as a picture of the page where it does not. */
export async function innerCover(book: IdmlBook, pdf: PdfSource, processor: ImageProcessor, cover: BuildInput["cover"], titles: ReadonlySet<number>, count: number): Promise<InnerCover> {
  const { print, match, layout, paragraphs } = book;
  const none: InnerCover = { at: null, plates: [], words: [], report: [] };
  const printed = print[match.offset];
  const size = layout.pages[0];
  if (!pdf.renderWithout || !printed || !size || printed.letters.length > MOST_LETTERS) return none;
  const words = wordsOn(paragraphs, 0);
  if (words.some((index) => titles.has(index) || book.contents.has(index)) || paragraphs.every(({ page }) => page === 0)) return none;
  // A page of text on paper is no cover, and one of little on one ground has but a sign. A file may also begin within a book, at a page with a ground or the end of a chapter.
  const isFilled = layout.graphics.some((one) => one.file && one.pages.includes(0) && overlap(boxOn(layout, one, 0), { x0: 0, y0: 0, x1: size.width, y1: size.height }) >= FILLED * size.width * size.height);
  const mayBeOne = isFilled && !words.some((index) => SENTENCE.test(textOf(paragraphs[index]!)));
  if (!mayBeOne && !(cover && processor.pixels)) return none;
  const { number, left, top } = printed;
  const trim = shifted({ x0: 0, y0: 0, x1: size.width, y1: size.height }, left, top);
  const page = cropped(await pdf.render(number, SCALE), scaled(trim, SCALE));
  if (!page.data.length) return none;
  const given = cover && processor.pixels ? await processor.pixels(cover.data, COVER_BOX).catch(() => null) : null;
  const likeness = given && coverLikeness(page, given);
  const isSame = !!likeness && likeness.alike >= SAME;
  if (!isSame && (!mayBeOne || paperOn(page) > MOST_PAPER || isFlat(page))) return none;
  const sparse = words.length ? sparseOn(book, match.offset, words, ownedIn(book), true) : null;
  const unseen = words.filter((index) => {
    const spots = sparse?.spots.get(index) ?? [];
    if (!isSame || !spots.length || spots.length < lettersOf(textOf(paragraphs[index]!)).length) return true;
    const box = grown(boxesAt(printed, spots, paragraphs[index]!.size ?? book.usual.size, book.isVertical).reduce(around), 1);
    return !isOnCover(page, SCALE, box, given!, likeness!.part);
  });
  const at = { page: 0, number, isAlone: print.filter((one) => one.number === number).length === 1 };
  if (isSame && !unseen.length && likeness!.extra <= EXTRA(likeness!.alike)) {
    return { at, words, plates: [], report: [{ level: "green", code: "inner-cover-dropped", message: `PDF 第 ${number} 頁是內頁封面，跟你上載的封面是同一設計，沒有重複放入 EPUB`, pages: [number], ...(words.length && { detail: words.map((index) => textOf(paragraphs[index]!).trim()).join("\n") }) }] };
  }
  const box = grown(trim, -CUT);
  const { data } = await cutter(book, pdf, processor)(number, box, undefined, "page");
  if (!data) return none;
  const why = !cover ? "沒有封面可以比較" : isSame ? "跟你上載的封面相似，但可能有封面沒有的文字" : given ? "跟你上載的封面不同" : "未能跟你上載的封面比較";
  return {
    at, words: [],
    plates: [{ image: pictureFile(count + 1, data), page: 0, box: shifted(box, -left, -top), isFull: true, isImageOnly: false, caption: [], words }],
    report: [{ level: "yellow", code: "inner-cover-kept", message: `PDF 第 ${number} 頁可能是內頁封面，${why}，已保留整頁的圖，請核對；如不需要，請自行刪去`, pages: [number], ...(isSame && unseen.length && { detail: unseen.map((index) => textOf(paragraphs[index]!).trim()).join("\n") }) }],
  };
}
