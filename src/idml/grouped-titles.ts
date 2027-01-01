import type { ParaInfo } from "../types.js";
import { bodyLook, type Level } from "./headings.js";
import { mainOf } from "./lists.js";
import type { PossibleTitles } from "./possible.js";
import { lettersOf } from "./print.js";
import type { BookPara } from "./read.js";
import type { RepeatedTitles } from "./repeated-titles.js";
import { textOf } from "./stories.js";
import { DEEPEST } from "./title-groups.js";

/** So many lines, in so many chapters, are no chance, nor is a style that so many titles have that are sure. */
const [LINES, CHAPTERS, STYLED] = [10, 5, 3];
/** Two sizes this near are one. */
const SAME = 0.05;
/** What begins a part of a part, as a. or （1）. */
const LISTED = /^\s*[（(]?(?:[a-z]|[ivx]{1,4}|\d{1,2})[)）.．、]\s*\S/i;

/** Whether most of the letters are bold, by the paragraph or by its runs. */
function isBold({ bold, inlines }: BookPara): boolean {
  const letters = new Map<boolean, number>();
  for (const one of inlines) if (one.kind === "text") letters.set(one.marks.bold, (letters.get(one.marks.bold) ?? 0) + one.text.trim().length);
  return bold || mainOf(letters) === true;
}

/**
 * Makes titles of those that may be, where all there is to tell says so at once: many lines in a style that sure titles have too, all through the book,
 * bolder than the text, no two saying the same, and each right over text longer than itself in another style.
 * Those that are not bold are a level under the bold ones, where each is listed and after one of these. A group that misses any of it stays as it is, as does one with any of `plain`, which were titles by their style and are none.
 * Set on `infos`. Gives the groups made so, and those left.
 */
export function settleGroupedTitles(infos: ParaInfo[], paragraphs: BookPara[], possible: PossibleTitles[], plain: ReadonlySet<number> = new Set()): { made: RepeatedTitles[]; left: PossibleTitles[] } {
  const { size: body, bold: bodyBold } = bodyLook(infos);
  const made: RepeatedTitles[] = [];
  if (!body || bodyBold === "true") return { made, left: possible };
  const isBody = (at: number): boolean => Math.abs((paragraphs[at]!.size ?? 0) / body - 1) < SAME && !isBold(paragraphs[at]!);
  const titles = infos.flatMap(({ headingLevel, index }) => (headingLevel ? [index] : []));
  /** The last title before each paragraph, which its chapter is known by. */
  const chapterOf = new Map<number, number>();
  let chapter = -1;
  for (const { headingLevel, index } of infos) {
    chapterOf.set(index, chapter);
    if (headingLevel) chapter = index;
  }
  const left = possible.filter(({ own }) => {
    const { styleName } = paragraphs[own[0]!]!;
    const inGroup = new Set(own);
    if (own.length < LINES || !styleName || own.some((at) => plain.has(at)) || own.some((at) => paragraphs[at]!.styleName !== styleName)) return true;
    if (titles.filter((at) => paragraphs[at]!.styleName === styleName).length < STYLED) return true;
    if (new Set(own.map((at) => lettersOf(textOf(paragraphs[at]!)))).size < own.length) return true;
    const isOver = (at: number): boolean => {
      const next = paragraphs[at + 1];
      return !!next && !inGroup.has(at + 1) && !infos[at + 1]!.headingLevel && !next.isPicture && !next.isCaption && next.table === null && next.styleName !== styleName && isBody(at + 1) && textOf(next).trim().length > textOf(paragraphs[at]!).trim().length;
    };
    if (!own.every(isOver)) return true;
    const chapters = new Set(own.map((at) => chapterOf.get(at)!));
    const levels = new Set([...chapters].map((at) => infos[at]?.headingLevel ?? 0));
    if (chapters.size < CHAPTERS || levels.size !== 1) return true;
    const level = [...levels][0]! + 1;
    const bold = own.filter((at) => isBold(paragraphs[at]!));
    const lesser = own.filter((at) => !bold.includes(at));
    const isUnder = (at: number): boolean => LISTED.test(textOf(paragraphs[at]!)) && bold.some((one) => one < at && chapterOf.get(one) === chapterOf.get(at));
    if (level < 2 || bold.length * 2 <= own.length || !lesser.every(isUnder) || level + (lesser.length ? 1 : 0) > DEEPEST) return true;
    for (const [i, group] of [bold, lesser].entries()) {
      if (!group.length) continue;
      made.push({ level: (level + i) as Level, own: group });
    }
    return false;
  });
  // Only now, as one group is no chapter of another.
  for (const { level, own } of made) for (const at of own) infos[at]!.headingLevel = level;
  return { made, left };
}
