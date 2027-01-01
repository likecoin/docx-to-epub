import type { ParaInfo } from "../types.js";
import { DATE, NAMES, TITLE_CHARS, bodyLook, chainFrom, isNumber, type Level } from "./headings.js";
import { append } from "./lists.js";
import type { BookPara } from "./read.js";
import { sectionNumber } from "./section-numbers.js";
import { textOf } from "./stories.js";
import { DEEPEST } from "./title-groups.js";

/** So many chapters in a row with their numbers under their names tell that these are what the chapters are counted by. */
const OFTEN = 3;
/** So many of the chapters have a line of one size between, in points, where it is of their names, as an epigraph or the first line of the text is not. */
const [SHARE, SAME] = [0.75, 0.5];
/** Such a number is larger than the text by this, as that of a section or a question is not. */
const LARGER = 1.5;
const ENDS = /[。，、；：,;:]$/;
const CREDIT = /^(?:[文圖图譯译著]|作者|撰文|採訪|采访|攝影|摄影|口述|整理)\s*[／/｜|:：]/;
/** What is in brackets after a name, as who they are. */
export const IN_BRACKETS = /\s*[（(][^（()）]+[)）]$/;

/** The chapters of a book that print counts by a large number under the name of each. */
export interface CountedTitles {
  /** The numbers, each the last paragraph of its title, which the contents have first. */
  numbers: Set<number>;
  /** The first paragraphs of those titles, and of what stands among them without a number and so is in the chapter before it. */
  titles: Set<number>;
}

/** Whether a line says who wrote something, as 林溪, 林溪（作家） or 文／林溪. */
const isSomeone = (text: string): boolean => NAMES.test(text.replace(IN_BRACKETS, "")) || CREDIT.test(text);

/**
 * Joins the large number under the name of each chapter to it, with the one small line that may stand between, which says more of the name.
 * One number a chapter, counted from one through the book, tells them from those of sections. What is set as the chapters are but has no number, between two that
 * follow each other, is a title within the first of these, and a name beside it is of whoever wrote it. Set on `infos`, `paragraphs`, `joined`, and `subtitled` for the lines before those that say more of a name.
 */
export function joinCountedTitles(infos: ParaInfo[], paragraphs: BookPara[], joined: Map<number, number>, contents: ReadonlySet<number>, subtitled: Set<number>): CountedTitles {
  const { size: body } = bodyLook(infos);
  const found = { numbers: new Set<number>(), titles: new Set<number>() };
  if (!body) return found;
  const seconds = new Set(joined.values());
  const texts = infos.flatMap(({ index }) => (contents.has(index) || paragraphs[index]!.isPicture || !textOf(paragraphs[index]!).trim() ? [] : [index]));
  const place = new Map(texts.map((at, i) => [at, i]));
  const sizeAt = (at: number): number => paragraphs[at]!.size ?? body;
  const numberAt = (at: number | undefined): number | null => (at === undefined || seconds.has(at) || paragraphs[at]!.table !== null || sizeAt(at) < LARGER * body ? null : (sectionNumber(infos[at]!.text)?.n ?? null));
  /** Whether a line may say more of the title over it. */
  const isMore = (at: number, title: number): boolean => {
    const para = paragraphs[at]!;
    const text = textOf(para).trim();
    return !infos[at]!.headingLevel && !joined.has(at) && !seconds.has(at) && para.table === null && !para.isCaption && !para.isByline && !para.isLabel && sizeAt(at) < sizeAt(title)
      && text.length <= TITLE_CHARS && !ENDS.test(text) && !DATE.test(text) && !isNumber(text) && !isSomeone(text);
  };
  const byLevel = new Map<number, { first: number; last: number; line: number | null; number: number | null; n: number | null }[]>();
  for (const { index: first, headingLevel } of infos) {
    if (!headingLevel || seconds.has(first) || contents.has(first) || numberAt(first) !== null || !place.has(first)) continue;
    const last = chainFrom(joined, first).at(-1)!;
    const at = place.get(last);
    const under = at === undefined ? [] : texts.slice(at + 1, at + 3).filter((one) => paragraphs[one]!.page === paragraphs[last]!.page);
    const to = under.findIndex((one) => numberAt(one) !== null);
    // Another title between the two has the number.
    const number = to < 0 || (to === 1 && infos[under[0]!]!.headingLevel) ? null : under[to]!;
    append(byLevel, headingLevel, { first, last, line: to === 1 && isMore(under[0]!, first) ? under[0]! : null, number, n: number === null ? null : numberAt(number) });
  }
  for (const [level, all] of [...byLevel].sort(([a], [b]) => a - b)) {
    const counted = all.filter(({ n }) => n !== null);
    if (counted.length < OFTEN || !counted.every(({ n }, i) => n === i + 1)) continue;
    const sizes = counted.flatMap(({ line }) => (line === null ? [] : [sizeAt(line)]));
    const isOften = (size: number): boolean => sizes.filter((one) => Math.abs(one - size) <= SAME).length >= SHARE * counted.length;
    for (const { first, last, line: under, number } of counted) {
      const line = under !== null && isOften(sizeAt(under)) ? under : null;
      if (line !== null) subtitled.add(last);
      for (const [from, to] of line === null ? [[last, number!]] : [[last, line], [line, number!]]) joined.set(from!, to!);
      for (const at of chainFrom(joined, first)) infos[at]!.headingLevel = level as Level;
      found.numbers.add(number!);
      found.titles.add(first);
    }
    const looks = new Set(counted.map(({ first }) => `${infos[first]!.styleName}|${sizeAt(first)}`));
    for (const { first, last, n } of all.slice(all.indexOf(counted[0]!), all.indexOf(counted.at(-1)!))) {
      if (n !== null || level >= DEEPEST || !looks.has(`${infos[first]!.styleName}|${sizeAt(first)}`)) continue;
      if (last !== first && isSomeone(textOf(paragraphs[last]!).trim())) {
        joined.delete(chainFrom(joined, first).at(-2)!);
        infos[last]!.headingLevel = 0;
        paragraphs[last]!.isByline = true;
      }
      for (const at of chainFrom(joined, first)) infos[at]!.headingLevel = (level + 1) as Level;
      // It opens a page of print but no chapter, and so none of the EPUB.
      infos[first]!.pageBreakBefore = false;
      found.titles.add(first);
    }
    return found;
  }
  return found;
}
