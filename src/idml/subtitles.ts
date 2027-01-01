import type { ParaInfo, ReportItem } from "../types.js";
import { isNumberedTitle } from "../rules/chapter-numbers.js";
import { joinTitles, lookAt } from "./broken-titles.js";
import { DATE, LARGER, NAMES, PROSE, TITLE_CHARS, chainFrom, isLabel, isMatter, isNumber, openingNumber, type Titles } from "./headings.js";
import { append, mainOf } from "./lists.js";
import { lettersOf, type PrintedPage } from "./print.js";
import type { BookPara, IdmlBook } from "./read.js";
import { textOf } from "./stories.js";
import { pageIn, titleText, told } from "./structure.js";

type Book = Pick<IdmlBook, "infos" | "paragraphs" | "print" | "joined" | "gaps" | "isVertical" | "contents">;

/** So many titles with a line of one look under them tell that it is of them. */
const OFTEN = 3;
/** A line that a dash begins, as one title under another may be. */
const DASHED = /^\s*(?:[—―─]{1,2}|[–-]{2})\s*(?=[^\s—―─–-])/;
/** What parts a title from what says more of it, on its line in the printed contents. */
const PARTED = /[/／：:]|[—―─]{1,2}/;
/** What else a dash begins: where words are from, and whom a book is for. */
const SOURCE = /[《〈]|^(?:獻給|献给|謹獻|谨献|獻予|給|致|紀念|for\s|to\s)/i;
/** Beside a title, on its line, a line begins no further up or down than this, in their size. */
const LEVEL = 0.6;

/** A year, which is no title by itself but may be the first half of one. */
const YEAR = /^(?:[\d０-９]{4}|[〇零○一二三四五六七八九]{4})\s*年$/;
/** Two halves of a title on one line are of one size but for this, in points, and begin no further up or down than this, in their size. */
const SAME = 0.5;
const ON_LINE = 0.1;
/** So many small lines may stand under the first half, before the other in the file. */
const BETWEEN = 2;
/** What is no further under a half than this, in its size, is of it. */
const NEAR = 2;

/** Puts the half of a title that print has beside the other, on one line and in one size, right after it, where small lines under the first are between them. */
export function bringHalves(paragraphs: BookPara[], print: PrintedPage[], body: number): void {
  const isShort = (para: BookPara): boolean => para.table === null && !para.isPicture && !para.isCaption && textOf(para).trim().length <= TITLE_CHARS && !PROSE.test(textOf(para));
  const isLarge = (para: BookPara): boolean => isShort(para) && para.place !== null && (para.size ?? 0) >= body * LARGER && lettersOf(textOf(para)) !== "" && !isNumber(textOf(para).trim());
  const isSized = (one: BookPara, other: BookPara): boolean => Math.abs((one.size ?? 0) - (other.size ?? 0)) <= SAME;
  const placeOf = ({ place }: BookPara, more = 0): { x: number; y: number } | null => (place ? { x: print[place.page]!.x[place.at + more]!, y: print[place.page]!.y[place.at + more]! } : null);
  for (let at = 0; at < paragraphs.length; at += 1) {
    const left = paragraphs[at]!;
    if (!isLarge(left)) continue;
    const onPage = (n: number): BookPara | undefined => (paragraphs[n]?.page === left.page ? paragraphs[n] : undefined);
    const to = Array.from({ length: BETWEEN }, (_, n) => at + 2 + n).find((n) => onPage(n) && isLarge(paragraphs[n]!) && isSized(paragraphs[n]!, left));
    if (to === undefined) continue;
    const right = paragraphs[to]!;
    const between = paragraphs.slice(at + 1, to);
    const [from, end, other] = [placeOf(left)!, placeOf(left, lettersOf(textOf(left)).length - 1), placeOf(right)!];
    const isBeside = right.story !== left.story && end !== null && Math.abs(from.y - other.y) <= ON_LINE * left.size! && Math.abs(end.y - from.y) <= ON_LINE * left.size! && other.x > end.x;
    const isUnder = between.every((para) => isShort(para) && (para.size ?? body) < body * LARGER && (placeOf(para)?.y ?? Infinity) > from.y);
    // Columns with a head each have something small or a picture under the other too.
    const next = onPage(to + 1);
    const isUnderRight = (para: BookPara): boolean => {
      const place = placeOf(para);
      return para !== right && para.page === left.page && isShort(para) && (para.size ?? body) < body * LARGER && textOf(para).trim() !== "" && place !== null && place.x >= other.x - SAME && place.y > other.y && place.y - other.y <= NEAR * left.size!;
    };
    const isColumn = next?.isPicture === true || paragraphs.some(isUnderRight);
    // The number of the chapter may be larger than either.
    const isAlone = paragraphs.filter((para) => para.page === left.page && (para.size ?? 0) >= left.size! - SAME && textOf(para).trim() && !isNumber(textOf(para).trim())).length === 2;
    if (!isBeside || !isUnder || isColumn || !isAlone) continue;
    paragraphs.splice(to, 1);
    paragraphs.splice(at + 1, 0, right);
  }
}

/** So many chapters with their numbers in frames of their own, counted in a row, tell that this is how the book has them. */
const LABELLED = 3;
/** Puts the number of a chapter, which print has in a frame of its own beside the text, ahead of the name that its page opens with. */
export function bringLabels(paragraphs: BookPara[], body: number): void {
  const pages = new Map<number, BookPara[]>();
  for (const para of paragraphs) if (!para.isPicture && textOf(para).trim()) append(pages, para.page, para);
  const found = [...pages.values()].flatMap((own) => {
    const [label, ...others] = own.filter((para) => para.isPlaced && isLabel(textOf(para)));
    const [first] = own;
    const isOpening = label && !others.length && first !== label && first!.story !== label.story && first!.table === null && (first!.size ?? 0) >= body * LARGER && (first!.size ?? 0) >= (label.size ?? 0);
    const number = isOpening ? openingNumber(textOf(label)) : null;
    return label && number ? [{ label, first: first!, n: number.n }] : [];
  });
  if (found.length < LABELLED || !found.every(({ n }, i) => i === 0 || n > found[i - 1]!.n)) return;
  for (const { label, first } of found) {
    paragraphs.splice(paragraphs.indexOf(label), 1);
    paragraphs.splice(paragraphs.indexOf(first), 0, label);
    [label.opensPage, first.opensPage] = [first.opensPage, false];
  }
}

/**
 * Joins the line under a title that says more of it, though it is set in another look. That the two are one is told by the printed contents, which has them so;
 * by where print has them, one beside the other on a line; by a dash; or by the look, where all lines of it stand right under titles of one look.
 * Set on `joined` and `infos`. Gives the lines before those that only the look or a dash tells of.
 */
export function joinSubtitles(book: Book, listed: ReadonlySet<number>, loose: Titles["loose"], body: number, isOther: (at: number) => boolean): Set<number> {
  const { infos, paragraphs, print, joined, contents, isVertical } = book;
  const before = new Map([...joined].map(([from, to]) => [to, from]));
  const texts = infos.filter(({ index, text }) => text.trim() && !contents.has(index)).map(({ index }) => index);
  const sizeAt = (at: number): number => infos[at]!.fontSizePt ?? body;
  const textAt = (at: number): string => infos[at]!.text.trim();
  /** Whether a line may be of the title before it. */
  const mayFollow = (at: number): boolean => !joined.has(at) && !before.has(at) && !listed.has(at) && !infos[at]!.inTable && !isOther(at) && textAt(at).length <= TITLE_CHARS && !isNumber(textAt(at)) && !isNumberedTitle(textAt(at)) && !isMatter(infos[at]!) && !DATE.test(textAt(at));
  /** Whether a title is on the line of the one before it, to its right. */
  const isLevelWith = (last: number, second: number, within = LEVEL * Math.max(sizeAt(last), sizeAt(second))): boolean => {
    const [a, b] = [paragraphs[last]!.place, paragraphs[second]!.place];
    if (!infos[second]!.headingLevel || isVertical || !a || !b || a.page !== b.page) return false;
    const { x, y } = print[a.page]!;
    const end = a.at + lettersOf(textOf(paragraphs[last]!)).length - 1;
    return Math.abs(y[a.at]! - y[b.at]!) <= within && y[end] === y[a.at] && x[b.at]! > x[end]!;
  };
  /** Whether a line is a year that is the first half of the title beside it, and not the head of a column. */
  const isYearBeside = (last: number, second: number): boolean => {
    if (!YEAR.test(textAt(last)) || infos[last]!.inTable || isOther(last) || Math.abs(sizeAt(last) - sizeAt(second)) > SAME || !isLevelWith(last, second, ON_LINE * sizeAt(second))) return false;
    const b = paragraphs[second]!.place!;
    const { x, y } = print[b.page]!;
    return !infos.some(({ index, text, headingLevel }) => {
      const place = paragraphs[index]!.place;
      if (headingLevel || !text.trim() || place?.page !== b.page) return false;
      const under = y[place.at]! - y[b.at]!;
      return x[place.at]! >= x[b.at]! - SAME && under > 0 && under <= NEAR * sizeAt(second);
    });
  };
  const pairs = texts.flatMap((second, i) => {
    const last = texts[i - 1];
    if (last === undefined || (!infos[last]!.headingLevel && !isYearBeside(last, second)) || paragraphs[last]!.page !== paragraphs[second]!.page || !mayFollow(second)) return [];
    // All that is joined to a title is one with it.
    let first = last;
    while (before.has(first)) first = before.get(first)!;
    return [{ first, last, second, next: texts[i + 1] }];
  });

  /** The lines of the printed contents, each in the parts that a sign on it parts it into, without the number of its page. */
  const list = [...contents].flatMap((at) => infos[at]!.text.split("\n")).map((line) => line.replace(/[\s\d]+$/, "").split(PARTED).map(lettersOf).filter(Boolean));
  const isListed = ({ first, last, second }: (typeof pairs)[number]): boolean => {
    const chain = chainFrom(joined, first);
    const [own, more] = [chain.slice(0, chain.indexOf(last) + 1).map((at) => lettersOf(textAt(at))).join(""), lettersOf(textAt(second))];
    return own.length > 1 && more.length > 1 && !NAMES.test(textAt(second)) && list.some((parts) => parts.some((_, n) => n > 0 && parts.slice(0, n).join("") === own && parts.slice(n).join("") === more));
  };
  const isDashed = ({ last, second, next }: (typeof pairs)[number]): boolean => {
    const said = textAt(second).replace(DASHED, "");
    if (said === textAt(second) || PROSE.test(said) || SOURCE.test(said) || NAMES.test(said) || DASHED.test(textAt(last))) return false;
    // Speech goes on with a dash too, and is set as the text is.
    return !(next !== undefined && DASHED.test(textAt(next))) && (infos[second]!.headingLevel > 0 || sizeAt(second) >= body * LARGER);
  };
  const byLook = new Map<string, number[]>();
  for (const at of texts) if (infos[at]!.headingLevel && !joined.has(at) && !before.has(at)) append(byLook, lookAt(book, at), at);
  const pairOf = new Map(pairs.map((one) => [one.second, one]));
  /** Whether what is set as this line is stands nowhere but under titles of one look, none said twice, as the name of a column is. */
  const isOfLook = ({ last, second, next }: (typeof pairs)[number]): boolean => {
    const own = byLook.get(lookAt(book, second)) ?? [];
    // As large as the text, it is the title of a section.
    if (own.length < OFTEN || sizeAt(second) < body * LARGER || lookAt(book, last) === lookAt(book, second) || NAMES.test(textAt(second)) || PROSE.test(textAt(second)) || !next || infos[next]!.headingLevel) return false;
    const over = own.map((at) => pairOf.get(at)?.last);
    return over.every((at) => at !== undefined && lookAt(book, at) === lookAt(book, last)) && new Set(over.map((at) => textAt(at!))).size === own.length;
  };

  /** The level of a title that begins with a year: that of most others which begin as it does, as its second half may be set to the right, as those of them are. */
  const levelOfYear = (first: number, second: number): ParaInfo["headingLevel"] => {
    const seconds = new Set(joined.values());
    const levels = new Map<ParaInfo["headingLevel"], number>();
    for (const { index, headingLevel, styleName } of infos) if (headingLevel && index !== second && !seconds.has(index) && styleName === infos[first]!.styleName && paragraphs[index]!.align === paragraphs[first]!.align && Math.abs(sizeAt(index) - sizeAt(first)) <= SAME) levels.set(headingLevel, (levels.get(headingLevel) ?? 0) + 1);
    return mainOf(levels) ?? infos[second]!.headingLevel;
  };

  const unproven = new Set<number>();
  const found = pairs.map((one) => ({ ...one, isSure: isListed(one) || isLevelWith(one.last, one.second), isLikely: isDashed(one) || isOfLook(one) }));
  for (const { first, last, second, isSure, isLikely } of found) {
    if (!isSure && !isLikely) continue;
    joinTitles(book, first, second);
    if (DASHED.test(textAt(second)) || /[/／]$/.test(textAt(last))) book.gaps.set(second, "");
    if (!infos[first]!.headingLevel) infos[first]!.headingLevel = levelOfYear(first, second);
    infos[second]!.headingLevel = infos[first]!.headingLevel;
    loose.delete(second);
    if (!isSure) unproven.add(last);
  }
  return unproven;
}

/** Tells of the titles that are one with the line under them only by its look, for someone to look over. */
export function subtitleItems(book: Pick<IdmlBook, "infos" | "paragraphs" | "print" | "match" | "gaps" | "joined" | "subtitled">, titles: number[][]): ReportItem[] {
  const { joined, subtitled } = book;
  const own = titles.filter((title) => title.some((at) => subtitled?.has(at) && title.includes(joined.get(at) ?? -1)));
  return told("subtitles-joined", `有 ${own.length} 個標題的正題和副題樣式不同，已合成一個標題。如果是兩個標題，請回到標題的步驟分開`, own.map((title) => ({
    number: pageIn(book, title[0]!), said: `「${titleText(book, title)}」`,
  })));
}
