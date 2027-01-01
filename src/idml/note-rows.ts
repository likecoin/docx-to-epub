import { CIRCLED_SIGN, circledNumber } from "../text/note-marks.js";
import { append } from "./lists.js";

/** The signs that stand for a number, as those that a class of letters in a pattern has. */
export const STARS = "*＊※†";
/** A sign that the mark of a note may be: a number in a circle, or one or more stars. */
const SIGN = `[${STARS}]+|${CIRCLED_SIGN.source}`;
const OPENS = new RegExp(`^\\s*(${SIGN})\\s*`, "u");
const SIGNS = new RegExp(SIGN, "gu");
/** What the mark of a note stands after, and what is before a sign that is of a figure, as in 圖① but not 發表①. */
export const AFTER_WORD = /[\p{L}\p{N}」』》〉”’）)。，！？]\s*$/u;
const OF_FIGURE = /(?:^|[如見见附參参看及和與与上下左右\p{P}\s])[圖图表]\s*$/u;
/** Frames on so many pages, and so many of their notes with a mark, tell that they are of notes. */
const PAGES = 3;
const MOST = 0.8;

export interface Signed {
  /** What it is known by, whichever way it is typed. */
  sign: string;
  page: number;
}
const keyOf = (text: string): string => String(circledNumber(text) ?? text.normalize("NFKC"));

/** The sign that a note opens with. */
export function signStart(text: string): { sign: string; text: string; prefix: string } | null {
  const found = OPENS.exec(text);
  return found && found[0].length < text.length ? { sign: keyOf(found[1]!), text: found[1]!, prefix: found[0] } : null;
}

/** The signs of a paragraph that may be marks of notes. */
export function signMarks(text: string): { sign: string; text: string; at: number }[] {
  return [...text.matchAll(SIGNS)].flatMap(({ 0: own, index: at }) => {
    const before = text.slice(0, at);
    return AFTER_WORD.test(before) && !OF_FIGURE.test(before) ? [{ sign: keyOf(own), text: own, at }] : [];
  });
}

/** The places of those of some numbers that are in each of the longest runs that only go up: of two that cross each other alone, neither is. */
function inEveryOrder(all: number[]): Set<number> {
  const up: number[] = [];
  const down: number[] = [];
  for (let i = 0; i < all.length; i += 1) up[i] = 1 + Math.max(0, ...up.filter((_, j) => all[j]! < all[i]!));
  for (let i = all.length - 1; i >= 0; i -= 1) down[i] = 1 + all.reduce((most, one, j) => (j > i && one > all[i]! ? Math.max(most, down[j]!) : most), 0);
  const longest = Math.max(0, ...up);
  const own = all.flatMap((_, i) => (up[i]! + down[i]! - 1 === longest ? [i] : []));
  return new Set(own.filter((i) => own.filter((j) => up[j] === up[i]).length === 1));
}

/**
 * Pairs notes with marks of the same sign, both in the order of the book. A note stands on the page of its mark, or at most `behind` pages after it.
 * Those of a page go with the marks since the notes before, and then those left with the marks left near them, each where there are as many of both, in their order.
 * What is still left may be of one note whose mark went over to the next page.
 */
export function pairInOrder<N extends Signed, M extends Signed>(notes: N[], marks: M[], behind: number): Map<N, M> {
  const out = new Map<N, M>();
  const used = new Set<M>();
  /** Those alone with their mark on a page, which no order has to prove. */
  const sure = new Set<N>();
  const isNear = (mark: M, note: N): boolean => mark.page <= note.page && mark.page >= note.page - behind;
  /** Pairs as many of both in their order, where each is near its own. */
  const pairAll = (own: N[], of: M[], fits = isNear): void => {
    if (own.length !== of.length || !own.every((note, i) => fits(of[i]!, note))) return;
    own.forEach((note, i) => {
      out.set(note, of[i]!);
      used.add(of[i]!);
      if (own.length === 1 && of[i]!.page === note.page) sure.add(note);
    });
  };
  const [notesOf, marksOf] = [new Map<string, N[]>(), new Map<string, M[]>()];
  for (const note of notes) append(notesOf, note.sign, note);
  for (const mark of marks) if (notesOf.has(mark.sign)) append(marksOf, mark.sign, mark);
  const pages = [...new Set(notes.map(({ page }) => page))].sort((a, b) => a - b);
  /** The page of the notes before those of a page. */
  const since = new Map(pages.map((page, i) => [page, pages[i - 1] ?? -1]));
  for (const [sign, own] of notesOf) {
    const all = marksOf.get(sign) ?? [];
    for (const page of new Set(own.map((note) => note.page))) {
      const from = Math.max(since.get(page)! + 1, page - behind);
      pairAll(own.filter((note) => note.page === page), all.filter((mark) => mark.page >= from && mark.page <= page));
    }
    const open = new Set(own.filter((note) => !out.has(note)));
    const rest = all.filter((mark) => !used.has(mark));
    for (const first of open) {
      const [some, near] = [new Set([first]), new Set<M>()];
      for (const note of some) {
        open.delete(note);
        for (const mark of rest) if (!near.has(mark) && isNear(mark, note)) {
          near.add(mark);
          for (const other of open) if (isNear(mark, other)) some.add(other);
        }
      }
      pairAll(own.filter((note) => some.has(note)), rest.filter((mark) => near.has(mark)));
    }
    const [left, free] = [own.filter((note) => !out.has(note)), rest.filter((mark) => !used.has(mark))];
    const isNext = (mark: M, note: N): boolean => mark.page === note.page + 1;
    for (const note of left) {
      const next = free.filter((mark) => isNext(mark, note));
      if (next.length === 1 && left.filter((one) => isNext(next[0]!, one)).length === 1) pairAll([note], next, isNext);
    }
  }
  // Numbers come in the same order below as above: one that does not is not certain, unless it is alone with its mark.
  const place = new Map(marks.map((mark, i) => [mark, i]));
  const counted = notes.flatMap((note) => (out.has(note) && /\d/.test(note.sign) ? [{ note, at: place.get(out.get(note)!)! }] : []));
  const unsure = counted.filter(({ note }) => !sure.has(note));
  const inOrder = inEveryOrder(unsure.map(({ at }) => at));
  const isTurned = ({ note, at }: (typeof counted)[number]): boolean => counted.some((other, i) => sure.has(other.note) && i < counted.findIndex((one) => one.note === note) !== other.at < at);
  for (const one of unsure.filter((own, i) => !inOrder.has(i) || isTurned(own))) out.delete(one.note);
  return out;
}

/** Whether frames that open with signs are of the notes of a book, by how many of those have a mark and on how many pages they stand. */
export const areNotes = (notes: Signed[], paired: number): boolean => new Set(notes.map(({ page }) => page)).size >= PAGES && paired >= MOST * notes.length;
