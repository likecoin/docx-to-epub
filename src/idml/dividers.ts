import type { ParaInfo } from "../types.js";
import { DATE, LARGER, NAMES, chainFrom, isMatter, isNumber, isTitleOrQuestion, type Level } from "./headings.js";
import { append } from "./lists.js";
import type { BookPara } from "./read.js";
import { textOf } from "./stories.js";
import { DEEPEST } from "./title-groups.js";

/** What someone's name never ends in, unlike that of a part. */
const PART = /[部卷輯辑篇集]\s*$/;
/** So many pages set alike are of parts, whether the printed contents has them or not. */
const ALIKE = 2;
/** The number of a chapter whose name is on the next page, and what someone says. */
const CHAPTER = /^chapter\s+\S+$/i;
const QUOTED = /^[「『“"]|[？！?!」』”"]$/;
/** What may end a book but opens none. */
const BACK = /^(?:作者簡介|作者简介|關於作者|关于作者|參考|参考|引用|延伸閱讀|延伸阅读|年表|大事[記记]|索引|註釋|注釋|注释|版權|版权)/;

/** A name may be that of a person, and a number that of the chapter after it. */
const isUnsure = ({ text }: ParaInfo): boolean => !PART.test(text) && !DATE.test(text) && (NAMES.test(text) || isNumber(text) || CHAPTER.test(text) || QUOTED.test(text));
/** A fifth level is none. */
const deeper = (level: number): Level | 0 => (level >= DEEPEST ? 0 : ((level + 1) as Level));

/**
 * Takes for titles the names of parts that the printed contents leaves out, each alone in large letters on a page before a chapter, a date too.
 * The chapters after them are a level down, but not what ends the book. Set on `infos`; gives those that only may be such, and never those in `no`.
 */
export function settleDividers(infos: ParaInfo[], paragraphs: BookPara[], { contents, joined, no, body }: { contents: ReadonlySet<number>; joined: ReadonlyMap<number, number>; no: ReadonlySet<number>; body: number }): Set<number> {
  const levelAt = (at: number): number => infos[at]!.headingLevel;
  // One set in several paragraphs is told by the first.
  const seconds = new Set(joined.values());
  const titles = infos.map(({ index }) => index).filter((at) => levelAt(at) && !seconds.has(at));
  if (!titles.length || !body) return new Set();
  const said = infos.map(({ index }) => index).filter((at) => !paragraphs[at]!.isPicture && textOf(paragraphs[at]!).trim());
  const looks = new Map<string, number[]>();
  /** The parts that are titles already, by their names. */
  const named: number[] = [];
  said.forEach((at, i) => {
    const { page, styleName, size, bold, align, isCaption, isLabel, table } = paragraphs[at]!;
    if (seconds.has(at)) return;
    const chain = chainFrom(joined, at);
    const next = said[i + chain.length];
    // What is before a preface is of the title page.
    if ([said[i - 1], next].some((one) => one !== undefined && paragraphs[one]!.page === page) || next === undefined || !levelAt(next) || isMatter(infos[next]!)) return;
    if (levelAt(at) && chain.some((one) => PART.test(infos[one]!.text))) named.push(at);
    if (contents.has(at) || no.has(at) || isCaption || isLabel || table !== null || chain.length > 1 || (size ?? 0) < body * LARGER || !isTitleOrQuestion(infos[at]!)) return;
    append(looks, [styleName, size, bold, align].join("|"), at);
  });

  const top = Math.min(...titles.map(levelAt)) as Level;
  const maybe = new Set<number>();
  /** The pages of parts, with the level of each. */
  const parts = new Map<number, Level>(named.map((at) => [at, levelAt(at) as Level]));
  const isMade = (at: number): boolean => !levelAt(at);
  for (const own of looks.values()) {
    const known = own.filter((at) => !isMade(at));
    if (own.length < ALIKE || (!known.length && own.filter((at) => isUnsure(infos[at]!)).length * 2 > own.length)) {
      for (const at of own.filter(isMade)) if (at > titles[0]!) maybe.add(at);
      continue;
    }
    const level = known.length ? (Math.min(...known.map(levelAt)) as Level) : top;
    for (const at of own) parts.set(at, isMade(at) ? level : (levelAt(at) as Level));
  }
  if (![...parts.keys()].some(isMade)) return maybe;

  const starts = [...parts.keys()].sort((a, b) => a - b);
  // What ends the book is of no part.
  const after = titles.filter((at) => at > starts.at(-1)! && levelAt(at) <= top);
  const end = after.find((_, i) => after.slice(i).every((at) => isMatter(infos[at]!) || BACK.test(infos[at]!.text))) ?? infos.length;
  const under = starts.map((at, i) => {
    const own = titles.filter((one) => one > at && one < (starts[i + 1] ?? end));
    // A higher title ends the part.
    const higher = own.findIndex((one) => levelAt(one) < parts.get(at)!);
    return higher < 0 ? own : own.slice(0, higher);
  });
  // The list may have them a level down already.
  starts.forEach((at, i) => {
    if (under[i]!.some((one) => levelAt(one) <= parts.get(at)!)) for (const one of under[i]!.flatMap((first) => chainFrom(joined, first))) infos[one]!.headingLevel = deeper(levelAt(one));
  });
  for (const [at, level] of parts) infos[at]!.headingLevel ||= level;
  return maybe;
}
