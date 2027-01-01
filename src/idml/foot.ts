import type { NoteTitle } from "../build/footnotes.js";
import { CIRCLED_SIGN, circledNumber, noteMarks, noteStart } from "../text/note-marks.js";
import type { ReportItem } from "../types.js";
import { PROSE } from "./headings.js";
import { append, pagesOf } from "./lists.js";
import { unmarked } from "./marks.js";
import { AFTER_WORD, STARS, areNotes, pairInOrder, signMarks, signStart, type Signed } from "./note-rows.js";
import { lettersOf } from "./print.js";
import type { BookPara } from "./read.js";
import { excerpt, excerptOn, isRun, joined, numberOfPara, ornamentSize, pageName, replaced, runsBefore, runsOf, splitAt, textOf } from "./stories.js";
import type { Inline, LeftOut, StoryPara, TypedNote } from "./types.js";

/** Notes are set this much smaller than the text. */
const SMALL = 0.9;
/** A note may stand this many pages after its mark, as where a picture takes the page between. */
const BEHIND = 3;
/** The notes before and after one are at most this many pages from it. */
const AROUND = 10;
/** What only the number of a note has in it. */
const NAMED = /[註注]/;
/** A number that nothing parts from the words after it, as in 3個, which is one of them. */
const JOINED = /[0-9０-９]$/;
/** So many numbers to a paragraph, one after another, are of verses. */
const VERSES = 3;
/** What a number after it is no mark of a note for: a power, the page in a list, or the verses of a scripture that opens with one. */
const NO_MARK = /[0-9A-Za-z.．…⋯·]\s*$|^\s*[0-9０-９]/;
/** The title of the notes at the end of a chapter. */
const NOTES_TITLE = /^\s*(?:[〔【［[（(]\s*)?(?:本章)?(?:[註注][釋釈解脚腳]?|附[註注]|尾[註注]|(?:end)?notes)(?:\s*[〕】］\])）])?(?:\s*[:：])?\s*$/i;
/** The ids of the notes made here begin so. */
export const TYPED = "typed-";

interface Note {
  n: number;
  page: number;
  story: string;
  paragraphs: BookPara[];
  /** What the first opens with, or the frame that has the number alone. */
  prefix: string;
  number?: BookPara;
  /** The page of the notes before it, for one known by its look, whose mark is somewhere after that. */
  since?: number;
  /** The rows the book has them in, where number and note stand side by side. */
  row?: BookPara;
}

interface Mark {
  n: number;
  para: BookPara;
  /** The page it is printed on. */
  page: number;
  at: number;
  text: string;
  /** Whether it is only small and off the line, as a power may be too. */
  isLifted: boolean;
  /** Whether it is only small, which tells little where it is alone. */
  isSmall: boolean;
  /** Whether it is set over the line as a note's is: one that is hardly off it may be anything. */
  isOver?: boolean;
  /** Whether it is but a little smaller than the text, as the number of a source beside it is too. */
  isSlight?: boolean;
  /** Whether it is a sign, as ＊, whose number is only what it is counted by. */
  isSign?: boolean;
  /** The shapes it is drawn with, which say no number themselves. */
  shapes?: Inline[];
  /** The frame of its own that has it. */
  frame?: BookPara;
}

const isRaised = ({ marks }: { marks: { position: string | null } }): boolean => marks.position === "super";

/** Whether a number is set above the line by hand, however little smaller than the words around. A comma between two parts them. */
const isOffLine = ({ text, isLifted, marks }: { text: string; isLifted?: true; marks: { position: string | null; shift?: string } }): boolean => !!isLifted || (!marks.position && marks.shift === "super" && /[0-9０-９()（）[\]［］]/.test(text));

/** What a raised 2 or 3 after it is a power of. */
export const UNIT = /(?<![A-Za-z])[A-Za-z]{1,2}$/;
/** What a number a little smaller and over the line is a power of: any number but a year. */
const BASE = /(?<![0-9０-９])(?:[0-9０-９]{1,3}|[0-9０-９]{5,})$/;
/** A bar parts the number of a note from its words. */
const BARRED = /^\s*([0-9０-９]{1,3})\s*[｜|︱]\s*(?=\S)/;

/** Whether the first words of a paragraph are set above the line. */
function opensOver(para: BookPara, like = /^/): boolean {
  const first = para.inlines.filter(isRun).find(({ text }) => text.trim());
  return !!first && (isRaised(first) || isOffLine(first)) && like.test(first.text);
}

/** The number over the line that a paragraph opens with, which is all of it: what follows at once may be a year, or 日 as of a day. */
function startOver(para: BookPara): ReturnType<typeof noteStart> {
  if (!opensOver(para)) return null;
  const runs = para.inlines.filter(isRun);
  const end = runs.findIndex((one) => one.text.trim() && !isRaised(one) && !isOffLine(one));
  const own = runs.slice(0, Math.max(end, 0)).map(({ text }) => text).join("");
  const n = /^\s*[[［（(]?\s*([0-9０-９]{1,3})\s*[\]］）)]?\s*$/.exec(own)?.[1];
  // Before a letter it may be of a name, as in ¹⁴C.
  const [space, next] = /^((?:\s*[.．、:：)）](?![0-9０-９]))?\s*)(.?)/u.exec(runsOf(para).slice(own.length))!.slice(1) as [string, string];
  return n && (/\s$/.test(own) || space || !/[A-Za-z]/.test(next)) ? { n: Number(n.normalize("NFKC")), prefix: own + space } : null;
}

/** The number a paragraph opens with as a note does. */
export function startOf(para: BookPara): ReturnType<typeof noteStart> {
  const barred = BARRED.exec(runsOf(para));
  if (barred) return { n: Number(barred[1]!.normalize("NFKC")), prefix: barred[0] };
  const over = startOver(para);
  if (over) return over;
  const start = noteStart(runsOf(para));
  return start && JOINED.test(start.prefix) && !opensOver(para) ? null : start;
}

/** Whether something is where the mark of a note on a page may be. */
const isNear = ({ page: on }: { page: number }, page: number): boolean => on <= page && on >= page - BEHIND;

/** The page that a letter of a paragraph is printed on. */
type PageOf = (para: BookPara, letter: number) => number;
const pageOfMark = (para: BookPara, at: number, pageOf: PageOf): number => pageOf(para, lettersOf(textOf({ inlines: runsBefore(para.inlines, at) })).length);

/** The numbers in circles of a paragraph, and the plain digits that stand alone where `n` tells which, as print may draw a digit in a circle by the font alone. */
function signsIn(para: BookPara, sign: RegExp, valueOf: (text: string) => number | null, pageOf: PageOf): Mark[] {
  return [...runsOf(para).matchAll(sign)].flatMap(({ 0: text, index: at }) => {
    const n = valueOf(text);
    if (n === null || !runsOf(para).slice(0, at).trim()) return [];
    return [{ n, para, page: pageOfMark(para, at, pageOf), at, text, isLifted: false, isSmall: false }];
  });
}
const DIGITS_ALONE = /(?<![\d０-９.,．，])[\d０-９]{1,2}(?![\d０-９.,．]\d?)/g;

/** The marks in circles for a titled list of notes: the last that count up from its first number, one of which may be a plain digit between its neighbours. */
function circledFor({ text, notes }: NoteList, own: ReadonlySet<BookPara>, pageOf: PageOf): Mark[] {
  const paragraphs = [...text].filter((para) => !own.has(para));
  const all = paragraphs.flatMap((para) => signsIn(para, CIRCLED_SIGN, circledNumber, pageOf));
  const from = all.map(({ n }) => n).lastIndexOf(notes[0]!.n);
  if (from < 0) return [];
  const marks = all.slice(from).filter(({ n }) => notes.some((note) => note.n === n));
  const order = new Map(paragraphs.map((para, i) => [para, i]));
  const isAfter = (a: Mark, b: Mark): boolean => order.get(a.para)! - order.get(b.para)! > 0 || (a.para === b.para && a.at > b.at);
  for (const { n } of notes) {
    const [before, after] = [marks.find((mark) => mark.n === n - 1), marks.find((mark) => mark.n === n + 1)];
    if (marks.some((mark) => mark.n === n) || !before || !after) continue;
    const found = paragraphs.slice(order.get(before.para)!, order.get(after.para)! + 1)
      .flatMap((para) => signsIn(para, DIGITS_ALONE, (digits) => Number(digits.normalize("NFKC")), pageOf))
      .filter((mark) => mark.n === n && isAfter(mark, before) && isAfter(after, mark));
    if (found.length === 1) marks.push(found[0]!);
  }
  return marks;
}

/** A shape no higher than this, in the letters around it, may be a number drawn in a circle. */
const SIGN_HIGH = 1.6;

/**
 * The marks of a titled list that are drawn as shapes, as a font may have circles for the first ten alone.
 * Only where there are as many as the numbers that the text lacks, and in reading order each comes just where one is lacking.
 */
function drawnFor({ text, notes }: NoteList, own: ReadonlySet<BookPara>, marks: Mark[], pageOf: PageOf): Mark[] {
  const known = marks.filter((mark) => text.has(mark.para) && notes.some(({ n }) => n === mark.n));
  const lacking = notes.filter(({ n }) => !known.some((mark) => mark.n === n));
  if (!known.length || !lacking.length) return [];
  const all: Omit<Mark, "n">[] = [];
  for (const para of text) {
    if (own.has(para) || para.table !== null || para.isPicture) continue;
    let at = 0;
    let last: Inline[] | undefined;
    for (const one of para.inlines) {
      if (isRun(one)) at += one.text.length;
      const [width, height] = one.kind === "graphic" && one.ornament !== null && !one.placed && !one.dot ? ornamentSize(one.ornament) : [];
      if (one.kind !== "graphic" || !width || !height || Math.max(width, height) > SIGN_HIGH * (para.size ?? 10)) last = undefined;
      else if (last) last.push(one);
      else {
        last = [one];
        if (runsOf(para).slice(0, at).trim()) all.push({ para, page: pageOfMark(para, at, pageOf), at, text: "", isLifted: false, isSmall: false, shapes: last });
      }
    }
  }
  if (all.length !== lacking.length) return [];
  const drawn = all.map((mark, i): Mark => ({ ...mark, n: lacking[i]!.n }));
  const place = new Map([...text].map((para, i) => [para, i]));
  const inOrder = [...known, ...drawn].sort((a, b) => place.get(a.para)! - place.get(b.para)! || a.at - b.at);
  return inOrder.every(({ n }, i) => i === 0 || n > inOrder[i - 1]!.n) ? drawn : [];
}

/** The numbers set above the line, or small and off it, which may refer to notes, but the one a paragraph opens with. */
function marksIn(para: BookPara, pageOf: PageOf): Mark[] {
  const runs = para.inlines.filter(isRun);
  const eachLetter = (is: (one: (typeof runs)[number]) => boolean): boolean[] => runs.flatMap((one) => Array<boolean>(one.text.length).fill(is(one)));
  const raised = eachLetter((one) => isRaised(one) || isOffLine(one) || !!one.isSmall);
  if (!raised.includes(true)) return [];
  const lifted = eachLetter(isOffLine);
  const over = eachLetter((one) => isRaised(one) || one.marks.shift === "super");
  const slight = eachLetter((one) => isOffLine(one) && !one.isLifted);
  const small = eachLetter((one) => !!one.isSmall);
  // All kinds of brackets around a raised number are as good.
  return noteMarks(runsOf(para).replace(/[〔【]/g, "［").replace(/[〕】]/g, "］"), raised).flatMap(({ n, at, mark, style }) => {
    const before = runsOf(para).slice(0, at);
    const isLifted = lifted.slice(at, at + mark.length).includes(true);
    const isSmall = small.slice(at, at + mark.length).includes(true);
    const isSlight = slight.slice(at, at + mark.length).includes(true);
    if (style !== "raised" || !before.trim() || ((isLifted || isSmall) && UNIT.test(before)) || (isSlight && BASE.test(before))) return [];
    return [{ n, para, page: pageOfMark(para, at, pageOf), at, text: runsOf(para).slice(at, at + mark.length), isLifted, isSmall, isOver: over.slice(at, at + mark.length).includes(true), isSlight }];
  });
}

/** So many small paragraphs of a look, or so many of them, that open with the number of a mark are notes, though nothing parts that from their words. */
const ALIKE = 3;
const MOST = 0.8;
function areMarked(own: boolean[]): boolean {
  const { length } = own.filter(Boolean);
  return length >= ALIKE && length >= MOST * own.length;
}
/** One that opens as a date does, as 1日本 may. */
function dayStart(para: BookPara): ReturnType<typeof noteStart> {
  const [prefix, digits] = /^\s*(\d{1,2})(?=[年月日]\p{Script=Han})/u.exec(runsOf(para)) ?? [];
  return digits ? { n: Number(digits), prefix: prefix! } : null;
}
const lookOf = ({ styleName, size }: BookPara): string => `${styleName}|${size}`;

/** Whether a paragraph opens with a number set above the line, as only a note does. */
const opensRaised = (para: BookPara): boolean => opensOver(para, /^\s*[0-9０-９]/);

/** The stories that may be of notes: their look is not of the running text. */
interface NoteStories {
  /** Those smaller than the text by little, whose first number is raised. */
  raised: ReadonlySet<string>;
  /** Those whose frames are linked from the foot of one page to that of another, with other text over them. */
  threads: ReadonlySet<string>;
}
const isSmaller = ({ size }: BookPara, body: number): boolean => !!size && size < body * SMALL;
const mayBeNote = (para: BookPara, body: number, { raised, threads }: NoteStories): boolean => (para.isPlaced || threads.has(para.story)) && (isSmaller(para, body) || (raised.has(para.story) && para.size! < body));

function noteStories(paragraphs: BookPara[], body: number, isMarked: (n: number, page: number) => boolean): NoteStories {
  const stories = new Map<string, BookPara[]>();
  for (const para of paragraphs) if (textOf(para).trim() || para.isPicture) append(stories, para.story, para);
  const raised = new Set([...stories].flatMap(([story, own]) => (own[0]!.isPlaced && opensRaised(own[0]!) && own.every(({ size }) => size !== null && size < body) ? [story] : [])));
  const threads = new Set([...stories].flatMap(([story, own]) => {
    const pages = new Set(own.map(({ page }) => page));
    if (pages.size < 2 || !own.every((para) => !para.isPlaced && !para.isPicture && para.table === null && isSmaller(para, body)) || !startOf(own[0]!)) return [];
    // The text of a page may all have begun on the one before.
    const withText = [...pages].filter((page) => paragraphs.some((para) => para.page === page && para.story !== story && !para.isPlaced && !para.isPicture && (para.size ?? 0) >= body * SMALL));
    const numbers = own.flatMap((para) => { const start = startOf(para); return start ? [isMarked(start.n, para.page)] : []; });
    return withText.length * 2 >= pages.size && areMarked(numbers) ? [story] : [];
  }));
  return { raised, threads };
}

/** The looks of the small paragraphs in frames of their own that most often open with the number of a mark before them. */
function noteLooks(paragraphs: BookPara[], body: number, isMarked: (n: number, page: number) => boolean): Set<string> {
  const looks = new Map<string, boolean[]>();
  for (const para of paragraphs) {
    if (!para.isPlaced || para.isPicture || para.isCaption || para.table !== null || para.cells || !para.styleName || !para.size || para.size >= body * SMALL || startOf(para)) continue;
    const start = listStart(para);
    if (start) append(looks, lookOf(para), isMarked(start.n, para.page));
  }
  return new Set([...looks].flatMap(([look, own]) => (areMarked(own) ? [look] : [])));
}

/** The notes typed in frames of their own, each opening with its number or beside a frame that has it. */
function notesIn(paragraphs: BookPara[], body: number, isMarked: (n: number, page: number) => boolean, looks: ReadonlySet<string>, kinds: NoteStories): Note[] {
  /** The number one opens with, by its look where nothing parts it from the words. */
  const startIn = (para: BookPara): ReturnType<typeof noteStart> => startOf(para) ?? (looks.has(lookOf(para)) ? (listStart(para) ?? dayStart(para)) : null);
  const pages = new Map<number, Map<string, BookPara[]>>();
  for (const para of paragraphs) {
    if (!mayBeNote(para, body, kinds) || para.isPicture || para.isCaption || para.table !== null || !textOf(para).trim()) continue;
    const own = pages.get(para.page) ?? new Map<string, BookPara[]>();
    pages.set(para.page, own);
    append(own, para.story, para);
  }
  const out: Note[] = [];
  const ends = new Map<string, Note>();
  for (const [page, stories] of [...pages].sort(([a], [b]) => a - b)) {
    const alone = [...stories.values()].flatMap((own) => (own.every((para) => /^\s*\d{1,3}\s*$/.test(textOf(para))) ? own : []));
    for (const [story, own] of stories) {
      if (own.some(({ cells }) => cells)) {
        for (const row of own) {
          const [number, ...parts] = row.cells ?? [];
          if (number && parts.length && /^\s*\d{1,3}\s*$/.test(textOf(number))) out.push({ n: Number(textOf(number)), page, story, paragraphs: parts, prefix: "", number, row });
        }
        continue;
      }
      if (own.length === alone.length && !alone.includes(own[0]!) && own.every((para) => para.size === alone[0]!.size && !startOf(para))) {
        const numbers = [...alone].sort((a, b) => Number(textOf(a)) - Number(textOf(b)));
        own.forEach((para, i) => out.push({ n: Number(textOf(numbers[i]!)), page, story, paragraphs: [para], prefix: "", number: numbers[i]! }));
        continue;
      }
      // The last note of a page may go on at the foot of the next.
      const before = kinds.threads.has(story) ? ends.get(story) : undefined;
      if (alone.includes(own[0]!) || (!startIn(own[0]!) && !before)) continue;
      const isKnown = !before && !startOf(own[0]!);
      /** Whether it is of a note after the last or the first of the next piece, though the text has no mark of it. */
      const isNext = (n: number, after: number): boolean => n === 1 || (n > after && n <= after + BEHIND);
      let last: Note | null = before ?? null;
      for (const para of own) {
        const start = startIn(para);
        // Numbers may begin again with a new piece, or leave out one that is elsewhere.
        if (start && (!last || start.n === last.n + 1 || ((start.n === 1 || start.n > last.n) && isMarked(start.n, page)) || (before && isNext(start.n, last.n)))) out.push((last = { n: start.n, page, story, paragraphs: [para], prefix: start.prefix, ...(isKnown && { since: -1 }) }));
        else last!.paragraphs.push(para);
      }
      if (last) ends.set(story, last);
    }
  }
  return out;
}

/**
 * Parts the notes that stand one after another in a paragraph of a small frame, each a paragraph from now on. Gives what each of those paragraphs is parted into.
 * A number begins one where it is raised, counts on from the last, comes after a sign or a space, and the text has a mark of it.
 */
function partRunIn(paragraphs: BookPara[], body: number, isMarked: (n: number, page: number) => boolean, kinds: NoteStories): string[][] {
  const parted: string[][] = [];
  for (let index = paragraphs.length - 1; index >= 0; index -= 1) {
    const para = paragraphs[index]!;
    if (!mayBeNote(para, body, kinds) || para.isPicture || para.isCaption || para.table !== null || para.cells) continue;
    const text = textOf(para);
    let last = startOf(para)?.n;
    if (last === undefined) continue;
    const cuts: number[] = [];
    let at = 0;
    for (const one of para.inlines) {
      const before = text.slice(0, at);
      const n = isRun(one) && (isRaised(one) || isOffLine(one)) ? /^\s*([0-9０-９]{1,3})\s*$/.exec(one.text)?.[1] : undefined;
      if (n && Number(n.normalize("NFKC")) === last + 1 && /[\p{P}\s]$/u.test(before) && isMarked(last + 1, para.page)) {
        last += 1;
        cuts.push(at);
      }
      at += textOf({ inlines: [one] }).length;
    }
    if (!cuts.length) continue;
    const own = [0, ...cuts].map((from, i): BookPara => {
      const [, rest] = splitAt(para.inlines, from);
      const [inlines] = splitAt(rest, (cuts[i] ?? at) - from);
      const letters = lettersOf(text.slice(0, from)).length;
      return { ...para, inlines, place: para.place && { ...para.place, at: para.place.at + letters }, ...(i && { opensPage: false, number: undefined }) };
    });
    paragraphs.splice(index, 1, ...own);
    parted.push(own.map(textOf));
  }
  return parted;
}

/** The number a line of a list of notes opens with, which nothing may part from its words. */
function listStart(para: BookPara, isDrawnToo = true): ReturnType<typeof noteStart> {
  // InDesign may draw it, and the file has no letter of that.
  const drawn = isDrawnToo && para.look?.mark?.kind === "number" ? /^\s*(\d{1,3})\D*$/.exec(para.number ?? "")?.[1] : undefined;
  if (drawn) return { n: Number(drawn), prefix: "" };
  return startOf(para) ?? noteStart(runsOf(para));
}

/** The notes together at the end of a chapter, with the text they may be of: what comes after the notes before. */
interface NoteList {
  /** The title they are under, if any. */
  title?: BookPara;
  text: Set<BookPara>;
  notes: Note[];
  /** What may go on with the last note, or be the next piece. */
  rest: BookPara[];
}

function noteLists(paragraphs: BookPara[]): NoteList[] {
  const out: NoteList[] = [];
  /** What is of the notes before, though it comes after them. */
  const given = new Set<BookPara>();
  let from = 0;
  let last = 0;
  for (let at = 0; at < paragraphs.length; at += 1) {
    const title = paragraphs[at]!;
    if (title.isPicture || title.table !== null || !NOTES_TITLE.test(textOf(title))) continue;
    const notes: Note[] = [];
    let next = at + 1;
    for (; next < paragraphs.length; next += 1) {
      const para = paragraphs[next]!;
      // The next piece begins with a title, which is larger than the notes, or with notes of its own.
      if (para.isPicture || para.table !== null || para.cells || (notes.length && (para.story !== notes[0]!.story || para.size !== notes[0]!.paragraphs[0]!.size))) break;
      const start = listStart(para);
      // They may count on from those of the chapter before.
      if (start && (notes.length ? start.n === notes.at(-1)!.n + 1 : start.n === 1 || start.n === last + 1)) notes.push({ n: start.n, page: para.page, story: para.story, paragraphs: [para], prefix: start.prefix });
      else if (!notes.length || start?.n === 1 || NOTES_TITLE.test(textOf(para))) break;
      else notes.at(-1)!.paragraphs.push(para);
    }
    if (!notes.length) continue;
    last = notes.at(-1)!.n;
    // What follows the first paragraph of the last may as well be the next piece.
    const rest = notes.at(-1)!.paragraphs.splice(1);
    next -= rest.length;
    // A frame of notes at the foot of a page may come before the last of the text on it.
    const stories = new Set(paragraphs.slice(from, at).map(({ story }) => story));
    let end = next;
    while (end < paragraphs.length && paragraphs[end]!.page <= title.page && !NOTES_TITLE.test(textOf(paragraphs[end]!))) end += 1;
    const after = paragraphs.slice(next, end).filter(({ story }) => title.story !== story && stories.has(story));
    out.push({ title, text: new Set([...paragraphs.slice(from, at).filter((para) => !given.has(para)), ...after]), notes, rest: rest.filter((para) => textOf(para).trim()) });
    for (const para of after) given.add(para);
    from = next;
    at = next - 1;
  }
  return out;
}

/**
 * The same with no title, known by their marks: lines that count up from 1, or from where the last ended, each with a mark of its number in the text before, in that order.
 * `isOpen` tells what is of no other note.
 */
function untitledLists(paragraphs: BookPara[], marks: Mark[], isOpen: (para: BookPara) => boolean, body: number): NoteList[] {
  const out: NoteList[] = [];
  const order = new Map(paragraphs.map((para, i) => [para, i]));
  let [from, last] = [0, 0];
  for (let at = 0; at < paragraphs.length; at += 1) {
    // With no title, only small type tells one that InDesign counts from any other list.
    const isSmall = (paragraphs[at]!.size ?? body) < body * SMALL;
    const first = listStart(paragraphs[at]!, isSmall);
    if (!first || (first.n !== 1 && first.n !== last + 1)) continue;
    const notes: Note[] = [];
    let next = at;
    for (; next < paragraphs.length; next += 1) {
      const para = paragraphs[next]!;
      if (!isOpen(para) || para.isPicture || para.isCaption || para.table !== null || para.cells || para.size !== paragraphs[at]!.size) break;
      const start = listStart(para, isSmall);
      if (start?.n === first.n + notes.length) notes.push({ n: start.n, page: para.page, story: para.story, paragraphs: [para], prefix: start.prefix });
      else if (para.story !== notes.at(-1)!.story || (para.size ?? body) >= body * SMALL) break;
      else notes.at(-1)!.paragraphs.push(para);
    }
    const before = marks.filter(({ para }) => { const i = order.get(para); return i !== undefined && i >= from && i < at; });
    let seen = -1;
    const isMarked = notes.every(({ n }) => {
      seen = before.findIndex((mark, i) => i > seen && mark.n === n);
      return seen >= 0;
    });
    if (notes.length < 2 || !isMarked) continue;
    out.push({ text: new Set(paragraphs.slice(from, at)), notes, rest: [] });
    [from, last] = [next, notes.at(-1)!.n];
    at = next - 1;
  }
  return out;
}

/** The feet of pages that have the number of the page and a title parted by a bar, on several pages. */
function pageFeet(paragraphs: BookPara[], nameOf: (page: number) => string): Set<BookPara> {
  const own = paragraphs.filter((para) => para.isPlaced && !PROSE.test(textOf(para)) && Number(BARRED.exec(runsOf(para))?.[1]?.normalize("NFKC") ?? NaN) === Number(nameOf(para.page)));
  return new Set(new Set(own.map(({ page }) => page)).size >= FEET ? own : []);
}
/** So many tell that they are no notes. */
const FEET = 3;

/** The numbers in frames of their own that stand over the end of a line, with the paragraph each is of. */
function framedMarks(paragraphs: BookPara[], body: number, markedBy: (number: BookPara) => BookPara | null = () => null): Mark[] {
  const opened = paragraphs.flatMap((para) => { const start = isSmaller(para, body) ? startOf(para) : null; return start ? [{ n: start.n, page: para.page }] : []; });
  return paragraphs.flatMap((frame) => {
    const text = textOf(frame).trim();
    if (!frame.isPlaced || frame.table !== null || !isSmaller(frame, body) || !/^[0-9０-９]{1,2}$/.test(text)) return [];
    const n = Number(text.normalize("NFKC"));
    const para = opened.some((one) => one.n === n && isNear(frame, one.page)) ? markedBy(frame) : null;
    return para && !isSmaller(para, body) ? [{ n, para, page: frame.page, at: runsOf(para).length, text: "", isLifted: false, isSmall: false, frame }] : [];
  });
}

/** So many signs that count up from one are of notes, whatever others the book has. */
const COUNTING = 3;
/** So many letters before a sign tell where it is. */
const BEFORE = 16;

/** The numbers in circles that end a clause of the text, as those of notes do and those that list what it says do not, by paragraph. `isUsual` tells whether notes of the book have such. */
function marksAlone(paragraphs: BookPara[], isUsual: boolean, notes: ReadonlySet<StoryPara>): { para: BookPara; signs: { sign: string; n: number; before: string }[] }[] {
  const found = paragraphs.flatMap((para) => {
    if (para.table !== null || para.isPicture || para.isCaption || notes.has(para)) return [];
    const text = textOf(para);
    const signs = [...text.matchAll(CIRCLED_SIGN)].flatMap(({ 0: sign, index }) => {
      const before = text.slice(0, index).trim();
      return before && /^\s*(?:$|[\p{P}\n])/u.test(text.slice(index + 1)) && /[\p{L}\p{N}。！？」』”）)》]$/u.test(before) ? [{ sign, n: circledNumber(sign)!, before: before.slice(-BEFORE) }] : [];
    });
    return signs.length ? [{ para, signs }] : [];
  });
  const all = found.flatMap(({ signs }) => signs.map(({ n }) => n));
  return isUsual || (all.length >= COUNTING && all.every((n, i) => n === i + 1)) ? found : [];
}

/** So many small paragraphs that count on over more than one page look like notes. */
const ROW = 3;
/** What a note without a number opens with, and the sign that the text has for it. */
const SIGNED = new RegExp(`^\\s*(?:[${STARS}]|[註注]\\s*[:：])`);
const SIGN = new RegExp(`[\\p{L}\\p{N}\\p{P}]\\s*[${STARS}](?![${STARS}])`, "u");
const SIGNS = new RegExp(`[${STARS}]`, "gu");
/** The sign that a note opens with. */
const OPENS = new RegExp(`^\\s*[${STARS}]\\s*`);
/** The first words of a note that has no sign, which say what it is of. */
const NAMES = /^\s*[註注]\s*[:：]\s*([\p{L}\p{N}]{2,})/u;

/** Whether a place in a paragraph is already the mark of a note. */
type IsTaken = (para: BookPara, at: number) => boolean;
/** The notes of a sign, each with its mark, where a note is alone in its frame and the sign stands but once near it. One without a sign has to name a word of the paragraph of the mark. */
function signedNotes(paragraphs: BookPara[], body: number, used: ReadonlySet<BookPara>, pageOf: PageOf, isTaken: IsTaken): { note: Note; mark: Mark }[] {
  const notes = paragraphs.filter((para) => para.isPlaced && isSmaller(para, body) && para.table === null && !para.cells && !para.isPicture && !para.isCaption && !used.has(para) && SIGNED.test(textOf(para)) && !paragraphs.some((one) => one !== para && one.story === para.story));
  if (!notes.length) return [];
  const marks = paragraphs.filter((para) => !notes.includes(para)).flatMap((para) => [...runsOf(para).matchAll(SIGNS)].map(({ 0: text, index: at }): Mark => ({ n: 1, para, page: pageOfMark(para, at, pageOf), at, text, isLifted: false, isSmall: false, isSign: true })));
  return notes.flatMap((para) => {
    const prefix = OPENS.exec(runsOf(para))?.[0] ?? "";
    const [mark, ...more] = marks.filter((one) => isNear(one, para.page));
    if (!mark || more.length || notes.some((one) => one !== para && isNear(mark, one.page))) return [];
    const { para: of } = mark;
    if (isTaken(of, mark.at) || used.has(of) || isSmaller(of, body) || of.isPicture || of.isCaption || of.table !== null || of.cells || !AFTER_WORD.test(runsOf(of).slice(0, mark.at))) return [];
    const name = NAMES.exec(textOf(para))?.[1];
    if (prefix ? prefix.trim().normalize("NFKC") !== mark.text.normalize("NFKC") : !name || !textOf(of).includes(name)) return [];
    return [{ note: { n: 1, page: para.page, story: para.story, paragraphs: [para], prefix }, mark }];
  });
}

/** The notes in frames that open with a sign on page after page, as ＊ or ①, each with its mark if it has one. Beside a picture they may be taken for its caption, which one without a mark stays. */
function signedRows(paragraphs: BookPara[], body: number, used: ReadonlySet<BookPara>, pageOf: PageOf, isTaken: IsTaken): { note: Note; mark: Mark | undefined }[] {
  const frames = new Map<string, BookPara[]>();
  for (const para of paragraphs) if (textOf(para).trim() || para.isPicture) append(frames, `${para.page} ${para.story}`, para);
  const isOfNotes = (para: BookPara): boolean => para.isPlaced && isSmaller(para, body) && para.table === null && !para.cells && !para.isPicture && !used.has(para);
  const notes: (Signed & { note: Note })[] = [];
  /** The last note of each story, which may go on over the page. */
  const last = new Map<string, Note>();
  for (const parts of frames.values()) {
    const { story, page } = parts[0]!;
    const before = last.get(story);
    const goesOn = before !== undefined && before.paragraphs.at(-1)!.page === page - 1;
    if (!parts.every(isOfNotes) || !(goesOn || signStart(runsOf(parts[0]!)))) continue;
    for (const para of parts) {
      const start = signStart(runsOf(para));
      if (!start) {
        // One with a number is a note of its own, and what follows is of that.
        if (startOf(para)) last.delete(story);
        last.get(story)?.paragraphs.push(para);
        continue;
      }
      const note: Note = { n: circledNumber(start.text) ?? 1, page, story, paragraphs: [para], prefix: start.prefix };
      notes.push({ sign: start.sign, page, note });
      last.set(story, note);
    }
  }
  if (!notes.length) return [];
  const marks = paragraphs.filter((para) => !used.has(para) && !isSmaller(para, body) && para.table === null && !para.cells && !para.isPicture && !para.isCaption)
    .flatMap((para) => signMarks(runsOf(para)).filter(({ at }) => !isTaken(para, at)).map(({ sign, text, at }): Signed & Mark => {
      const n = circledNumber(text);
      return { sign, n: n ?? 1, para, page: pageOfMark(para, at, pageOf), at, text, isLifted: false, isSmall: false, ...(n === null && { isSign: true }) };
    }));
  const paired = pairInOrder(notes, marks, BEHIND);
  const own = notes.filter((one) => paired.has(one) || !one.note.paragraphs[0]!.isCaption);
  if (!areNotes(own, paired.size)) return [];
  return own.map((one) => ({ note: one.note, mark: paired.get(one) }));
}

/** What a list of sources is called, and how many paragraphs in it may open with no number. */
const SOURCES = /^\s*(?:[〈《「【][^〉》」】]*[〉》」】]\s*)?(?:(?:參考|参考|引用|徵引)(?:資料|资料|文獻|文献|書目|书目)|資料來源|资料来源|references|bibliography)\s*[:：]?\s*$/i;
const UNCOUNTED = 3;
/** The lists of sources of a book, by where each is called so, with how far its numbers count up and where its chapter begins, which has a title larger than its own. */
function sourceLists(paragraphs: BookPara[]): { from: number; at: number; last: number }[] {
  return paragraphs.flatMap((para, at) => {
    if (!SOURCES.test(textOf(para))) return [];
    let last = 0;
    for (let i = at + 1, other = 0; i < paragraphs.length && other < UNCOUNTED; i += 1) {
      if (listStart(paragraphs[i]!)?.n === last + 1) [last, other] = [last + 1, 0];
      else other += 1;
    }
    const from = paragraphs.slice(0, at).reduce((last, one, i) => (one.opensPage && !one.isPicture && (one.size ?? 0) > (para.size ?? 0) ? i : last), 0);
    return last ? [{ from, at, last }] : [];
  });
}

/** What is still in the text though it looks like notes: small paragraphs whose numbers go on from page to page, and those of a sign that the text before has. */
function likeNotes(paragraphs: BookPara[], body: number, known: ReadonlySet<BookPara>): BookPara[] {
  // A list of sources has pages of its own, and notes stand under the text.
  const withText = new Set(paragraphs.flatMap((para) => (!para.isPicture && !isSmaller(para, body) && PROSE.test(textOf(para)) ? [para.page] : [])));
  const small = paragraphs.filter((para) => isSmaller(para, body) && withText.has(para.page) && para.table === null && !para.isPicture && !para.isCaption && !para.isLooseNote && !known.has(para));
  const rows: { n: number; para: BookPara }[][] = [];
  for (const para of small) {
    const start = startOf(para);
    if (!start) continue;
    const row = rows.at(-1);
    const last = row?.at(-1);
    if (last && start.n === last.n + 1 && para.page - last.para.page <= AROUND) row!.push({ n: start.n, para });
    else rows.push([{ n: start.n, para }]);
  }
  const counted = rows.filter((row) => row.length >= ROW && new Set(row.map(({ para }) => para.page)).size > 1).flatMap((row) => row.map(({ para }) => para));
  const signed = small.filter((para) => para.isPlaced && SIGNED.test(textOf(para)) && paragraphs.some((one) => one !== para && !isSmaller(one, body) && isNear(one, para.page) && SIGN.test(textOf(one))));
  return [...new Set([...counted, ...signed])];
}

/**
 * What may be a note that the rules for one just missed, by its size, how far from its mark it is, or how few there are: a paragraph that opens with the number of a mark over the line
 * of no note, which stands before it, and is smaller than the text or in a frame of its own. With the marks they are of.
 */
function nearlyNotes(paragraphs: BookPara[], body: number, lone: Mark[], known: ReadonlySet<BookPara>): { own: BookPara[]; marks: Mark[] } {
  const over = lone.filter(({ isOver }) => isOver);
  if (!over.length) return { own: [], marks: [] };
  const order = new Map(paragraphs.map((para, i) => [para, i]));
  const found = new Map<BookPara, Mark[]>();
  for (const [at, para] of paragraphs.entries()) {
    if (known.has(para) || para.isLooseNote || para.isPicture || para.isCaption || para.table !== null || para.cells || !((para.size ?? body) < body || para.isPlaced)) continue;
    const start = listStart(para);
    const marks = start ? over.filter((mark) => mark.n === start.n && mark.para !== para && mark.page <= para.page && para.page - mark.page <= AROUND && (mark.page < para.page || para.isPlaced || order.get(mark.para)! < at)) : [];
    if (marks.length) found.set(para, marks);
  }
  // A number that nothing parts from its words, as in 3個, tells nothing where but one is set so.
  const isOne = (para: BookPara): boolean => !startOf(para) && [...found.keys()].filter((one) => lookOf(one) === lookOf(para)).length < 2;
  for (const para of [...found.keys()].filter(isOne)) found.delete(para);
  return { own: [...found.keys()], marks: [...new Set([...found.values()].flat())] };
}

/**
 * Makes notes of the book of those typed at the foot of its pages or the end of its chapters, where each has one mark in the text and each mark one note.
 * Of those without one, the ones at the foot of a page go to the end of their chapter, as `isLooseNote`, and the others stay. All are told of.
 */
export function linkTypedNotes(paragraphs: BookPara[], notes: Map<string, StoryPara[]>, { body, pageOf, nameOf, numberOf, markedBy }: { body: number; pageOf: PageOf; /** The paragraph that a number in a frame of its own is the mark in. */ markedBy?: (number: BookPara) => BookPara | null; nameOf: (page: number) => string; numberOf: (page: number) => number | null }): { leftOut: LeftOut[]; report: ReportItem[]; typedNotes: TypedNote[]; parted: string[][]; numbers: Map<string, number | string>; titles: Map<string, NoteTitle>; bodies: BookPara[] } {
  const framed = framedMarks(paragraphs, body, markedBy);
  /** All marks as they are read, where one in a frame of its own ends its paragraph. */
  const read = (): Mark[] => paragraphs.flatMap((para) => [...marksIn(para, pageOf), ...framed.filter((mark) => mark.para === para)]);
  const seen = read();
  const kinds = noteStories(paragraphs, body, (n, page) => seen.some((mark) => mark.n === n && isNear(mark, page) && !isSmaller(mark.para, body)));
  const parted = partRunIn(paragraphs, body, (n, page) => seen.some((mark) => mark.n === n && isNear(mark, page) && !kinds.threads.has(mark.para.story) && !(mark.para.isPlaced && mark.para.page === page && startOf(mark.para))), kinds);
  const all = parted.length ? read() : seen;
  const lists = noteLists(paragraphs);
  const listed = new Set(lists.flatMap(({ notes: own }) => own.flatMap(({ paragraphs: parts }) => parts)));
  const feet = pageFeet(paragraphs, nameOf);
  const inFrames = new Set(framed.map(({ frame }) => frame));
  const open = paragraphs.filter((para) => !listed.has(para) && !feet.has(para) && !inFrames.has(para));
  const looks = noteLooks(open, body, (n, page) => all.some((mark) => mark.n === n && mark.page <= page && mark.page >= page - AROUND));
  const typed = notesIn(open, body, (n, page) => all.some((mark) => mark.n === n && isNear(mark, page)), looks, kinds);
  const inLists = lists.flatMap(({ notes: listNotes }) => listNotes);
  for (const note of typed) if (note.since !== undefined) note.since = Math.max(-1, ...[...typed.filter(({ since }) => since !== undefined), ...inLists].flatMap(({ story, page }) => (story !== note.story && page < note.page ? [page] : [])));
  /** Whether a mark may be of a note by where the two are. */
  const isBefore = (mark: Mark, { page, since }: Note): boolean => (since === undefined ? isNear(mark, page) : mark.page <= page && mark.page > since);
  const own = new Set([...listed, ...typed.flatMap(({ paragraphs: parts, row }) => (row ? [row] : parts))]);
  const text = all.filter(({ para }) => !own.has(para));
  // One small number may be anything, but not where several are of notes.
  const smallOf = new Set(text.flatMap((mark) => (mark.isSmall && (typed.some((note) => note.n === mark.n && isBefore(mark, note)) || lists.some(({ text: of, notes: listNotes }) => of.has(mark.para) && listNotes.some(({ n }) => n === mark.n))) ? [mark.n] : [])));
  const isSure = ({ isSmall }: Mark): boolean => !isSmall || smallOf.size > 1;
  const marks = text.filter(isSure);
  const pairs: { note: Note; mark: Mark }[] = [];
  const linked = new Set<Note>();
  const taken = new Set<Mark>();
  /** Whether it is one of several that count up within a paragraph, as the verses of a scripture do. */
  const isVerse = (mark: Mark): boolean => {
    const own = marks.filter(({ para }) => para === mark.para);
    const at = own.indexOf(mark);
    let [from, to] = [at, at];
    while (from > 0 && own[from - 1]!.n === own[from]!.n - 1) from -= 1;
    while (to < own.length - 1 && own[to + 1]!.n === own[to]!.n + 1) to += 1;
    return to - from + 1 >= VERSES;
  };
  const free = (note: Note, isOf: (mark: Mark) => boolean): Mark[] => {
    const found = marks.filter((mark) => mark.n === note.n && !taken.has(mark) && isOf(mark));
    const raised = found.filter(({ isLifted, isSmall }) => !isLifted && !isSmall);
    const best = [raised, found.filter(({ isSlight }) => !isSlight), found].find(({ length }) => length) ?? [];
    const apart = best.filter((mark) => !isVerse(mark));
    return apart.length ? apart : best;
  };
  const pair = (rows: { note: Note; found: Mark[] }[]): void => {
    const uses = new Map<Mark, number>();
    for (const mark of rows.flatMap(({ found }) => found)) uses.set(mark, (uses.get(mark) ?? 0) + 1);
    // The words of a row put together from cells are of no one paragraph of the file.
    for (const { note, found: [mark, ...more] } of rows) if (mark && !more.length && uses.get(mark) === 1 && mark.para.table === null && !mark.para.cells) {
      pairs.push({ note, mark });
      linked.add(note);
    }
    for (const mark of uses.keys()) taken.add(mark);
  };
  // A mark is of the note on its own page, if there is one, and only else of one on a page after.
  const rows = typed.filter(({ since }) => since !== undefined).map((note) => ({ note, found: free(note, (mark) => isBefore(mark, note)) }));
  // Those of the look of the others come before a list of the sources beside them, which has numbers of its own and no marks.
  pair(rows.filter(({ found }) => found.length));
  const others = typed.filter(({ since }) => since === undefined).map((note) => ({ note, found: free(note, (mark) => mark.page === note.page) }));
  pair(others.filter(({ found }) => found.length));
  // Where a sheet of the PDF has two pages, the notes of both may be on one, and the sheet before may have the same numbers.
  pair(others.filter(({ found }) => !found.length).map(({ note }) => ({ note, found: free(note, (mark) => mark.page <= note.page && numberOf(mark.page) !== null && numberOf(mark.page) === numberOf(note.page)) })).filter(({ found }) => found.length));
  pair([...rows, ...others].filter(({ note, found }) => !found.length && !linked.has(note)).map(({ note }) => ({ note, found: free(note, (mark) => isBefore(mark, note)) })));
  const paired = new Set(pairs.flatMap(({ note }) => note.paragraphs));
  /** Whether the notes of a list have marks of another kind, so that numbers in circles only count what the text says. */
  const isRaisedIn = ({ text: of, notes: listNotes }: NoteList): boolean => listNotes.filter(({ n }) => marks.some((mark) => mark.n === n && of.has(mark.para))).length * 2 >= listNotes.length;
  // Numbers in circles are as often of a list or a map, but not where a titled list of notes has the same.
  marks.push(...lists.flatMap((list) => (isRaisedIn(list) ? [] : circledFor(list, own, pageOf))));
  marks.push(...lists.flatMap((list) => drawnFor(list, own, marks, pageOf)));
  const untitled = untitledLists(paragraphs, text.filter((mark) => !taken.has(mark) && !mark.isSlight && !lists.some(({ text: of, notes: listNotes }) => of.has(mark.para) && listNotes.some(({ n }) => n === mark.n))), (para) => !listed.has(para) && !feet.has(para) && !paired.has(para), body);
  const inUntitled = new Set(untitled.flatMap(({ notes: listNotes }) => listNotes.flatMap(({ paragraphs: parts }) => parts)));
  marks.push(...text.filter((mark) => !isSure(mark) && untitled.some(({ text: of }) => of.has(mark.para))));
  lists.push(...untitled);
  pair(lists.flatMap(({ text, notes: listNotes }) => listNotes.map((note) => ({ note, found: free(note, (mark) => text.has(mark.para)) }))));
  // Print that lacks letters may tell the wrong page, where a mark still comes between those of the notes before and after its own.
  const order = new Map(text.map((mark, i) => [mark, i]));
  const markOf = new Map(pairs.map(({ note, mark }) => [note, mark]));
  const frameOf = ({ page, story }: Note): string => `${page} ${story}`;
  const known = new Set([...linked].map(frameOf));
  /** Whether a note is one of several in a frame, none of which has a mark, as the lines of a list are. */
  const isOfList = (note: Note): boolean => !known.has(frameOf(note)) && typed.filter((one) => frameOf(one) === frameOf(note)).length > 1;
  pair(typed.flatMap((note, i) => {
    if (linked.has(note) || inUntitled.has(note.paragraphs[0]!) || isOfList(note)) return [];
    /** The mark of the nearest note on one side that has one, if its number is on that side too. */
    const beside = (own: Note[], isInTurn: (n: number) => boolean): Mark | undefined => {
      const near = own.find((one) => markOf.has(one));
      return near && Math.abs(near.page - note.page) <= AROUND && isInTurn(near.n) ? markOf.get(near) : undefined;
    };
    const [before, after] = [beside(typed.slice(0, i).reverse(), (n) => n < note.n), beside(typed.slice(i + 1), (n) => n > note.n)];
    const found = free(note, (mark) => Math.abs(mark.page - note.page) <= BEHIND);
    return [{ note, found: before && after && found.every((mark) => order.get(mark)! > order.get(before)! && order.get(mark)! < order.get(after)!) ? found : [] }];
  }));
  const isTaken: IsTaken = (para, at) => pairs.some(({ mark }) => mark.para === para && mark.at === at);
  const inRows = signedRows(paragraphs, body, new Set([...listed, ...feet, ...inUntitled, ...[...inFrames].flatMap((one) => one ?? []), ...pairs.flatMap(({ note }) => note.paragraphs)]), pageOf, isTaken);
  for (const { note, mark } of inRows) if (mark) {
    pairs.push({ note, mark });
    linked.add(note);
  }
  const ofRows = new Set(inRows.flatMap(({ note }) => note.paragraphs));
  for (const one of signedNotes(paragraphs, body, new Set([...own, ...feet, ...inUntitled, ...ofRows, ...pairs.flatMap(({ note }) => note.paragraphs)]), pageOf, isTaken)) {
    pairs.push(one);
    linked.add(one.note);
  }
  const places = new Set([...linked].map(frameOf));
  // A list of numbered lines in a small frame is none, unless it says so or others beside it are.
  const loose = [...inRows.flatMap(({ note, mark }) => (mark ? [] : [note])), ...typed.filter((note) => !linked.has(note) && !ofRows.has(note.paragraphs[0]!) && !inUntitled.has(note.paragraphs[0]!) && (places.has(frameOf(note)) || kinds.threads.has(note.story) || note.since !== undefined || opensRaised(note.paragraphs[0]!) || (!note.number && NAMED.test(note.prefix))))];

  // Numbers that count up and are of no note may be the marks of notes that were not known.
  const lone = text.filter((mark) => !pairs.some((one) => one.mark === mark) && mark.para.table === null && !mark.para.isPicture && !NO_MARK.test(runsOf(mark.para).slice(0, mark.at)));
  const rowsUp = lone.reduce<Mark[][]>((sum, mark) => {
    if (sum.length && mark.n === sum.at(-1)!.at(-1)!.n + 1) sum.at(-1)!.push(mark);
    else sum.push([mark]);
    return sum;
  }, []);
  // Verses are numbered closer than notes are called for.
  const areVerses = (row: Mark[]): boolean => row.length >= VERSES * new Set(row.map(({ para }) => para)).size;
  // Where the book has notes, one that is raised and not only small is no other number.
  const sources = sourceLists(paragraphs);
  /** Whether it is a number in brackets of the next list of sources, which is no note. */
  const isOfSource = ({ n, para, text }: Mark): boolean => {
    const index = paragraphs.indexOf(para);
    const next = sources.find(({ at }) => at > index);
    return /[(（[［]/.test(text) && !!next && index >= next.from && n <= next.last;
  };
  const unlinked = rowsUp.filter((row) => !areVerses(row) && ((row.length > 1 && row[0]!.n === 1) || (pairs.length > 0 && row.every(({ isOver }) => isOver)))).flat();

  const leftOut: LeftOut[] = [];
  const typedNotes = pairs.map(({ note, mark }): TypedNote => ({
    paragraph: textOf(mark.para), before: textOf({ inlines: runsBefore(mark.para.inlines, mark.at) }), mark: mark.text,
    body: note.paragraphs.map(textOf), number: note.number ? textOf(note.number) : note.prefix, isNumberApart: !!note.number, ...(!note.number && (!note.prefix || mark.isSign) && { drawn: note.n }), ...((mark.shapes || mark.frame || mark.isSign) && { drawnMark: mark.n }),
  }));
  const numbers = new Map<string, number | string>();
  const gone = new Set<BookPara>();
  const bodies: BookPara[] = [];
  const kept = lists.flatMap(({ notes: listNotes }) => listNotes.filter((note) => !linked.has(note)));
  const ofNone = new Set([...feet, ...[...loose, ...kept].flatMap(({ paragraphs: parts }) => parts)]);
  const inVerses = new Set(rowsUp.filter(areVerses).flat());
  const unsourced = lone.filter((mark) => !isOfSource(mark));
  const nearly = nearlyNotes(paragraphs, body, unsourced.filter((mark) => !inVerses.has(mark)), new Set([...ofNone, ...pairs.flatMap(({ note }) => note.paragraphs)]));
  const told = unsourced.filter((mark) => unlinked.includes(mark) || nearly.marks.includes(mark));
  /** What print has over the notes, which goes with them. */
  const titled = new Map<Note, NoteTitle>();
  const titles = new Map<string, NoteTitle>();
  // Nothing is left under a title whose notes are all at their marks.
  for (const { title, notes: listNotes } of lists) {
    if (!title || !listNotes.every((note) => linked.has(note))) continue;
    gone.add(title);
    const own = { text: textOf(title).trim() };
    for (const note of listNotes) titled.set(note, own);
  }
  // From the last on, as each takes letters out of its paragraph.
  pairs.sort((a, b) => b.mark.at - a.mark.at).forEach(({ note, mark }) => {
    // Two lists that end on one page may both have a first note.
    const plain = `${TYPED}${note.page}-${note.n}-${note.story}`;
    const id = notes.has(plain) ? `${plain}-${notes.size}` : plain;
    const { shapes, frame } = mark;
    mark.para.inlines = frame ? [...mark.para.inlines, { kind: "note", id }] : shapes ? mark.para.inlines.flatMap((one) => (one === shapes[0] ? [{ kind: "note" as const, id }] : shapes.includes(one) ? [] : [one])) : replaced(mark.para.inlines, mark.at, mark.text.length, [{ kind: "note", id }]);
    const [first, ...rest] = note.paragraphs;
    const own = [{ ...(first!.number === undefined ? first! : unmarked(first!)), inlines: replaced(first!.inlines, 0, note.prefix.length) }, ...rest];
    notes.set(id, own);
    numbers.set(id, mark.isSign ? mark.text : note.n);
    if (titled.has(note)) titles.set(id, titled.get(note)!);
    bodies.push(...own);
    const leave = (text: string, page: number): void => void leftOut.push({ reason: "note-number", text: text.trim(), page: nameOf(page) });
    if (note.number || note.prefix) leave(note.number ? textOf(note.number) : note.prefix, note.page);
    if (mark.text || frame) leave(frame ? textOf(frame) : mark.text, mark.page);
    if (frame) gone.add(frame);
    for (const para of note.row ? [note.row] : [...note.paragraphs, ...(note.number ? [note.number] : [])]) gone.add(para);
  });
  for (const { number, paragraphs: parts, row } of loose) {
    if (row) row.isLooseNote = true;
    if (row) continue;
    for (const para of number ? [number, ...parts] : parts) para.isLooseNote = true;
    if (!number) continue;
    // Its number goes along right before it.
    const at = paragraphs.indexOf(number);
    const next = paragraphs[at + 1];
    if (number.opensPage && next?.page === number.page) next.opensPage = true;
    number.opensPage = false;
    paragraphs.splice(at, 1);
    paragraphs.splice(paragraphs.indexOf(parts[0]!), 0, number);
  }
  for (let index = paragraphs.length - 1; index >= 0; index -= 1) {
    const para = paragraphs[index]!;
    if (!gone.has(para)) continue;
    const next = paragraphs[index + 1];
    if (para.opensPage && next?.page === para.page) next.opensPage = true;
    paragraphs.splice(index, 1);
  }

  const shownSmall = new Set(unlinked.map(({ para }) => para));
  for (const para of shownSmall) {
    const own = unlinked.filter((mark) => mark.para === para);
    let end = 0;
    para.inlines = para.inlines.map((one) => {
      if (!isRun(one)) return one;
      const start = end;
      end += one.text.length;
      return (one.isSmall || one.isLifted) && own.some(({ at, text: mark }) => at < end && at + mark.length > start) ? { ...one, marks: { ...one.marks, position: "super" } } : one;
    });
  }

  // Those that refer to no note are of the text around them; those in a table are asked for when it becomes a picture.
  for (const para of [...paragraphs, ...paragraphs.flatMap(({ cells }) => cells ?? []), ...[...notes.values()].flat()]) {
    if (para.table === null && para.inlines.some((one) => isRun(one) && (one.isLifted || one.isSmall))) para.inlines = joined(para.inlines.map((one) => (isRun(one) && (one.isLifted || one.isSmall) ? { ...one, isLifted: undefined, isSmall: undefined } : one)));
  }

  const pages = (list: Note[]): number[] => pagesOf(list.flatMap(({ page, paragraphs: [first] }) => (first && "isPageUnsure" in first ? [] : numberOf(page) ?? [])));
  const report: ReportItem[] = [];
  if (pairs.length) report.push({ level: "green", code: "typed-notes-linked", message: `已把 ${pairs.length} 條手打註釋轉成 EPUB 註腳`, pages: pages([...linked]) });
  const drawn = pairs.flatMap(({ mark }) => (mark.shapes ? [mark] : [])).sort((a, b) => a.page - b.page || a.n - b.n);
  if (drawn.length) {
    report.push({
      level: "yellow", code: "typed-notes-drawn", message: `有 ${drawn.length} 個註號在 INDD 是小圖形，已按次序補上號碼並連結，請核對`,
      detail: drawn.map(({ page, n }) => `PDF 第 ${numberOf(page) ?? "?"} 頁：${n}`).join("\n"), pages: pagesOf(drawn.flatMap(({ page }) => numberOf(page) ?? [])),
    });
  }
  const tell = (code: string, list: Note[], where: string): void => {
    if (!list.length) return;
    report.push({
      level: "yellow", code, message: `有 ${list.length} 條手打註釋未能配對唯一的註號，${where}，請核對`,
      detail: list.map(({ page, paragraphs: [first] }) => excerptOn(numberOf(page), first!)).join("\n"), pages: pages(list),
    });
  };
  tell("typed-notes-loose", loose, "已移到該章末尾");
  tell("typed-notes-kept", kept, "已照原樣保留在章末");
  if (told.length) {
    report.push({
      level: "yellow", code: "note-marks-unlinked", message: `正文有 ${told.length} 個像註號的小數字，未能認出所屬的註釋，已照樣縮小，但沒有連結，請核對`,
      detail: [...new Set(told.map(({ para }) => para))].map((para) => excerptOn(numberOf(para.page), para)).join("\n"), pages: pagesOf(told.flatMap(({ para }) => numberOfPara(para, numberOf) ?? [])),
    });
  }
  const likely = new Set([...likeNotes(paragraphs, body, ofNone), ...nearly.own]);
  const like = paragraphs.filter((para) => likely.has(para));
  if (like.length) {
    report.push({
      level: "yellow", code: "typed-notes-unlinked", message: `有 ${like.length} 段文字像註釋，但未能連到註號，仍在正文，請核對`,
      detail: like.map((para) => excerptOn(numberOf(para.page), para)).join("\n"), pages: pagesOf(like.flatMap((para) => numberOfPara(para, numberOf) ?? [])),
    });
  }
  const alone = marksAlone(paragraphs, pairs.some(({ mark }) => circledNumber(mark.text.trim()) !== null || !!mark.shapes), new Set([...loose, ...kept].flatMap(({ paragraphs: parts, number, row }) => [...parts, ...(number ? [number] : []), ...(row ? [row] : [])])));
  if (alone.length) {
    report.push({
      level: "yellow", code: "note-mark-alone", message: `正文有 ${alone.reduce((sum, { signs }) => sum + signs.length, 0)} 個註號找不到註釋，已照原樣保留，沒有連結，請核對`,
      detail: alone.map(({ para, signs }) => `${pageName(numberOfPara(para, numberOf))}：${signs.map(({ sign }) => sign).join("、")}，${excerpt(signs[0]!.before)}之後`).join("\n"), pages: pagesOf(alone.flatMap(({ para }) => numberOfPara(para, numberOf) ?? [])),
    });
  }
  const after = lists.flatMap(({ rest: [first] }) => (first ? [first] : []));
  if (after.length) {
    report.push({
      level: "yellow", code: "typed-notes-after", message: `有 ${after.length} 處章末註釋之後還有文字，未能確定是否屬於最後一條註釋，已留在正文，請核對`,
      detail: after.map((para) => excerptOn(numberOf(para.page), para)).join("\n"), pages: pagesOf(after.flatMap((para) => numberOfPara(para, numberOf) ?? [])),
    });
  }
  return { leftOut, report, typedNotes, parted, numbers, titles, bodies };
}
