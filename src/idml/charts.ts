import type { PdfPictures } from "../tables/pdf.js";
import type { Diagram } from "./diagrams.js";
import { areaOf, around, clipped, grown, joinedBy, onTrimmed, overlap, type Layout } from "./layout.js";
import { append } from "./lists.js";
import { ARROWS } from "./order.js";
import { letterBox, lettersOf, type PrintedPage } from "./print.js";
import type { BookPara } from "./read.js";
import { textOf } from "./stories.js";
import type { Box } from "./types.js";

/** Boxes and the arrows between them stand no further apart than this, in points. */
const NEAR = 14;
/** What is written beside an arrow may begin this far out of all that is drawn, in points. */
const BESIDE = 6;
/** What takes this much of the page is its ground. */
const GROUND = 0.6;
/** A box with words in it is at the least this large, in points. */
const LEAST = 9;
/** The head of an arrow that is drawn is no larger than this, in points, and no smaller than a dot. */
const HEAD = [2, 8] as const;
/** A line is no thicker than this, in points. */
const THIN = 1.5;
/** So many letters at the most are in each paragraph of a box. */
const NAME_LETTERS = 24;
const SENTENCE = /[。！？!?；;]\s*$/;

/**
 * Finds the charts of boxes or rings with arrows from one to the next that are set within the text: the words in each
 * are in a small frame anchored in it, and the arrows may be signs typed on a line, which mean nothing apart.
 */
export function chartsIn({ paragraphs, layout, print, offset, body, isVertical, isOther }: {
  paragraphs: BookPara[]; layout: Layout; print: PrintedPage[]; offset: number; body: number; isVertical: boolean;
  /** What is known as something else, or is in another picture. */
  isOther: (index: number) => boolean;
}, found: PdfPictures[]): Diagram[] {
  const stories = new Map<string, number[]>();
  paragraphs.forEach(({ story }, index) => append(stories, story, index));
  const isName = (index: number): boolean => {
    const para = paragraphs[index]!;
    const { length } = lettersOf(textOf(para));
    return !para.isPicture && para.table === null && length <= NAME_LETTERS && !SENTENCE.test(textOf(para)) && !para.inlines.some(({ kind }) => kind !== "text") && !isOther(index);
  };
  const named = [...stories.values()].filter((own) => own.every(isName)).map((own) => ({ own, page: paragraphs[own[0]!]!.page, text: own.map((index) => lettersOf(textOf(paragraphs[index]!))).join("") })).filter(({ text }) => text);
  const used = new Set<number>();
  return print.flatMap((printed, at): Diagram[] => {
    const page = at - offset;
    const [size, pictures] = [layout.pages[page], found[printed.number - 1]];
    if (!size || !pictures) return [];
    const whole = { x0: 0, y0: 0, x1: size.width, y1: size.height };
    const lines = [...(pictures.drawings ?? []), ...(pictures.rules ?? [])].map((one) => clipped(onTrimmed(one, printed), whole))
      .filter((box) => box.x1 >= box.x0 && box.y1 >= box.y0 && box.x1 - box.x0 + box.y1 - box.y0 > 1 && areaOf(box) < GROUND * areaOf(whole));
    return joinedBy(lines.map((box) => ({ box })), (a, b) => ({ box: around(a.box, b.box) }), NEAR).flatMap(({ box }) => chartOf(box) ?? []);

    function chartOf(box: Box): Diagram | null {
      const inside = (one: Box): number[] => printed.x.flatMap((x, i) => (x > one.x0 && x < one.x1 && printed.y[i]! > one.y0 && printed.y[i]! < one.y1 ? [i] : []));
      const parts = lines.filter((one) => overlap(grown(one, 1), box) > 0);
      // One ring may be drawn twice, and some boxes are within others.
      const boxes = joinedBy(parts.filter((one) => Math.min(one.x1 - one.x0, one.y1 - one.y0) >= LEAST && inside(one).length).map((one) => ({ box: one })), (a, b) => ({ box: around(a.box, b.box) }), 0);
      if (boxes.length < 2) return null;
      // What is further out is of it where that is all names as well.
      const [own] = [NEAR, BESIDE].flatMap((room) => { const letters = inside(grown(box, room)); const taken = claimed(letters); return taken ? [{ letters, taken }] : []; });
      if (!own) return null;
      const { letters, taken } = own;
      const arrows = arrowsBy(taken);
      if (!arrows.length && !parts.some((one) => isHead(one, parts))) return null;
      const words = [...new Set([...taken, ...arrows])].sort((a, b) => a - b);
      for (const index of words) used.add(index);
      const size = Math.max(...taken.map((index) => paragraphs[index]!.size ?? body));
      return { page, box: clipped(letters.map((i) => letterBox(printed.x[i]!, printed.y[i]!, size, isVertical)).reduce(around, box), whole), words, caption: [], isTable: false };
    }

    /** The lines of arrows among some paragraphs, or the nearest to them where none is, as print does not tell where a sign stands. */
    function arrowsBy(taken: number[]): number[] {
      const all = paragraphs.flatMap((para, index) => (para.page === page && ARROWS.test(textOf(para)) && textOf(para).trim() && !isOther(index) && !used.has(index) ? [index] : []));
      const [first, last] = [Math.min(...taken), Math.max(...taken)];
      const among = all.filter((index) => index > first && index < last);
      if (among.length) return among;
      const offOf = (index: number): number => Math.max(first - index, index - last);
      return all.sort((a, b) => offOf(a) - offOf(b)).slice(0, 1);
    }

    /** The paragraphs that some letters of the page are all of, or null if any is of something else. */
    function claimed(letters: number[]): number[] | null {
      let left = letters.map((i) => printed.letters[i]!).join("");
      const out: number[] = [];
      const take = (text: string, own: number[]): void => {
        const from = left.indexOf(text);
        if (from < 0) return;
        left = `${left.slice(0, from)}\n${left.slice(from + text.length)}`;
        out.push(...own);
      };
      // The longest first, as one name may be in another; and those of the page before those anchored on one beside it.
      const near = named.filter((one) => Math.abs(one.page - page) <= 1 && !one.own.some((index) => used.has(index)));
      for (const { text, own } of near.sort((a, b) => Math.abs(a.page - page) - Math.abs(b.page - page) || b.text.length - a.text.length)) take(text, own);
      if (out.length < 2) return null;
      const rest = left.replace(/\n/g, "");
      return [...rest].every((letter) => ARROWS.test(letter)) ? out : null;
    }
  });

  /** Whether a small shape is at the end of a line, as the head of an arrow is. */
  function isHead(one: Box, all: Box[]): boolean {
    const [width, height] = [one.x1 - one.x0, one.y1 - one.y0];
    if (Math.min(width, height) < HEAD[0] || Math.max(width, height) > HEAD[1]) return false;
    return all.some((line) => Math.min(line.x1 - line.x0, line.y1 - line.y0) <= THIN && Math.max(line.x1 - line.x0, line.y1 - line.y0) > 1.5 * HEAD[1] && overlap(grown(line, 1), one) > 0);
  }
}
