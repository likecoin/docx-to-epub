import type { BookPara } from "./read.js";
import { lettersOf } from "./print.js";
import { textOf } from "./stories.js";

/** What a colour or a sign stands for is a name of no more letters than this. */
const TERM_LETTERS = 8;
/** The same names come back on so many pages. */
const PAGES = 3;
/** A number, or a stop, is of a caption, and so is who a picture is from. */
const NO_TERM = /[\d０-９:：。，]|[攝摄藏]$|提供|[來来]源/u;

/** The names of a line that has nothing but such, with wide spaces between them. */
function termsOf(para: BookPara): string[] {
  if (para.table !== null) return [];
  const terms = textOf(para).split(/\u3000\s*|\s{2,}/u).map((one) => one.trim()).filter(Boolean);
  return terms.length > 1 && terms.every((one) => { const { length } = lettersOf(one); return length > 0 && length <= TERM_LETTERS && !NO_TERM.test(one); }) ? terms : [];
}

/** The lines that tell what the colours and signs of the maps of a book stand for, page after page, which are not the caption of any. */
export function legendsIn(paragraphs: BookPara[]): Set<number> {
  const lines = paragraphs.flatMap((para, index) => { const terms = termsOf(para); return terms.length ? [{ index, page: para.page, terms }] : []; });
  const pages = new Map<string, Set<number>>();
  for (const { page, terms } of lines) for (const term of terms) pages.set(term, (pages.get(term) ?? new Set()).add(page));
  const isUsual = (term: string): boolean => pages.get(term)!.size >= PAGES;
  // A name that comes back beside others that do not may be anything.
  const known = new Set(lines.filter(({ terms }) => terms.every(isUsual)).flatMap(({ terms }) => terms));
  return new Set(lines.filter(({ terms }) => terms.some((term) => known.has(term))).map(({ index }) => index));
}
