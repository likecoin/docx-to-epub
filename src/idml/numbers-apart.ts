import { NAMES, TITLE_CHARS } from "./headings.js";
import { append } from "./lists.js";
import { unmarked } from "./marks.js";
import { lettersOf, type PrintedPage } from "./print.js";
import type { BookPara } from "./read.js";
import { isRun, splitAt, textOf } from "./stories.js";
import type { Inline } from "./types.js";

/** A title with a gap where its number should be, as 「第 章 山谷」. */
const HOLLOW = /^(\s*第)(\s+)(?=[章回課课講讲部篇卷節节](?:\s|$))/u;
/** How far off the line of the title its number may stand, and past the signs beside the gap, in the title's size. */
const OFF_LINE = 1;
const PAST = 0.5;

/** A number alone, with no word of what it counts. */
const NUMBER = /^[\d０-９〇零一二三四五六七八九十百]{1,5}$/;

/** Writes a number into the gap of a title, which may be in several runs. */
function withNumber(inlines: Inline[], before: number, gap: number, number: string): Inline[] {
  const [head, rest] = splitAt(inlines, before);
  const last = head.at(-1)!;
  return [...head.slice(0, -1), isRun(last) ? { ...last, text: last.text + number } : last, ...splitAt(rest, gap)[1]];
}

/** A title that its number was put into. */
export interface FilledTitle {
  /** The paragraph that was the number alone. */
  number: BookPara;
  /** The title as the file has it, and as it is now. */
  from: string;
  to: string;
}

/**
 * Puts the number of a chapter back into its title, where the file has it in a frame of its own over a gap in that, as 「11」 beside 「第 章 山谷」.
 * Only one number alone on the page that print has right in the gap will do. Gives the titles, whose numbers are to be taken out.
 */
export function fillNumbers(paragraphs: BookPara[], print: PrintedPage[]): FilledTitle[] {
  const pages = new Map<number, BookPara[]>();
  for (const para of paragraphs) if (para.table === null && !para.isPicture) append(pages, para.page, para);
  return paragraphs.flatMap((title) => {
    const text = textOf(title);
    const [all, before = "", gap = ""] = HOLLOW.exec(text) ?? [];
    const { place, size } = title;
    if (!all || !place || !size || title.table !== null || text.length > TITLE_CHARS || title.inlines.some(({ kind }) => kind !== "text")) return [];
    const { letters, x, y } = print[place.page]!;
    if (letters[place.at] !== "第" || letters[place.at + 1] !== lettersOf(text)[1]) return [];
    const isInGap = (at: number): boolean => {
      const [[x0, x1], [y0, y1]] = [x, y].map((along) => [along[place.at]!, along[place.at + 1]!]) as [[number, number], [number, number]];
      const isUpright = Math.abs(y1 - y0) > Math.abs(x1 - x0);
      const [from, to, own, line, across] = isUpright ? [y0, y1, y[at]!, x0, x[at]!] : [x0, x1, x[at]!, y0, y[at]!];
      return own > from && own < to + PAST * size && Math.abs(across - line) <= OFF_LINE * size;
    };
    const numbers = pages.get(title.page)!.filter((one) => one.story !== title.story && one.isPlaced && NUMBER.test(textOf(one).trim()) && (!one.place || (one.place.page === place.page && isInGap(one.place.at))));
    // One that print was not found to have may be there as well.
    if (numbers.length !== 1 || !numbers[0]!.place) return [];
    const [number] = numbers as [BookPara];
    const own = textOf(number).trim();
    title.inlines = withNumber(title.inlines, before.length, gap.length, own);
    title.split = { place, parts: [text, own] };
    return [{ number, from: text, to: textOf(title) }];
  });
}

/** A title and after a wide gap whoever wrote the piece, with what they are in brackets. */
const WITH_AUTHOR = /^(\s*\S.*?)\s{4,}(\S+?)\s*([（(][^（()）]+[)）])\s*$/u;

/** Parts from a title that opens a page whoever wrote the piece, where the two are a wide gap apart and another line, as of the contents, has just them. */
export function partAuthors(paragraphs: BookPara[]): void {
  const isListed = (own: string): boolean => paragraphs.some((para) => textOf(para).length <= TITLE_CHARS * 2 && lettersOf(textOf(para).replace(/^\s*\d+|\d+\s*$/g, "")) === own);
  for (let index = paragraphs.length - 1; index >= 0; index -= 1) {
    const para = paragraphs[index]!;
    const [run, ...more] = para.inlines;
    if (!para.opensPage || para.table !== null || run?.kind !== "text" || more.length) continue;
    const [all, title = "", name = ""] = WITH_AUTHOR.exec(run.text) ?? [];
    if (!all || title.length > TITLE_CHARS || !NAMES.test(name) || !isListed(lettersOf(title + name))) continue;
    const under: BookPara = { ...unmarked(para), inlines: [{ ...run, text: run.text.slice(title.length).trim() }], lineSizes: undefined, opensPage: false, startsPage: false, blanks: 0, isByline: true, place: para.place && { ...para.place, at: para.place.at + lettersOf(title).length } };
    paragraphs.splice(index, 1, { ...para, inlines: [{ ...run, text: title }], lineSizes: undefined }, under);
  }
}
