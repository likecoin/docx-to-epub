import type { ParaInfo } from "../types.js";
import { CONTENTS, LARGER, PAGE_NUMBER, PROSE, TITLE_CHARS, NAMES, isAlmost, isLabel, isMatter, isSameChapter, isNumber as isNumberLine, sayingsOf, signedEntry, sortedLetters, titleKey, type Level } from "./headings.js";
import { IN_BRACKETS } from "./counted-titles.js";
import { isNumberedTitle, parseChineseNumber } from "../rules/chapter-numbers.js";
import { plainDigits } from "../text/letters.js";
import { append } from "./lists.js";
import { lettersOf, type PrintedPage } from "./print.js";
import type { BookPara } from "./read.js";

/** What a list of contents printed with its page numbers apart says of the book. */
export interface PagedContents {
  /** The paragraphs of the list. */
  paragraphs: Set<number>;
  /** The titles, each with what the list says of it. */
  titles: { own: number[]; level: Level; text?: string }[];
  /** The entries whose pages do not open with what they say, with the page of the list and those they name. */
  missed: { page: number; targets: number[]; text: string }[];
  /** The names of parts printed again over the pieces after the first, which are no titles there. */
  labels: Set<number>;
  /** The names of authors right under the titles. */
  authors: Set<number>;
  /** What stands over the title that the list has on its page, as in a box on what it is about, and is none itself. */
  over: Set<number>;
  /** Those of a page that looks like such a list, though the pages it names do not open with what it says. */
  unsure: Set<number>;
}

/** So many numbers alone on a page may be a list of contents, and so many when nothing else tells. */
export const NUMBERS = 3;
const NUMBERS_ALONE = 6;
/** By a list there may be a remark, and no more text. */
const REMARKS = 1;
/** The share of the numbers whose pages must open with a title of the list. */
const VERIFIED = 0.6;
/** In so many entries, a name under the title is that of its author. */
const SIGNED = 3;
/** A title is among the first few paragraphs of its page, or is set larger than the text, as under a box; and may be set in as many as this. */
const OPENING = 6;
const PARTS = 6;
/** The name of a part may be on so many lines of the list. */
export const HEAD_LINES = 3;
/** How far, in its own size, a title may stand from the line of its number. */
const LINE = 1.5;
/** The name of a part stands at most this many pages ahead of its first piece. */
const AHEAD = 4;
/** The number of a chapter ahead of its title. */
const ORDINAL = /^\s*第?\s*([\d〇零一二三四五六七八九十百]+)\s*[章回講讲課课]?[\s、.．:：]/;
/** After at least so many numbered pieces of a part, one with no number may be of none; it then stands this many times as far from the last as they do from each other. */
const COUNTED = 3;
const APART = 1.5;

/** A title and the number of its page on one line. */
const IN_LINE = /^(\S.*?)[\s.．·…⋯]*(?<!\d)(1[0-7]\d\d|\d{1,3})$/;
/** The pages before the first may be counted in small Roman numerals, here below zero, as no other is. */
const ROMAN_ALONE = /^(?=.)x{0,3}(?:ix|iv|v?i{0,3})$/;
const ofRoman = (text: string): number => -[...text].reduce((sum, one, i) => sum + ROMAN_VALUES[one]! * (ROMAN_VALUES[one]! < (ROMAN_VALUES[text[i + 1]!] ?? 0) ? -1 : 1), 0);
const ROMAN_VALUES: Record<string, number> = { i: 1, v: 5, x: 10 };
const ALONE = new RegExp(`^(?:${PAGE_NUMBER})$`);
/** The number of its page and a title on one line. */
const LEADING = new RegExp(`^(${PAGE_NUMBER})[\\s.．·…⋯]+(?=\\S)(\\D.*)$`);
/** The number of a page in Chinese, as 一二三 or 一百二十三. */
const HAN_NUMBER = "[〇零○一二三四五六七八九十百]{1,5}";
const HAN_ALONE = new RegExp(`^${HAN_NUMBER}$`);
export const HAN_LEADING = new RegExp(`^(${HAN_NUMBER})[\\s.．·…⋯]+(\\S.*)$`);

/** The number of a page, whose zero may be set as a circle. */
export const pageOf = (text: string): number => parseChineseNumber(text.replace(/○/g, "〇"))!;

/** A number on the list, with the title that is on one line with it. */
interface Numbered {
  at: number;
  n: number;
  title?: string;
}

/** A title of the list as its page has it, and the lines of the list that say it. */
interface Match {
  /** The number it was found by. */
  by: Numbered;
  title: number[];
  parts: number[];
  page: number;
  /** Whether it is a preface or the like, or the list labels it so. */
  isMatter: boolean;
}

/** The name of a part on the list, by its first line, and the words and the letters of all of it. */
interface Head {
  at: number;
  text: string;
  letters: string;
}

/** The name of a part as the book has it. */
interface Part {
  own: number[];
  head: Head;
}

/** Finds a list of contents whose page numbers stand apart from its titles, by looking the titles up on the pages it names. */
export function pagedContents(infos: ParaInfo[], paragraphs: BookPara[], print: PrintedPage[], names: string[], { body, isVertical }: { body: number; isVertical: boolean }): PagedContents {
  const pages = new Map<number, number[]>();
  paragraphs.forEach(({ page }, at) => append(pages, page, at));
  const lettersAt = infos.map(({ text }) => (text.length <= TITLE_CHARS * 2 ? titleKey(text) : ""));
  const writtenAt = infos.map(({ text }) => (text.length <= TITLE_CHARS * 2 ? lettersOf(text) : ""));
  /** The letters of each line with its number as one sign, and as they are, for a number that is on several lines. */
  const forms = [lettersAt, writtenAt];
  const lettersIn = (form: string[], own: number[]): string => own.map((at) => form[at]!).join("");
  /** How many of some lines say a name, 0 where they do not. */
  const countOf = (own: number[], letters: string): number => Math.max(...forms.map((form) => own.findIndex((_, n) => lettersIn(form, own.slice(0, n + 1)) === letters) + 1));
  const sizeAt = (at: number): number => infos[at]!.fontSizePt ?? 0;
  const across = (at: number): number | null => {
    const { place } = paragraphs[at]!;
    return place && (isVertical ? print[place.page]!.x[place.at]! : print[place.page]!.y[place.at]!);
  };

  const found: { own: number[]; page: number; isMatter: boolean; size: number; by: number[]; text: string }[] = [];
  const out: PagedContents = { paragraphs: new Set(), titles: [], missed: [], labels: new Set(), authors: new Set(), over: new Set(), unsure: new Set() };
  const used = new Set<number>();
  const listed: number[] = [];
  /** The numbers of a paragraph that has nothing else, which may be those of several lines, as 164 170 177. */
  const numbersIn = ({ text, inTable }: ParaInfo, is: RegExp): number[] => {
    const own = inTable ? [] : text.trim().split(/\s+/);
    if (own.length === 1 && ROMAN_ALONE.test(own[0]!)) return [ofRoman(own[0]!)];
    return own.every((one) => is.test(one)) ? own.map(pageOf) : [];
  };
  const numbersAt = infos.map((info) => numbersIn(info, ALONE));
  /** The pages whose numbers are in Chinese, as those of its chapters may be where there are others. */
  const inHan = new Set<number>();
  for (const [page, own] of pages) {
    if (own.some((at) => /\d/.test(plainDigits(infos[at]!.text)) && infos[at]!.text.length <= TITLE_CHARS)) continue;
    const found = own.map((at) => ({ at, numbers: numbersIn(infos[at]!, HAN_ALONE) })).filter(({ numbers }) => numbers.length);
    inHan.add(page);
    if (new Set(found.flatMap(({ numbers }) => numbers)).size >= NUMBERS) for (const { at, numbers } of found) numbersAt[at] = numbers;
  }
  const isNumber = (at: number): boolean => numbersAt[at]!.length > 0;
  /** The pages of a number, which the text may begin again after the front matter. */
  const targetsOf = (named: number): number[] => names.flatMap((name, target) => ((/^\d+$/.test(name) ? Number(name) : ROMAN_ALONE.test(name) ? ofRoman(name) : NaN) === named ? [target] : []));
  /** What some lines of the list may say of a title, each by its letters. */
  const sayings = (parts: number[], text: string): { parts: number[]; letters: string }[] => [...new Set(sayingsOf(text).flatMap((one) => [titleKey(one), lettersOf(one)]))].filter(Boolean).map((letters) => ({ parts, letters }));
  /** A title that print could not place, and so is still at the end of the page before its own. */
  const strayOf = (page: number, targets: number[], said: { parts: number[]; letters: string }[]): { target: number; title: number[]; parts: number[]; size: number; length: number } | undefined =>
    targets.flatMap((target) => {
      const at = target - 1 === page ? undefined : pages.get(target - 1)?.filter((one) => infos[one]!.text).at(-1);
      const same = at === undefined || paragraphs[at]!.place || infos[at]!.inTable || out.paragraphs.has(at) ? undefined : said.find(({ letters }) => letters === lettersAt[at]);
      return same ? [{ target, title: [at!], parts: same.parts, size: sizeAt(at!), length: same.letters.length }] : [];
    })[0];
  /** What the pages open with of the titles beside the numbers on a page, or on one line with them. */
  const matchesOf = (page: number, texts: number[], numbers: Numbered[]): Match[] => {
    const all = numbers.flatMap((by): Match[] => {
      const { at: number, n: named, title: inLine } = by;
      const targets = targetsOf(named).filter((target) => target !== page);
      // Nothing tells the lines of several in one paragraph.
      const line = numbersAt[number]!.length > 1 ? null : across(number);
      const isNear = (at: number): boolean => line === null || across(at) === null || Math.abs(across(at)! - line) <= LINE * sizeAt(at);
      // Over the name of a chapter its number may have a line, which that of its page is on.
      const beside = inLine ? [number] : texts.filter(isNear);
      const near = [...new Set(beside.flatMap((at) => (isLabel(infos[at]!.text) && texts.includes(at + 1) && !isLabel(infos[at + 1]!.text) ? [at, at + 1] : [at])))];
      const said = inLine ? sayings([number], inLine) : near.flatMap((at) => {
        const both = [at - 1, at + 1].filter((one) => texts.includes(one) && paragraphs[one]!.story === paragraphs[at]!.story && (sizeAt(one) === sizeAt(at) || isLabel(infos[Math.min(one, at)]!.text))).map((one) => [one, at].sort((a, b) => a - b));
        return [[at], ...both].flatMap((parts) => (parts.every((one) => lettersAt[one]) ? sayings(parts, parts.map((one) => infos[one]!.text).join(" ")) : []));
      });
      const openings = targets.map((target) => ({ target, opening: (pages.get(target) ?? []).filter((at) => infos[at]!.text && !infos[at]!.inTable).filter((at, i) => i < OPENING || sizeAt(at) >= body * LARGER) }));
      const options = openings.flatMap(({ target, opening }) => opening.flatMap((_, i) =>
        Array.from({ length: PARTS }, (_, n) => opening.slice(i, i + n + 1)).filter((title, n) => title.length === n + 1 && title.every((at) => lettersAt[at])).flatMap((title) => forms.filter((form, n) => !n || title.some((at) => form[at] !== lettersAt[at])).flatMap((form) => {
          const letters = lettersIn(form, title);
          // What stands under the name of a preface is of its title only where the list says it all.
          if (title.length > 1 && isMatter(infos[title[0]!]!) && !said.some((one) => one.letters === letters)) return [];
          const head = form[title[0]!]!;
          // The number tells a chapter whose name the list has in a few other letters, and a preface may be called by more of the word.
          const isNumbered = title.length > 1 && parseChineseNumber(head) !== null;
          const name = letters.slice(head.length);
          const almost = isNumbered ? said.find((one) => one.letters.startsWith(head) && isAlmost(one.letters.slice(head.length), name)) : isMatter(infos[title[0]!]!) ? said.find((one) => one.letters === letters.replace(/(?<=^序)[言文]$/, "")) : title.length === 1 ? said.find((one) => isSameChapter(one.letters, letters)) : undefined;
          const exact = said.find((one) => {
            // What follows is within the paragraph that the title ends in.
            const isWithin = letters.length - one.letters.length < form[title.at(-1)!]!.length;
            const rest = isWithin && letters.startsWith(one.letters) ? letters.slice(one.letters.length) : null;
            // The page may name the author after the title, and the list say the title in another language too.
            const isPreface = title.length === 1 && isMatter(infos[title[0]!]!) && one.letters.startsWith(letters);
            const more = isPreface ? one.letters.slice(letters.length) : "";
            return (one.letters.length === letters.length && sortedLetters(one.letters) === sortedLetters(letters)) || (rest && texts.some((at) => form[at] === rest)) || (more && (/^[a-z]+$/i.test(more) || opening.some((at) => at > title[0]! && form[at] === more)));
          });
          const same = exact ?? almost;
          return same ? [{ target, title, parts: same.parts, size: Math.max(...title.map(sizeAt)), length: letters.length, isExact: exact !== undefined }] : [];
        })),
      ));
      const [best = strayOf(page, targets, said)] = options.sort((a, b) => Number(b.isExact) - Number(a.isExact) || b.size - a.size || b.length - a.length);
      const next = best && best.title.at(-1)! + 1;
      // What a preface is called may have its own title after a colon, which the list leaves out.
      if (best && next && next < infos.length && best.title.length === 1 && isMatter(infos[next - 1]!) && /[：:]\s*$/.test(infos[next - 1]!.text) && lettersAt[next] && infos[next]!.text.length <= TITLE_CHARS && paragraphs[next]!.page === best.target && paragraphs[next]!.story === paragraphs[next - 1]!.story && sizeAt(next) === sizeAt(next - 1) && sizeAt(next) >= body * LARGER) best.title.push(next);
      // Whoever the list names after a title, and the page with what they are on a line of its own, is none.
      const signer = best && lettersOf((inLine ? [inLine] : best.parts.map((at) => infos[at]!.text)).map((text) => signedEntry(text)?.author ?? "").find(Boolean) ?? "");
      const under = best && best.title.at(-1)! + 1;
      const own = (signer && under && paragraphs[under]?.page === best.target && infos[under]!.text.trim()) || "";
      if (own.length <= TITLE_CHARS && IN_BRACKETS.test(own) && lettersOf(own.replace(IN_BRACKETS, "")) === signer) out.authors.add(under!);
      return best ? [{ by, title: best.title, parts: best.parts, page: best.target, isMatter: [best.title[0]!, ...(line === null ? [] : near.filter((at) => across(at) !== null))].some((at) => isMatter(infos[at]!)) }] : [];
    });
    // One at the end of the page before is of no second number.
    const matches = all.filter(({ title: [first], page: target }, i) => paragraphs[first!]!.page === target || !all.some((one, n) => n !== i && one.title[0] === first));
    // A piece may be called by a year, as 一九八四.
    const isChapterNumber = (text: string): boolean => isNumberLine(text) && !/^\s*[〇零一二三四五六七八九]{4}\s*$/.test(text);
    /** Whether the second line of a title is but a name, set otherwise than the first. */
    const isSigned = ({ title: [first, second] }: Match): boolean => second !== undefined && NAMES.test(infos[second]!.text.trim()) && !isMatter(infos[first!]!) && !isChapterNumber(infos[first!]!.text) && sizeAt(second) <= sizeAt(first!) && (infos[first!]!.styleName !== infos[second]!.styleName || sizeAt(first!) !== sizeAt(second));
    if (matches.filter(isSigned).length < SIGNED) return matches;
    return matches.map((one) => {
      if (!isSigned(one)) return one;
      out.authors.add(one.title[1]!);
      return { ...one, title: one.title.slice(0, 1) };
    });
  };
  /** Takes a page of the list, up to where a text of the book begins under it. */
  const take = (own: number[], matches: Match[], numbers: Numbered[]): void => {
    const known = new Set(matches.map(({ by }) => by));
    /** Whether a number is of the chapters, which are counted from one in a column of their own beside that of the pages. */
    const isCounter = (at: number): boolean => {
      const { story } = paragraphs[at]!;
      const column = numbers.filter((one) => !one.title && paragraphs[one.at]!.story === story);
      return column.length >= NUMBERS && column.every(({ n }, i) => n === i + 1) && [...known].some((one) => paragraphs[one.at]!.story !== story);
    };
    // A Roman number that is beside no title is of the page the list is on.
    for (const one of numbers) if (!known.has(one) && !isCounter(one.at) && (one.n >= 0 || one.title)) out.missed.push({ page: paragraphs[one.at]!.page, targets: targetsOf(one.n), text: one.title ? `${one.title} ${one.n}` : infos[one.at]!.text.trim() });
    for (const { by, title, parts, page: target, isMatter: isApart } of matches) {
      found.push({ own: title, page: target, isMatter: isApart, size: Math.max(...parts.map(sizeAt)), by: parts, text: by.title ?? infos[parts[0]!]!.text });
      for (const at of parts) used.add(at);
    }
    const end = own.map((at) => used.has(at) || isNumber(at)).lastIndexOf(true) + 1;
    const list = own.slice(end).some((at) => infos[at]!.text.length > TITLE_CHARS) ? own.slice(0, end) : own;
    listed.push(...list.filter((at) => !isNumber(at) && lettersAt[at]));
    // A title may ask or call out, which no remark under a list does.
    for (const at of list) if (infos[at]!.text.length <= TITLE_CHARS && !/。\s*$/.test(infos[at]!.text)) out.paragraphs.add(at);
  };

  const aloneAt = (at: number): Numbered[] => numbersAt[at]!.map((n) => ({ at, n }));
  /** The number that a line begins with, and the title after it. */
  const leadingAt = (at: number): Numbered[] => {
    const [, n, title] = (!infos[at]!.inTable && lettersAt[at] && (inHan.has(paragraphs[at]!.page) ? HAN_LEADING : LEADING).exec(plainDigits(infos[at]!.text))) || [];
    return n && title ? [{ at, n: pageOf(n), title }] : [];
  };
  const trailingAt = (at: number): Numbered[] => {
    const [, title, n] = (!infos[at]!.inTable && lettersAt[at] && IN_LINE.exec(plainDigits(infos[at]!.text))) || [];
    return title ? [{ at, n: Number(n), title }] : [];
  };
  /** Whether the list has the numbers ahead of its titles. */
  let isLed = false;
  const proved: number[] = [];
  for (const [page, own] of pages) {
    const alone = own.flatMap(aloneAt);
    // Where every line has its number ahead of the title, only the pages tell that from the number of a chapter.
    const numbers = new Set(alone.map(({ n }) => n)).size < NUMBERS ? own.flatMap(leadingAt) : alone;
    if (new Set(numbers.map(({ n }) => n)).size < NUMBERS) continue;
    const texts = own.filter((at) => !isNumber(at) && lettersAt[at]);
    const matches = matchesOf(page, texts, numbers);
    if (matches.length < NUMBERS || matches.length < numbers.length * VERIFIED) {
      // Those of a page in Chinese may well be of its chapters.
      if (numbers !== alone || inHan.has(page)) continue;
      // Labels on a map are many short lines with numbers too, but over text.
      const isList = numbers.length >= NUMBERS_ALONE && texts.length >= numbers.length && own.filter((at) => !isNumber(at) && (infos[at]!.text.length > TITLE_CHARS || PROSE.test(infos[at]!.text))).length <= REMARKS;
      if (isList) for (const at of own) out.unsure.add(at);
      continue;
    }
    take(own, matches, numbers);
    proved.push(page);
    if (numbers !== alone) isLed = true;
  }
  // The list may go on over the pages beside, with too few numbers to tell by themselves.
  for (const [from, step] of proved.flatMap((page) => [[page, 1], [page, -1]] as const)) {
    for (let page = from + step; pages.has(page) && !proved.includes(page); page += step) {
      const own = pages.get(page)!;
      const numbers = own.flatMap((at) => (isNumber(at) ? aloneAt(at) : isLed ? leadingAt(at) : trailingAt(at)));
      const matches = matchesOf(page, own.filter((at) => !isNumber(at) && lettersAt[at]), numbers);
      const lines = own.filter((at) => infos[at]!.text);
      // The title of the list may have a page to itself.
      if (lines.length && lines.every((at) => CONTENTS.test(infos[at]!.text))) for (const at of lines) out.paragraphs.add(at);
      if (!matches.length || matches.length < numbers.length * VERIFIED) {
        // It may be of the list all the same, with lines as short as those before.
        const isLike = new Set(numbers.map(({ n }) => n)).size >= NUMBERS && lines.every((at) => infos[at]!.text.length <= TITLE_CHARS && !PROSE.test(infos[at]!.text));
        if (isLike) for (const at of own) out.unsure.add(at);
        break;
      }
      take(own, matches, numbers);
      proved.push(page);
      for (const at of own) out.unsure.delete(at);
    }
  }
  if (!found.length) return out;

  /** Where the first letter of a line of the list is down the page, or across it where text is set vertically, and where the last one is. */
  const spanOf = (at: number): [number, number] | null => {
    const { place } = paragraphs[at]!;
    if (!place) return null;
    const along = print[place.page]?.[isVertical ? "x" : "y"];
    const [from, to] = [along?.[place.at], along?.[place.at + lettersOf(infos[at]!.text).length - 1]];
    return from === undefined || to === undefined ? null : isVertical ? [-from, -to] : [from, to];
  };
  /** How many of the pieces after the name of a part are of it: all, but for those with no number that the list sets well apart from the last numbered one, be there some with none between these, as an interlude. */
  const endOf = (all: { by: number[]; text: string }[]): number => {
    const numbers = all.map(({ text }) => parseChineseNumber(ORDINAL.exec(plainDigits(text))?.[1] ?? ""));
    const counted = numbers.filter((n) => n !== null);
    const count = numbers.lastIndexOf(counted.at(-1) ?? null) + 1;
    if (counted.length < COUNTED || count === all.length || counted.some((n, i) => i > 0 && n !== counted[i - 1]! + 1)) return all.length;
    const gaps = all.slice(1, count + 1).map(({ by }, i) => {
      const before = all[i]!.by.at(-1)!;
      const [last, next] = [spanOf(before), spanOf(by[0]!)];
      return last && next && paragraphs[before]!.page === paragraphs[by[0]!]!.page ? next[0] - last[1] : null;
    });
    const usual = gaps.slice(0, -1).filter((gap) => gap !== null);
    const gap = gaps.at(-1);
    return usual.length && gap && gap > APART * Math.max(...usual) ? count : all.length;
  };

  // The names of parts have no number, and stand on a page of their own ahead of the first piece.
  const heads = listed.flatMap((at, i): Head[] => Array.from({ length: HEAD_LINES }, (_, n) => listed.slice(i, i + n + 1)).filter((own, n) => own.length === n + 1 && own.every((one) => !used.has(one) && paragraphs[one]!.page === paragraphs[at]!.page && sizeAt(one) === sizeAt(at))).flatMap((own) => [...new Set(forms.map((form) => lettersIn(form, own)))].map((letters) => ({ at, text: own.map((one) => infos[one]!.text.trim()).join(" "), letters })))).filter(({ letters }) => letters.length > 1);
  const pieces = [...new Map(found.map((one) => [one.own[0]!, one])).values()].sort((a, b) => a.own[0]! - b.own[0]!);
  // Or no page at all, and are printed small over the title of each piece.
  const labelOf = ({ own: [first] }: { own: number[] }): Part | null => {
    const { page } = paragraphs[first!]!;
    const over = (pages.get(page) ?? []).filter((at) => at < first! && infos[at]!.text && !infos[at]!.inTable);
    const head = over.length === 1 ? heads.find(({ letters }) => countOf(over, letters)) : undefined;
    return head === undefined ? null : { own: [over[0]!], head };
  };
  const titlesOfPieces = new Set(pieces.flatMap(({ own }) => own));
  /** Whether a page has but the name of a part, which need not be large there, or that and a title under it, in smaller letters or of a piece. */
  const isDivider = (at: number, letters: string): boolean => {
    const own = pages.get(paragraphs[at]!.page)!.filter((one) => infos[one]!.text || infos[one]!.inTable);
    const count = countOf(own, letters);
    const [under, ...more] = own.slice(count);
    return own[0] === at && count > 0 && !more.length && (under === undefined || (!infos[under]!.inTable && infos[under]!.text.length <= TITLE_CHARS && !PROSE.test(infos[under]!.text) && (titlesOfPieces.has(under) || (sizeAt(under) < sizeAt(at) && sizeAt(at) > body))));
  };
  let last = "";
  const parts = pieces.flatMap((piece, i): Part[] => {
    const { page } = piece;
    const from = Math.max(page - AHEAD, (pieces[i - 1]?.page ?? -1) + 1);
    const ahead = heads.flatMap((head) =>
      Array.from({ length: Math.max(page - from, 0) }, (_, n) => pages.get(from + n) ?? []).flat()
        .flatMap((at) => {
          if (!lettersAt[at] || !forms.some((form) => head.letters.startsWith(form[at]!))) return [];
          const isAlone = isDivider(at, head.letters);
          const own = Array.from({ length: HEAD_LINES * 2 }, (_, n) => at + n).filter((one) => paragraphs[one]?.page === paragraphs[at]!.page && lettersAt[one] && !out.paragraphs.has(one) && (sizeAt(one) >= body * LARGER || isAlone)).slice(0, HEAD_LINES);
          const count = countOf(own, head.letters);
          return count && own[0] === at && infos.slice(at, own[count - 1]! + 1).filter(({ text }) => text).length === count ? [{ own: own.slice(0, count), head }] : [];
        }),
    );
    const [best = labelOf(piece)] = ahead.sort((a, b) => sizeAt(b.head.at) - sizeAt(a.head.at) || b.head.letters.length - a.head.letters.length || sizeAt(b.own[0]!) - sizeAt(a.own[0]!));
    // Each piece of a part may be labelled with its name.
    const isNew = best !== null && lettersOf(best.head.text) !== last;
    if (best && !isNew) for (const at of best.own) out.labels.add(at);
    if (best) last = lettersOf(best.head.text);
    return isNew ? [best] : [];
  });
  const under = parts.map(({ own: [at] }, i) => pieces.filter((one) => (!one.isMatter || labelOf(one)) && one.own[0]! > at! && one.own[0]! < (parts[i + 1]?.own[0] ?? Infinity)));
  // What follows the last of a part may stand apart from it.
  for (const all of under) all.splice(endOf(all));
  // A part of one piece may be only what that is called by, unless the list sets it larger.
  const isLarger = parts.length > 0 && parts.every(({ head }) => sizeAt(head.at) > Math.max(...pieces.map(({ size }) => size)));
  const lower = new Set(isLarger || under.some((own) => own.length > 1) ? under.flat() : []);
  // One without a page is a title only over what is under it.
  const named = parts.filter(({ own: [at] }, i) => sizeAt(at!) >= body * LARGER || under[i]!.some((one) => lower.has(one)));
  out.titles = [...named.map(({ own, head }) => ({ own, level: 1 as Level, text: head.text })), ...pieces.map((one) => ({ own: one.own, level: (lower.has(one) ? 2 : 1) as Level, text: one.by.map((at) => infos[at]!.text.trim()).join(" ") }))].sort((a, b) => a.own[0]! - b.own[0]!);
  // An afterword or the like may have no number on the list, or not be on it: where one page alone after all the pieces of the parts opens with its name, or where it is set as the names of the parts are.
  const known = new Set(out.titles.flatMap(({ own }) => own));
  const openings = [...pages.values()].flatMap((own) => own.find((one) => infos[one]!.text) ?? []).filter((at) => !out.paragraphs.has(at) && lettersAt[at] && sizeAt(at) >= body);
  const isMatterAt = (at: number): boolean => isMatter({ text: infos[at]!.text.replace(/\s+/g, "") });
  const setAs = (at: number): string => `${infos[at]!.styleName}|${sizeAt(at)}`;
  const looks = new Set(parts.map(({ own: [at] }) => setAs(at!)));
  const unnumbered = parts.length ? listed.filter((at) => !used.has(at)) : [];
  const matters = openings.filter((at) => {
    if (known.has(at)) return false;
    // Afterwords to two books are told apart by the names of those, where the list has them.
    const form = [writtenAt, lettersAt].find((own) => own[at] && unnumbered.some((one) => own[one] === own[at]));
    const isListed = form !== undefined && openings.filter((one) => form[one] === form[at]).length === 1;
    const isAsParts = parts.length > 1 && looks.size === 1 && looks.has(setAs(at));
    return isAsParts ? isListed || isMatterAt(at) : isListed && isMatterAt(at) && at > pieces.at(-1)!.own[0]!;
  }).map((at) => ({ own: [at], level: 1 as Level }));
  out.titles = [...out.titles, ...matters].sort((a, b) => a.own[0]! - b.own[0]!);
  const titled = new Set(out.titles.flatMap(({ own }) => own));
  for (const { own: [first] } of pieces) {
    const { page, story } = paragraphs[first!]!;
    const isApart = (at: number): boolean => paragraphs[at]!.isPlaced && paragraphs[at]!.story !== story && !titled.has(at) && !out.labels.has(at) && sizeAt(at) <= sizeAt(first!) && !isNumberLine(infos[at]!.text) && !isNumberedTitle(infos[at]!.text);
    for (const at of pages.get(page)!) if (at < first! && isApart(at)) out.over.add(at);
  }
  return out;
}
