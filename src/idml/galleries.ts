import type { FlowCaptions } from "./flow-captions.js";
import type { Plate } from "./plates.js";
import { lettersOf } from "./print.js";
import type { BookPara } from "./read.js";
import { textOf } from "./stories.js";

/** Pages of pictures alone between two pieces, which are of neither. */
export interface Gallery {
  /** The paragraph of the title of the part that they are in, or null where they are in none. */
  part: number | null;
}

/** Where the text speaks of pictures that stand by it. */
const SPOKEN_OF = /(?:[見见如參参][下上左右前後后附本]?|[下上左右附])(?:[頁页]的?)?(?:[圖图図](?![書书館馆])|照片|相片)|(?:[圖图図]|照片|相片)\s*[\d０-９一二三四五六七八九十]/u;
/** One picture alone is mostly of the piece before it. */
const FEWEST = 2;
/** What a chapter is numbered as, which is no part of a book. */
const CHAPTER = /^\s*第\s*[\d０-９〇零一二三四五六七八九十百]+\s*[章回講讲課课]/u;

/**
 * The pages with nothing but pictures between the end of a piece and the next title that starts a page, by their numbers.
 * Those with a caption, or that the piece speaks of, or that are like others among its text, are of that piece, and so are all of a piece with no text of its own.
 * `isOfTitle` tells of the pages that go in as pictures of a title.
 */
export function galleriesIn(paragraphs: BookPara[], { levels, openers, plates, captions, hasPicture, isOfTitle, isOther }: {
  levels: readonly number[]; openers: ReadonlySet<number>; plates: Plate[]; captions: FlowCaptions["of"];
  hasPicture: (para: BookPara) => boolean; isOfTitle: (page: number) => boolean; isOther: (index: number) => boolean;
}): Map<number, Gallery> {
  const out = new Map<number, Gallery>();
  const starts = [...openers].filter((index) => !isOther(index)).sort((a, b) => a - b);
  starts.slice(1).forEach((next, i) => {
    const from = starts[i]!;
    const own = paragraphs.slice(from, next).map((para, at) => ({ para, index: from + at })).filter(({ index }) => !isOther(index));
    const said = own.filter(({ para }) => para.table !== null || lettersOf(textOf(para)));
    const end = Math.max(...said.map(({ para }) => para.page));
    const pictures = [...own.flatMap(({ para }) => (para.isPicture && hasPicture(para) ? [para] : [])), ...plates].map(({ page }) => page).filter((page) => page > end && page < paragraphs[next]!.page && !isOfTitle(page));
    if (pictures.length < FEWEST) return;
    const pages = new Set(pictures);
    const text = said.flatMap(({ para, index }) => (levels[index] || para.isCaption ? [] : [para]));
    // A page of pictures with their captions goes on into those without.
    if (!text.some(({ page }) => page === end) || text.some((para) => SPOKEN_OF.test(textOf(para)))) return;
    if (plates.some((one) => pages.has(one.page) && (one.isTable || one.caption.length || one.words.length || captions.has(one))) || own.some(({ para }) => pages.has(para.page) && captions.has(para))) return;
    // The first piece of a part may be in the file of its title, a page or more after it.
    const [head, second] = said;
    const isOfPart = !!second && levels[second.index]! > levels[from]! && second.para.page > head!.para.page;
    // A piece that has others without a caption among its text is illustrated so, and these are more of them.
    const isBare = ({ para, index }: (typeof own)[number]): boolean => para.isPicture && hasPicture(para) && !captions.has(para) && !paragraphs[index + 1]?.isCaption;
    const isAmong = (page: number): boolean => page >= paragraphs[from]!.page && page <= end && !isOfTitle(page);
    if (own.some((one) => isAmong(one.para.page) && isBare(one)) || plates.some((one) => isAmong(one.page) && !one.isTable && !one.caption.length && !captions.has(one))) return;
    const over = isOfPart ? from : (starts.slice(0, i).reverse().find((index) => levels[index]! < levels[from]!) ?? null);
    const gallery: Gallery = { part: over !== null && !CHAPTER.test(textOf(paragraphs[over]!)) ? over : null };
    for (const page of pages) out.set(page, gallery);
  });
  return out;
}
