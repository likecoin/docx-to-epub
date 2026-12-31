import { LARGER, TITLE_CHARS, hasFolio, isNumber, sortedLetters } from "./headings.js";
import type { Layout } from "./layout.js";
import { append } from "./lists.js";
import { PLAIN } from "./marks.js";
import { lettersOf, type PrintedPage } from "./print.js";
import type { BookPara } from "./read.js";
import { PLAIN_LOOK } from "./looks.js";
import { textOf } from "./stories.js";
import { HEAD_LINES, NUMBERS } from "./toc.js";
import type { LeftOut } from "./types.js";

/** Puts one text after another as print has them on lines of their own. */
const joined = (texts: string[]): string => texts.reduce((all, text) => all + (/[：:，、]$/.test(all) ? "" : /[\p{Script=Latin}\d]$/u.test(all) && /^[\p{Script=Latin}\d]/u.test(text) ? " " : "\u3000") + text);

/**
 * Puts in the names of the parts that stand on pages with no other text, which InDesign has on their masters.
 * Only where the printed list of contents has the name, on lines of it that follow each other, and one page alone says it, as a head is on many.
 * Set on `paragraphs`, and taken from `leftOut`.
 */
export function addMasterParts(paragraphs: BookPara[], leftOut: LeftOut[], { print, layout, offset, body }: { print: PrintedPage[]; layout: Layout; offset: number; body: number }): void {
  const masters = leftOut.filter(({ reason, text, size }) => reason === "master" && size !== undefined && size >= body * LARGER && lettersOf(text));
  if (!masters.length) return;
  const byPage = new Map<number, string[]>();
  for (const para of paragraphs) if (para.table === null && textOf(para).trim()) append(byPage, para.page, textOf(para).trim());
  /** The names on pages with the numbers of many others, each by its letters in a fixed order, as print may draw its lines in any. */
  const names = new Map<string, { page: number; lines: string[] }>();
  for (const [page, texts] of byPage) {
    if (texts.filter((text) => isNumber(text) || hasFolio(text)).length < NUMBERS) continue;
    texts.forEach((_, i) => {
      for (let n = 1; n <= HEAD_LINES && i + n <= texts.length; n += 1) {
        const lines = texts.slice(i, i + n);
        const key = sortedLetters(lettersOf(lines.join("")));
        if (key.length <= TITLE_CHARS && !names.has(key)) names.set(key, { page, lines });
      }
    });
  }
  if (!names.size) return;
  const found = new Map<string, number[]>();
  layout.pages.forEach(({ name }, page) => {
    const letters = print[page + offset]?.letters ?? "";
    if (!letters || letters.length > TITLE_CHARS || byPage.has(page)) return;
    // The page may have its number too.
    const key = [letters, ...(name ? [letters.replace(name, "")] : [])].map(sortedLetters).find((one) => one.length > 1 && names.has(one));
    if (key !== undefined && page > names.get(key)!.page) append(found, key, page);
  });
  const used = new Set<LeftOut>();
  for (const [key, [page, ...others]] of [...found].reverse()) {
    if (others.length) continue;
    // Each line is of texts of the masters, one or more, with nothing left. Of two that say the same, the one no other name has is taken, as it is the last.
    const all = [...masters].sort((a, b) => Number(used.has(b)) - Number(used.has(a)));
    const own = names.get(key)!.lines.map((line) => {
      const letters = lettersOf(line);
      const within = new Map(all.filter((one) => letters.includes(lettersOf(one.text))).map((one) => [letters.indexOf(lettersOf(one.text)), one]));
      const sorted = [...within].sort(([a], [b]) => a - b).map(([, one]) => one);
      return sorted.map((one) => lettersOf(one.text)).join("") === letters ? sorted : null;
    });
    if (own.some((line) => line === null)) continue;
    const pieces = own.flatMap((line) => line!);
    const text = joined(own.map((line) => line!.map((one) => one.text.trim()).join("")));
    for (const piece of new Set(pieces)) if (!used.has(piece)) leftOut.splice(leftOut.indexOf(piece), 1);
    for (const piece of pieces) used.add(piece);
    const after = paragraphs.findIndex((para) => para.page > page!);
    paragraphs.splice(after < 0 ? paragraphs.length : after, 0, {
      page: page!, story: `master-${page}`, inlines: [{ kind: "text", text, marks: PLAIN }], styleName: "", size: Math.max(...pieces.map(({ size }) => size!)), bold: true, align: "align-center", look: PLAIN_LOOK, startsPage: true, blanks: 0, table: null,
      place: null, isPlaced: true, opensPage: true, isPicture: false, isCaption: false, isOfMaster: true,
    });
  }
}
