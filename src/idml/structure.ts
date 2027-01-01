import type { ReportItem } from "../types.js";
import { isNamedBeside, isNumber, joinedTitle, nameAfterNumber, sortedLetters, signedEntry, withNumberSign, withoutFolio } from "./headings.js";
import { append, pagesOf } from "./lists.js";
import { lettersOf } from "./print.js";
import type { IdmlBook } from "./read.js";
import { excerpt, numberOfPara, pageName, textOf } from "./stories.js";

type Book = Pick<IdmlBook, "paragraphs" | "infos" | "contents" | "gaps" | "print" | "match" | "counted">;

export const pageIn = ({ paragraphs, print, match }: Pick<IdmlBook, "paragraphs" | "print" | "match">, index: number): number | null => numberOfPara(paragraphs[index]!, (page) => print[page + match.offset]?.number ?? null);
export const told = (code: string, message: string, own: { number: number | null; said: string }[]): ReportItem[] => (own.length ? [{
  level: "yellow", code, message, detail: own.map(({ number, said }) => `${pageName(number)}${said}`).join("\n"), pages: pagesOf(own.flatMap(({ number }) => number ?? [])),
}] : []);

/** The words of a title of one or more lines. */
export const titleText = ({ infos, gaps, counted }: Pick<IdmlBook, "infos" | "gaps" | "counted">, own: number[]): string => joinedTitle(own.map((at) => ({ text: infos[at]!.text, gap: gaps.get(at), isFirst: counted?.numbers.has(at) })));

/** An entry whose number says no more, as 14 山谷, called what it is. */
const withUnit = (entry: string): string => entry.replace(/^\s*([\d〇零一二三四五六七八九十百]+)[\s、.．:：]+/, "第 $1 章　");

/** The number of its page before an entry that has a number of its own, as 025 第一章. */
const LEADING = /^\s*[\d０-９]{1,3}\s+(?=第\s*[\d０-９〇零一二三四五六七八九十百]{1,5}\s*[章回講讲課课部篇卷輯辑])/;

/** What marks and spaces part in a title, as its name and its author. */
const partsOf = (text: string): string[] => text.split(/[\s\p{P}\p{S}]+/u).map(lettersOf).filter(Boolean);
/** Whether two titles of the same letters have them in parts that are only set the other way round, a number before them being no part. */
function isSameInParts(...titles: [string, string]): boolean {
  const [one, other] = titles.map((title) => nameAfterNumber(title) || title) as [string, string];
  const [a, b] = [lettersOf(one), lettersOf(other)];
  return partsOf(one).every((part) => b.includes(part)) || partsOf(other).every((part) => a.includes(part)) || (a + a).includes(b);
}

/** The chapters that the printed list of contents numbers and no title of the book is, as print may set a name in a way that none was seen. `titles` are the paragraphs of each. */
export function unmatchedItems(book: Book, titles: number[][]): ReportItem[] {
  const { infos, contents } = book;
  const texts = titles.map((own) => titleText(book, own));
  const names = texts.map(lettersOf);
  /** The titles by their letters in a fixed order. */
  const keys = new Map<string, string[]>();
  texts.forEach((title, i) => append(keys, sortedLetters(names[i]!), title));
  /** A line without what is told as its name, which leaves its number. */
  const numbered = (text: string): { text: string; name: string; number: string } => {
    const name = lettersOf(nameAfterNumber(text));
    return { text, name, number: name && lettersOf(text).slice(0, -name.length) };
  };
  /** The titles by their first words, which are all that the list may have of them. */
  const firstWords = new Map<string, number[][]>();
  texts.forEach((title, i) => {
    for (const own of new Set([title, nameAfterNumber(title)])) append(firstWords, own.split(/\s/)[0]!, titles[i]!);
  });
  const others = texts.map(numbered).filter(({ name }) => name);
  const missed = [...contents].sort((a, b) => a - b).flatMap((index) => infos[index]!.text.split("\n").flatMap((line) => {
    // The page numbers of several lines, as 164 170 177, name nothing.
    if (/^[\d０-９\s]+$/.test(line)) return [];
    const entry = numbered(withoutFolio(line).replace(LEADING, "").trim());
    const all = entry.number + entry.name;
    // Either may say more than the other, as who wrote it, and in another order.
    const alike = [entry.text, nameAfterNumber(entry.text)].flatMap((own) => (keys.get(sortedLetters(lettersOf(own))) ?? []).map((title) => ({ own, title })));
    const isFound = entry.name.length < 2 || alike.some(({ own, title }) => isSameInParts(own, title)) || names.some((title) => title.includes(entry.name) || (title.length > 1 && all.includes(title)));
    if (isFound) return [];
    const signed = signedEntry(entry.text);
    if (signed && firstWords.get(nameAfterNumber(signed.title) || signed.title)?.some((title) => isNamedBeside(book, title, signed.author))) return [];
    // One of its number that shares most of its letters is the same, written another way.
    const other = alike.length ? { text: alike[0]!.title } : others.find(({ name, number }) => withNumberSign(number) === withNumberSign(entry.number) && [...entry.name].filter((letter) => name.includes(letter)).length * 2 >= entry.name.length);
    return [{ number: pageIn(book, index), said: other ? `${excerpt(entry.text)}，正文是${excerpt(other.text)}` : excerpt(withUnit(entry.text)), isLost: !other }];
  }));
  const [lost, differing] = [missed.filter(({ isLost }) => isLost), missed.filter(({ isLost }) => !isLost)];
  return [
    ...told("contents-unmatched", `印刷目次有 ${lost.length} 個編號的章，在 EPUB 找不到對應的標題，可能漏認了章名，請回到標題的步驟核對`, lost),
    ...told("contents-differs", `印刷目次有 ${differing.length} 個章名和正文不同，EPUB 用正文的寫法，請核對`, differing),
  ];
}

/**
 * The chapters whose last words are a title or a number alone, which are as a rule of the next. `order` has the paragraphs as they are read,
 * those of one title together, `is.opener` tells which start a chapter, and `is.followed` whether a picture stands before one.
 * A chapter that is titles alone is the name of a part.
 */
export function tailItems(book: Book, order: number[][], is: { title: (group: number[]) => boolean; opener: (index: number) => boolean; imprint: ReadonlySet<number>; followed: (at: number) => boolean }): ReportItem[] {
  const tails: number[] = [];
  /** The last title or number alone, where nothing has come after it. */
  let tail: number | null = null;
  let hasText = false;
  const close = (at: number): void => {
    if (tail !== null && hasText && !is.followed(at)) tails.push(tail);
    [tail, hasText] = [null, false];
  };
  order.forEach((group, at) => {
    const index = group[0]!;
    const isImprint = is.imprint.has(index);
    if (is.opener(index) || isImprint) close(at);
    const para = book.paragraphs[index]!;
    const text = textOf(para).trim();
    const isPicture = para.isPicture || para.inlines.some(({ kind }) => kind === "graphic");
    if (isImprint || para.isLooseNote || (!text && !isPicture)) return;
    if (!isPicture && (is.title(group) || isNumber(text))) tail = index;
    else [tail, hasText] = [null, true];
  });
  close(order.length);
  return told("chapter-tail", `有 ${tails.length} 章以標題或單獨的數字結束，可能屬於下一章，請核對`, tails.map((index) => ({ number: pageIn(book, index), said: excerpt(textOf(book.paragraphs[index]!).trim()) })));
}
