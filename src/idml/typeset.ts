import type { PdfSource } from "../tables/pdf.js";
import type { ParaInfo, ReportItem } from "../types.js";
import { indexAfter } from "../text/letters.js";
import { drawnDashes } from "./dash-lengths.js";
import { holds, type Layout } from "./layout.js";
import { append, pagesOf } from "./lists.js";
import { NOTED, lettersOf, pageAt, reachIn, type PageMatch, type Place, type PrintedPage } from "./print.js";
import type { BookPara } from "./read.js";
import { unmarked } from "./marks.js";
import { excerpt, pageName, isRun, splitAt, textOf } from "./stories.js";
import type { Inline, StoryPara, TextFrame } from "./types.js";

/** A line that ends no further than this from the edge of its frame, in its own size and from where its last letter begins, is full. */
const FULL = 1.6;
/** What is within this share of the size of the running text is of it. */
const SAME = 0.05;
/** So many letters tell where a line ends on a page the paragraph goes on to, or as few as this where they stand there once. */
const TAIL = 8;
const TAIL_MIN = 3;
/** A long paragraph may go on over so many pages. */
const PAGES = 2;
/** A line that ends in a number apart from its words. */
const NUMBERED = /[\s.．·…⋯_]\d[\d,.]*\s*$/;
/** Letters this many times as long together as the frame go over a line in any script. */
const RUNNING = 2;
/** What a sentence or a line that is whole ends with. */
const ENDS = /[。！？!?；;：:」』”’）)》〉…⋯]\s*$/;
/** What ends a quotation. */
const CLOSES = /[」』”’]\s*$/;

interface Print {
  print: PrintedPage[];
  layout: Layout;
  match: PageMatch;
  /** The stories set in vertical lines, whatever the rest is. */
  upright: ReadonlySet<string>;
  /** The size of the running text. */
  body: number;
}

/** Letters this far apart, in their size, are on different lines. */
const NEXT_LINE = 0.7;

/** Some runs without the space they begin with, nor any that was only that. */
const withoutLead = (inlines: Inline[]): Inline[] => inlines.map((one, i) => (i === 0 && isRun(one) ? { ...one, text: one.text.trimStart() } : one)).filter((one) => !isRun(one) || one.text);

/** Where the last of the first letters of a paragraph is printed, which begins at `place` and has so many letters on that page. */
function endOf(print: PrintedPage[], { page, at }: Place, reach: number, letters: string): Place | null {
  const [most, least] = [Math.min(TAIL, letters.length), Math.min(TAIL_MIN, letters.length)];
  // Print may have another form of a letter.
  for (let length = most; length >= least && length; length -= 1) {
    const tail = letters.slice(-length);
    if (letters.length <= reach) {
      // The numbers of its notes, which are of print alone, put it off.
      const from = at + letters.length - length;
      const found = print[page]!.letters.indexOf(tail, from);
      if (found >= 0 && found <= from + NOTED) return { page, at: found + length - 1 };
      continue;
    }
    for (let on = page + 1; on <= page + PAGES; on += 1) {
      const printed = print[on]?.letters ?? "";
      const found = printed.indexOf(tail);
      if (found >= 0 && (length === TAIL || printed.indexOf(tail, found + 1) < 0)) return { page: on, at: found + length - 1 };
    }
  }
  return null;
}

/** Whether lines are of a list such as that of the contents, each with its number at the far edge. */
const isListed = (lines: string[], at: number): boolean => NUMBERED.test(lines[at]!) && [at - 1, at + 1].some((near) => NUMBERED.test(lines[near] ?? ""));

/** Whether what a line break stood between are words of Latin script, which need a space for it but after a hyphen. */
export const isBetweenWords = (before: string, after: string): boolean => /[!-\u024f–—][“”‘’]*$/.test(before) && /^[“”‘’]*[!-\u024f]/.test(after) && !/(?:\S[-–—]|\/)$|(?:\/\/|www\.)\S*$/.test(before);
/** What a word is in another language, within a sentence that goes on after it. */
const GLOSS = /^ ?[（(](?=[^（）()\n]*\p{Script=Latin})[^（）()\n]*[）)][\p{Script=Han}，、]/u;
/** Whether lines of Latin script go on in the middle of a sentence, each broken by hand. */
const isLatinRun = (lines: string[]): boolean => lines.length > 1 && !/\p{Script=Han}/u.test(lines.join("")) && lines.slice(1).filter((line) => /^\s*[a-z]/.test(line)).length * 2 > lines.length - 1;
/** An address that ends here, or whose next part cannot be told from words after it. */
const ADDRESS = /(?:\/\/|www\.)\S*[^\s/?&=._%-]$/;

/** The stories with text that goes on by itself from line to line, and so shows how long a line is; others may have a frame made to fit them. */
function runningStories(paragraphs: BookPara[], layout: Layout, upright: ReadonlySet<string>): Set<string> {
  const extents = new Map<string, number>();
  for (const { story, box } of layout.frames) extents.set(story, Math.max(extents.get(story) ?? 0, upright.has(story) ? box.y1 - box.y0 : box.x1 - box.x0));
  return new Set(paragraphs.filter((para) => textOf(para).split("\n").some((line) => lettersOf(line).length * (para.size ?? 0) > RUNNING * (extents.get(para.story) ?? Infinity))).map(({ story }) => story));
}

/** The frame of a paragraph's story that has a letter of it. */
const frameAt = ({ print, layout, match }: Omit<Print, "body" | "upright">, { story, size }: Pick<BookPara, "story" | "size">, { page, at }: Place): TextFrame | undefined =>
  layout.frames.find((one) => one.story === story && one.page === page - match.offset && holds(one.box, print[page]!.x[at]!, print[page]!.y[at]!, size!));

/** What is no title: one of the facts about a book, or a sentence. */
const FACT = /^\s*(?:書名|書號|作者|編者|譯者|主編|編輯|責任編輯|出版|出版社|出版日期|發行|印刷|定價|版次|設計|ISBN)\s*[：:]|。/i;
/** What an author's name after a title begins with. */
const BYLINE = /^\s*(?:撰?文|作者|文字|採訪|整理|口述|[編翻]?譯)\s*[／/｜|:：]/;

/**
 * Begins a line where print does after a tab that ends the one before, as in a poem, which on a screen would only be a space.
 * An author's name that a tab sets at the end of the line of a title becomes a paragraph there.
 */
export function breakAtTabs(paragraphs: BookPara[], { print, layout, match, upright }: Omit<Print, "body">): void {
  for (let index = paragraphs.length - 1; index >= 0; index -= 1) {
    const para = paragraphs[index]!;
    const { tab, place, size, story } = para;
    if (tab === undefined || !place || !size || para.table !== null || para.isPicture || para.cells) continue;
    const text = textOf(para);
    const [before, after] = [text.slice(0, tab), text.slice(tab)];
    const [own, next] = [lettersOf(before), lettersOf(after)];
    if (!own || !next || !/^\s/.test(after) || /^\d+$/.test(next)) continue;
    const [head, rest] = splitAt(para.inlines, tab);
    // A mark at the end of the line stays there.
    const marks = rest.findIndex(({ kind }) => kind !== "note");
    head.push(...rest.splice(0, Math.max(0, marks)));
    const trimmed = withoutLead(rest);
    const { letters, x, y } = print[place.page]!;
    const [last, first] = [place.at + own.length - 1, place.at + own.length];
    const frame = frameAt({ print, layout, match }, para, { page: place.page, at: last });
    const isFound = letters.slice(place.at, first) === own && letters[first] === next[0];
    const isUpright = upright.has(story);
    const [along, across] = isUpright ? [y, x] : [x, y];
    const right = frame && (isUpright ? frame.box.y1 : frame.box.x1);
    // A line of facts has a name before each, and no title is a sentence.
    if (BYLINE.test(after) && !FACT.test(before)) {
      paragraphs.splice(index, 1, { ...para, inlines: head, tab: undefined, columnsAt: undefined }, { ...unmarked(para), inlines: trimmed, align: "align-right", isByline: true, columnsAt: undefined, opensPage: false, startsPage: false, blanks: 0, place: { ...place, at: first } });
      continue;
    }
    if (!isFound) continue;
    if (Math.abs(across[first]! - across[last]!) < size || along[first]! > along[last]!) continue;
    // A full line goes on in the next by itself.
    if (right === undefined || right - along[last]! <= 2 * FULL * size) continue;
    Object.assign(para, { inlines: [...head, { kind: "break" }, ...trimmed], tab: undefined, columnsAt: undefined });
  }
}

/** What says where a quotation is from begins so, after a sentence. */
const SOURCE = /^\s*(?:[（(〈《「]|[—–―─]{1,2})/;
const SENTENCE_END = /[.。！？!?…⋯」』”’）)]\s*$/;
/** Full lines, with what is right-aligned after them, are at least so many. */
const FULL_LINES = 2;

/** Sets the full lines of a paragraph whose last is at the right as print does, that one being a paragraph of its own where it says what the others are from. */
export function partSources(paragraphs: BookPara[], print: PrintedPage[], upright: ReadonlySet<string>): void {
  for (let index = paragraphs.length - 1; index >= 0; index -= 1) {
    const para = paragraphs[index]!;
    if (!para.isLastRight || !para.place || !para.size || para.table !== null || para.isPicture || para.cells) continue;
    const text = textOf(para);
    const { letters, x, y } = print[para.place.page]!;
    const across = upright.has(para.story) ? x : y;
    const own = lettersOf(text);
    if (letters.slice(para.place.at, para.place.at + own.length) !== own) continue;
    /** Where each line begins, by its letters. */
    const starts = [0];
    for (let i = 1; i < own.length; i += 1) if (Math.abs(across[para.place.at + i]! - across[para.place.at + starts.at(-1)!]!) >= para.size * NEXT_LINE) starts.push(i);
    if (starts.length <= FULL_LINES) continue;
    const last = starts.at(-1)!;
    let at = indexAfter(text, last);
    // Of the signs between two lines, those that open what follows are on the second.
    const signs = /^[^\p{L}\p{N}]*/u.exec(text.slice(at))![0];
    const opening = signs.search(/\s*[（(〈《「—–―─]/);
    at += opening < 0 ? signs.length : opening;
    if (!SOURCE.test(text.slice(at)) || !SENTENCE_END.test(text.slice(0, at))) {
      para.align = null;
      continue;
    }
    const [head, rest] = splitAt(para.inlines, at);
    paragraphs.splice(index, 1, { ...para, inlines: head, align: null, look: { ...para.look, after: 0 } }, { ...unmarked(para), look: { ...unmarked(para).look, before: 0 }, inlines: withoutLead(rest), opensPage: false, startsPage: false, blanks: 0, place: { ...para.place, at: para.place.at + last } });
  }
}

/** A bracket that is still open at the end, and the words since; and one that closes before any other opens. */
const OPEN = /[（(][^（()）。！？!?]{0,80}$/;
const CLOSED = /^[^（()）。！？!?]{0,80}[)）]/;

const isPlain = ({ align, table, isPicture, cells, isCaption }: BookPara): boolean => !align && table === null && !isPicture && !cells && !isCaption;

/** Whether two paragraphs may be one that was parted. */
const mayJoin = (para: BookPara, next: BookPara): boolean => isPlain(para) && isPlain(next) && para.story === next.story && para.size === next.size && !next.opensPage && next.tab === undefined && !next.columnsAt;

/** Two paragraphs as the one that they were before they were parted. */
function joinedTo<T extends StoryPara>(para: T, next: T): T {
  const head = [...para.inlines];
  while (head.at(-1)?.kind === "break" || (isRun(head.at(-1)!) && !textOf({ inlines: head.slice(-1) }).trim())) head.pop();
  const last = head.at(-1)!;
  if (isRun(last)) head[head.length - 1] = { ...last, text: last.text.trimEnd() + (isBetweenWords(textOf(para).trimEnd(), textOf(next).trimStart()) ? " " : "") };
  const rest = next.inlines.map((one, i) => (i === 0 && isRun(one) ? { ...one, text: one.text.trimStart() } : one));
  // What is told of either is of both.
  const told = (["unpainted", "unseen", "unknownSigns"] as const).flatMap((name) => (next[name] ? [[name, [...(para[name] ?? []), ...next[name]]]] : []));
  return { ...para, ...(next.isRestored && { isRestored: true }), ...Object.fromEntries(told), inlines: [...head, ...rest], lineSizes: undefined };
}

/** Joins what was parted by hand within brackets, as where the rest of a sentence was sent to the next page by a new paragraph. */
export function joinWithinBrackets(paragraphs: BookPara[]): void {
  for (let index = paragraphs.length - 2; index >= 0; index -= 1) {
    const [para, next] = [paragraphs[index]!, paragraphs[index + 1]!];
    if (!mayJoin(para, next)) continue;
    const [before, after] = [textOf(para).trimEnd(), textOf(next)];
    if (/^\s{2}/.test(after) || !OPEN.test(before) || !CLOSED.test(after)) continue;
    paragraphs.splice(index, 2, joinedTo(para, next));
  }
}

/** Whether a paragraph begins further in than its other lines. */
const isSetIn = (para: StoryPara): boolean => /^\s{2}/.test(textOf(para)) || (para.look?.first ?? 0) > 0;

/** Joins a paragraph that ends with a comma where its last line is full to the next, which begins on the line after and is not set in, as the two are one that was parted by hand. */
export function joinCutSentences(paragraphs: BookPara[], { print, layout, match, upright }: Omit<Print, "body">): void {
  for (let index = paragraphs.length - 2; index >= 0; index -= 1) {
    const [para, next] = [paragraphs[index]!, paragraphs[index + 1]!];
    if (!mayJoin(para, next) || para.styleName !== next.styleName || next.blanks || !isSetIn(para) || isSetIn(next) || para.look.left !== next.look.left || para.look.right !== next.look.right) continue;
    const { place, size } = para;
    const text = textOf(para).trimEnd();
    if (!/[，、]$/.test(text) || !place || !next.place || !size || next.place.page !== place.page) continue;
    const { x, y } = print[place.page]!;
    const isUpright = upright.has(para.story);
    const [along, across] = isUpright ? [y, x] : [x, y];
    const [first, last] = [place.at, place.at + lettersOf(text).length - 1];
    const frame = frameAt({ print, layout, match }, para, { page: place.page, at: last });
    if (next.place.at !== last + 1 || !frame || (frame.columns ?? 1) > 1 || Math.abs(across[last]! - across[first]!) < size) continue;
    if ((isUpright ? frame.box.y1 : frame.box.x1) - along[last]! > (FULL + 1) * size || Math.abs(across[last + 1]! - across[last]!) > 2 * size) continue;
    paragraphs.splice(index, 2, joinedTo(para, next));
  }
}

/** What no sentence ends with, though a title or a line of a list may. */
const GOES_ON = /(?:[\p{Script=Han}\p{Script=Latin}，、]|[\p{Script=Han}\p{Script=Latin}]\p{Nd}+)\s*$/u;
/** So many letters before a break tell where it is. */
const SAID = 16;
/** What no sentence and no line of verse ends with, as something has to follow. */
const LEADS_ON = /(?:就是|即是|而是|因為|因为|由於|由于|如果|以及|並且|并且|而且|但是|對於|对于|關於|关于|為了|为了|(?<![大喊尖吼呼])叫)$/u;
/** What is listed or has a label, each on a line of its own. */
const ITEM = /^\s*(?:[•▪˙·●■◆※*]|[(（]?\d+[.)）、．]|[^，。]{1,12}[：:])/;

/** Whether a paragraph whose first line hangs out begins with a tab, which takes it to where its other lines begin. */
const isHung = ({ tab, look }: Pick<StoryPara, "tab" | "look">): boolean => tab === 0 && (look?.first ?? 0) < 0;

/** The numbers in print of some pages. */
export const numbersOf = (pages: number[], numberOf: (page: number) => number | null): number[] => pagesOf(pages.flatMap((page) => numberOf(page) ?? []));

/**
 * Joins a sentence of the running text that a new paragraph parts where its line is full, on one page or from the foot of one to the head of the next.
 * The rest may be of a style of its own, which only takes out the indent.
 */
export function joinPartedSentences(paragraphs: BookPara[], { print, layout, match, upright, body }: Print, numberOf: (page: number) => number | null, notes: Map<string, StoryPara[]>): { report: ReportItem[]; unseen: ReadonlySet<BookPara> } {
  const pages: number[] = [];
  const unsure: number[] = [];
  const unseen = new Set<BookPara>();
  let blind = 0;
  const isRunning = ({ size }: BookPara): boolean => !!size && Math.abs(size - body) <= SAME * body;
  /** Whether the first fills its last line in print and the other goes on right after; null where one of but a line may be of verse, and undefined where print does not tell. */
  const isPartedInPrint = (para: Pick<BookPara, "story" | "size" | "place" | "inlines">, next: Pick<BookPara, "place">, text: string): boolean | null | undefined => {
    const { place, size } = para;
    if (!place || !next.place || !size) return undefined;
    const isUpright = upright.has(para.story);
    const end = next.place.page === place.page ? { page: place.page, at: next.place.at - 1 } : endOf(print, place, reachIn(print, place, para), lettersOf(text));
    if (!end || next.place.page < end.page || next.place.page > end.page + 1) return undefined;
    const { x, y } = print[end.page]!;
    const [along, across] = isUpright ? [y, x] : [x, y];
    const frame = frameAt({ print, layout, match }, para, end);
    if (!frame || (frame.columns ?? 1) > 1) return undefined;
    const [from, to] = isUpright ? [frame.box.y0, frame.box.y1] : [frame.box.x0, frame.box.x1];
    if (to - along[end.at]! > (FULL + 1) * size) return false;
    if (next.place.page === end.page && Math.abs(across[next.place.at]! - across[end.at]!) > LINE_STEP * size) return false;
    return lettersOf(text).length * size > to - from || null;
  };
  /** Whether a sentence goes from one paragraph into the next by what the two say and how they are set. */
  const goesOn = (para: StoryPara, next: StoryPara, isAnySetIn = false): boolean => {
    if ((next.tab !== undefined && !isHung(next)) || next.look?.mark || next.columnsAt || para.bold !== next.bold) return false;
    const [text, after] = [textOf(para).trimEnd(), textOf(next)];
    // One set in as the lines of an item or of whoever speaks goes on with that, where another would have a label too.
    return GOES_ON.test(text) && STOPPED.test(text) && STOPPED.test(after) && (isAnySetIn || !isSetIn(next)) && !ITEM.test(after) && (isHung(next) || !ITEM.test(text)) && para.look?.left === next.look?.left && para.look?.right === next.look?.right;
  };
  const isPair = (index: number): boolean => {
    const [para, next] = [paragraphs[index], paragraphs[index + 1]];
    return !!para && !!next && isPlain(para) && isPlain(next) && para.story === next.story && isRunning(para) && isRunning(next) && goesOn(para, next);
  };
  const pairs = new Map(paragraphs.flatMap((para, index) => (isPair(index) ? [[index, isPartedInPrint(para, paragraphs[index + 1]!, textOf(para).trimEnd())] as const] : [])));
  for (const [index, isParted] of [...pairs].reverse()) {
    // Beside a line of verse, or one that ends short, another that takes two is of it too.
    if ([index - 1, index + 1].some((at) => pairs.get(at) === null || pairs.get(at) === false)) continue;
    const [para, next] = [paragraphs[index]!, paragraphs[index + 1]!];
    if (isParted) {
      pages.push(next.page);
      paragraphs.splice(index, 2, joinedTo(para, next));
    } else if (isParted === undefined) unsure.push(next.page);
  }
  // Where the PDF has its letters as outlines, only what the two say tells, and all paragraphs of the text may be set in alike.
  const isUnseenPair = (para: BookPara, next: BookPara): boolean => {
    if (para.place || next.place || para.story !== next.story || para.styleName !== next.styleName || !isPlain(para) || !isPlain(next) || !isRunning(para) || !isRunning(next) || !isSetIn(next) || !goesOn(para, next, true)) return false;
    if (LEADS_ON.test(textOf(para).trimEnd())) return true;
    // One of but a line may be of verse.
    const wide = Math.max(0, ...layout.frames.filter(({ story }) => story === para.story).map(({ box }) => (upright.has(para.story) ? box.y1 - box.y0 : box.x1 - box.x0)));
    return wide > 0 && textOf(para).trim().length * para.size! > wide;
  };
  for (let index = paragraphs.length - 2; index >= 0; index -= 1) {
    const [para, next] = [paragraphs[index]!, paragraphs[index + 1]!];
    if (!isUnseenPair(para, next)) continue;
    if (LEADS_ON.test(textOf(para).trimEnd()) || /[，、]\s*$/.test(textOf(para))) {
      blind += 1;
      paragraphs.splice(index, 2, joinedTo(para, next));
    } else unseen.add(next);
  }
  // Where a note is printed is only known by its words, and one that is not found stays as it is.
  for (const [id, own] of notes) {
    const all = [...own];
    /** Where the second of two is in print, if they are parted there, as for those of the text. */
    const parted = own.slice(0, -1).map((para, index): number | boolean | null | undefined => {
      const next = own[index + 1]!;
      if (para.align || next.align || para.size !== next.size || !goesOn(para, next)) return undefined;
      const text = lettersOf(textOf(para));
      const before = text.slice(-TAIL);
      const turn = before + lettersOf(textOf(next)).slice(0, TAIL);
      const spots = print.flatMap(({ letters }, page) => {
        const at = letters.indexOf(turn);
        return at < 0 ? [] : [{ page, at: at + before.length }];
      });
      const spot = spots.length === 1 ? spots[0]! : null;
      if (!spot || spot.at < text.length) return undefined;
      const isParted = isPartedInPrint({ ...para, place: { page: spot.page, at: spot.at - text.length } }, { place: spot }, textOf(para));
      return isParted ? spot.page : isParted;
    });
    for (let index = parted.length - 1; index >= 0; index -= 1) {
      const page = parted[index];
      if (typeof page !== "number" || [index - 1, index + 1].some((at) => parted[at] === null || parted[at] === false)) continue;
      pages.push(page - match.offset);
      all.splice(index, 2, joinedTo(all[index]!, all[index + 1]!));
    }
    if (all.length < own.length) notes.set(id, all);
  }
  const report: ReportItem[] = [
    ...(unsure.length ? [{ level: "yellow" as const, code: "sentences-parted", message: `有 ${unsure.length} 處句子可能在中間分成了兩段，未能確定，已照 INDD 保留，請核對`, pages: numbersOf(unsure, numberOf) }] : []),
    ...(pages.length ? [{ level: "green" as const, code: "sentences-joined", message: `有 ${pages.length} 處句子因換頁或排滿一行而分成兩段，已接回同一段`, pages: numbersOf(pages, numberOf) }] : []),
    ...(blind ? [{ level: "green" as const, code: "sentences-joined-unseen", message: `有 ${blind} 處句子分成兩段，前段的結尾不能獨立成句，已接回同一段（PDF 的文字是圖形，未能核對版面）` }] : []),
  ];
  return { report, unseen };
}

/** Tells of the sentences that may go from one paragraph into the next where the PDF does not show it, by the chapter each is in and its words, as no page is known. */
export function unjoinedItems(paragraphs: BookPara[], infos: ParaInfo[], unseen: ReadonlySet<BookPara>): ReportItem[] {
  let chapter = "";
  const found = paragraphs.flatMap((para, at) => {
    const { headingLevel, text } = infos[at]!;
    if (headingLevel) chapter = text.trim().replace(/\s+/g, " ");
    const before = paragraphs[at - 1];
    return unseen.has(para) && before ? [`${chapter ? `「${chapter}」` : "章名未能確定"}：「⋯⋯${textOf(before).trim().replace(/\s+/g, " ").slice(-SAID)}」／${excerpt(textOf(para).trim())}`] : [];
  });
  return found.length ? [{ level: "yellow", code: "sentence-unjoined", message: `有 ${found.length} 處句子可能分成了兩段，PDF 的文字是圖形，未能確定，已照 INDD 保留，請核對`, detail: found.join("\n") }] : [];
}

/** A line is no further from the one before it than this many times the size of its letters. */
const LINE_STEP = 2.5;
/** What a sentence has, and a title or a list of names has not. */
const STOPPED = /[，。！？；]/;
const LINE_END = /(?<=\p{Script=Han}) +(?=\p{Script=Han})/gu;

/** A line this many letters long is none of a poem, nor of a title set on two lines. */
const LONG_LINE = 20;

/**
 * Takes out the spaces typed between two words of Chinese only to send the second to the next line.
 * With `tabs` it does so for the one tab of a paragraph instead, where the line before is long and has little room left.
 */
export function closeLineEnds(paragraphs: BookPara[], print: PrintedPage[], tabs?: Pick<Print, "layout" | "match" | "upright">): void {
  const isFull = (para: BookPara, { page, at }: Place): boolean => {
    const frame = tabs && frameAt({ print, ...tabs }, para, { page, at });
    if (!frame) return false;
    const [from, to, end] = tabs.upright.has(para.story) ? [frame.box.y0, frame.box.y1, print[page]!.y[at]!] : [frame.box.x0, frame.box.x1, print[page]!.x[at]!];
    return to - end <= 2 * FULL * para.size! && end - from >= LONG_LINE * para.size!;
  };
  for (const para of paragraphs) {
    const { place, size, tab, columnsAt } = para;
    if (!place || !size || (tab === undefined) === !!tabs || (columnsAt?.length ?? 0) > (tabs ? 1 : 0) || !isPlain(para)) continue;
    const text = textOf(para);
    const isGap = (at: number, { length }: string): boolean => (tab === undefined ? length > 1 : at <= tab && tab < at + length);
    const gaps = [...text.matchAll(LINE_END)].filter(({ 0: spaces, index }) => isGap(index, spaces)).length;
    if (!gaps || !STOPPED.test(text)) continue;
    const reach = reachIn(print, place, para);
    let [before, closed] = ["", 0];
    const inlines = para.inlines.map((one) => {
      const from = before;
      before += textOf({ inlines: [one] });
      if (!isRun(one)) return one;
      return { ...one, text: one.text.replace(LINE_END, (spaces, at: number) => {
        if (!isGap(from.length + at, spaces)) return spaces;
        const end = endOf(print, place, reach, lettersOf(from + one.text.slice(0, at)));
        if (!end || (tabs && !isFull(para, end))) return spaces;
        const { letters, x, y } = print[end.page]!;
        const isFound = letters[end.at + 1] === one.text[at + spaces.length];
        // Those in the next line are near, and those of another label may be anywhere.
        const step = Math.min(Math.abs(x[end.at + 1]! - x[end.at]!), Math.abs(y[end.at + 1]! - y[end.at]!));
        return isFound && step >= size && step <= LINE_STEP * size ? (closed += 1, "") : spaces;
      }) };
    });
    // Those that part the items of a list are mostly within its lines.
    if (closed * 2 > gaps) Object.assign(para, { inlines, tab: undefined, columnsAt: undefined });
  }
}

/**
 * How far the lines of a paragraph go that end by themselves, among so many letters of a page from `from` on, but for those that end at `ends`.
 * Null where none does, as in a poem.
 */
function fullLine(size: number, printed: PrintedPage, from: number, count: number, ends: Set<number>, isUpright: boolean): number | null {
  const [along, across] = isUpright ? [printed.y, printed.x] : [printed.x, printed.y];
  let most: number | null = null;
  for (let i = Math.max(0, from); i < Math.min(from + count, along.length) - 1; i += 1) {
    if (ends.has(i) || along[i + 1]! >= along[i]! || Math.abs(across[i + 1]! - across[i]!) < size) continue;
    most = Math.max(most ?? 0, along[i]!);
  }
  return most;
}

/**
 * Joins what is broken into lines by hand only because the line is full in print, which a screen has no use for.
 * A break after a line with room left, as in a poem, is meant, and so may be any in a title or in small print.
 */
export function joinFullLines(paragraphs: BookPara[], notes: BookPara[], { print, layout, match, upright, body }: Print, numberOf: (page: number) => number | null): ReportItem[] {
  const pages: number[] = [];
  const unsure: BookPara[] = [];
  const running = runningStories(paragraphs, layout, upright);
  for (const para of [...paragraphs, ...notes]) {
    const { size, place, inlines, story } = para;
    if (para.align || para.table !== null || para.isPicture || !size || !place || size > (1 + SAME) * body || !inlines.some(({ kind }) => kind === "break")) continue;
    const reach = reachIn(print, place, para);
    const lines = textOf(para).split("\n");
    const isUpright = upright.has(story);
    // Other than in the running text, the paragraph has to show by itself how long a line is.
    const isOfText = running.has(story) && size >= (1 - SAME) * body;
    const ends = new Map<number, { end: Place; before: number }>();
    inlines.forEach(({ kind }, index) => {
      if (kind !== "break") return;
      const letters = lettersOf(textOf({ inlines: inlines.slice(0, index) }));
      const end = endOf(print, place, reach, letters);
      if (end) ends.set(index, { end, before: letters.length });
    });
    const breaks = [...ends.values()];
    const all = lettersOf(textOf(para)).length;
    const mostOn = new Map<number, number | null>();
    for (const { end: { page, at }, before } of breaks) {
      if (mostOn.has(page)) continue;
      const own = new Set(breaks.flatMap(({ end }) => (end.page === page ? [end.at] : [])));
      const [from, count] = page === place.page ? [place.at, reach] : [at + 1 - (before - reach), all - reach];
      mostOn.set(page, fullLine(size, print[page]!, from, count, own, isUpright));
    }
    // Where one of the breaks is not found, its line would pass for one that ends by itself.
    const lost = inlines.flatMap(({ kind }, index) => {
      const letters = kind === "break" && !ends.has(index) ? lettersOf(textOf({ inlines: inlines.slice(0, index) })).length : 0;
      return letters ? [pageAt(print, para, letters) ?? place.page] : [];
    });
    for (const page of lost) if (mostOn.has(page)) mostOn.set(page, null);
    const isBroken = [...mostOn.values()].every((most) => most === null);
    if (isBroken && breaks.length && !lost.length && isLatinRun(lines)) unsure.push(para);
    if (!isOfText && isBroken && !lines.some((line) => GLOSS.test(line))) continue;
    /** The page the line before a break is on, where it is full. */
    const fullOn = (index: number): number | null => {
      const before = textOf({ inlines: inlines.slice(0, index) });
      // What is quoted may well end where the line does, but where there are several lines, each is meant.
      const isQuoted = CLOSES.test(before);
      if ((ENDS.test(before) && !OPEN.test(before.trimEnd()) && !(isQuoted && lines.length === 2)) || ADDRESS.test(before) || /\n\s*$/.test(before) || isListed(lines, before.split("\n").length - 1)) return null;
      const after = textOf({ inlines: inlines.slice(index + 1) });
      if (!after.trim() || (isBroken && !GLOSS.test(after) ? /^\s/ : /^\s{2}/).test(after) || (isQuoted && /^[「『“‘]/.test(after))) return null;
      const end = ends.get(index)?.end;
      if (!end) return null;
      if (GLOSS.test(after)) return end.page - match.offset;
      const [x, y] = [print[end.page]!.x[end.at]!, print[end.page]!.y[end.at]!];
      const frame = frameAt({ print, layout, match }, para, end);
      if (!frame || (frame.columns ?? 1) > 1) return null;
      const most = mostOn.get(end.page) ?? null;
      // Only letters are measured, and the signs after the last one take room too.
      const signs = /[\p{P}\p{S}\s]*$/u.exec(before)![0].trim().length;
      const isFull = most !== null && most - (isUpright ? y : x) <= (FULL + signs) * size;
      if (isFull) return frame.page;
      if (!isOfText || /^\s/.test(after)) return null;
      return (isUpright ? frame.box.y1 - y : frame.box.x1 - x) <= (FULL + (isQuoted ? signs : 0)) * size ? frame.page : null;
    };
    let isJoined = false;
    /** Whether the page ends at a break, where a second one only sends the rest to the next. */
    const isTurn = (index: number): boolean => ends.get(index)?.before === reach && reach < all;
    /** The breaks that go, counted from the first. */
    const joinedAt: number[] = [];
    para.inlines = inlines.flatMap((one, index): Inline[] => {
      const page = one.kind !== "break" ? null : isJoined && isTurn(index) ? pages.at(-1)! : fullOn(index);
      if (page === null) {
        // The space that began a line stands within one now.
        const own = isJoined && isRun(one) ? [{ ...one, text: one.text.trimStart() }] : [one];
        isJoined = false;
        return own;
      }
      isJoined = true;
      pages.push(page);
      joinedAt.push(inlines.slice(0, index).filter(({ kind }) => kind === "break").length);
      const near = inlines.slice(0, index).filter(isRun).at(-1);
      return near && isBetweenWords(near.text, textOf({ inlines: inlines.slice(index + 1) }).trimStart()) ? [{ ...near, text: " " }] : [];
    });
    if (para.lineSizes) para.lineSizes = para.lineSizes.filter((_, line) => !joinedAt.includes(line - 1));
  }
  return [
    ...(unsure.length ? [{ level: "yellow" as const, code: "lines-unsure", message: `有 ${unsure.length} 段英文每行都手動換行，未能確定是詩還是排版需要，已保留換行，請核對`, pages: numbersOf(unsure.map(({ page }) => page), numberOf) }] : []),
    ...(pages.length ? [{ level: "green" as const, code: "lines-joined", message: `有 ${pages.length} 處句子因排滿一行而手動換行，已接回同一段`, pages: numbersOf(pages, numberOf) }] : []),
  ];
}

/** The signs that a file may have one of for a dash that print draws two letters wide. */
const DASHES = ["─", "—", "―"];
/** A dash that is always two letters wide, which few fonts for reading have. */
const TWO_EM = "\u2e3a";
/** A dash this many times as long as it is high, or longer, takes the room of two letters. */
const WIDE = 1.25;
/** So many letters on either side tell which of the printed dashes one is, or as few as this together. */
const BESIDE = 4;
const BESIDE_MIN = 3;
/** The letter next to a dash is looked for past so many signs. */
const NEAR = 8;
/** So many dashes for one use, all as long, tell of one that cannot be measured. */
const DASHES_MIN = 3;
/** What is told of the words on either side of a dash. */
const CONTEXT = 8;
const HAN_NUMERAL = "[〇○零一二三四五六七八九十百]";
/** What a range from one number to another has before its dash, a lone Han numeral being as likely a word, and what it has after. */
const RANGE_FROM = new RegExp(`(?:\\p{N}|${HAN_NUMERAL}{2}|(?:\\p{N}|${HAN_NUMERAL})\\s*[年月日時頁章節回歲])$`, "u");
const RANGE_TO = new RegExp(`^(?:第?(?:\\p{N}|${HAN_NUMERAL})|[)）])`, "u");
const WORD = /[\p{Script=Latin}\p{N}]/u;

/** The text of a paragraph with a sign for whatever else is in it, so that nothing apart seems side by side. */
const spacedText = ({ inlines }: Pick<StoryPara, "inlines">): string => inlines.map((one) => (isRun(one) ? one.text : one.kind === "note" ? "" : "\n")).join("");

/** Where one of a sign stands alone, but for one alone on its line and a pair with a line break between them. */
function dashesIn(text: string, sign: string): number[] {
  return [...text.matchAll(new RegExp(`(?<![─—―]\\n*)${sign}(?!\\n*[─—―])`, "g"))].map(({ index }) => index).filter((index) => !/(?:^|\n)\s*$/.test(text.slice(0, index)) || !/^\s*(?:\n|$)/.test(text.slice(index + 1)));
}

/** Whether a dash is one of several in one number, as that of a book. */
const isInNumber = (text: string, index: number): boolean => (`${/[\p{N}─—―]*$/u.exec(text.slice(0, index))![0]}${/^[\p{N}─—―]*/u.exec(text.slice(index))![0]}`.match(/\p{N}[─—―](?=\p{N})/gu)?.length ?? 0) > 1;

/** What a dash is used for, as a book may well have one of a range, between Latin words or with a space beside it shorter than the others. */
function useOf(text: string, index: number): "spaced" | "range" | "latin" | "other" {
  const [before, after] = [text.slice(0, index), text.slice(index + 1)];
  if (/\S[^\S\n]+$/.test(before) || /^[^\S\n]/.test(after)) return "spaced";
  if (RANGE_FROM.test(before.trimEnd()) && RANGE_TO.test(after.trimStart())) return "range";
  return WORD.test(lettersOf(before.slice(-NEAR)).slice(-1)) && WORD.test(lettersOf(after.slice(0, NEAR)).slice(0, 1)) ? "latin" : "other";
}

/** The letters on either side of a dash, and whether it is drawn two letters wide where that is known. */
interface Beside {
  before: string;
  after: string;
  isWide: boolean | null;
  /** Which of the printed pages it is on. */
  page: number;
}

/** Those of the printed dashes that stand between the same letters, on the page nearest to where the text is; or else on one beside it those with as many on one side, as a page may draw its words out of order. */
function printedAt(printed: Beside[], text: string, index: number, page: number | null): Beside[] {
  const before = lettersOf(text.slice(0, index)).slice(-BESIDE);
  const after = lettersOf(text.slice(index + 1)).slice(0, BESIDE);
  // With fewer, as in a word that is cut short or a name, only one on its own page between those alone may be it.
  if (before.length + after.length < BESIDE_MIN) return printed.filter((one) => one.page === page && before + after !== "" && one.before.endsWith(before) && one.after.startsWith(after));
  const away = (one: Beside): number => (page === null ? 0 : Math.abs(one.page - page));
  const nearest = (all: Beside[]): Beside[] => {
    const least = Math.min(...all.map(away));
    return all.filter((one) => away(one) === least);
  };
  // At the edge of a page there are fewer to go by.
  const between = printed.filter((one) =>
    one.before.length + one.after.length >= BESIDE_MIN &&
    (one.before.endsWith(before) || (one.before.length < BESIDE && before.endsWith(one.before))) &&
    (one.after.startsWith(after) || (one.after.length < BESIDE && after.startsWith(one.after))));
  if (between.length) return nearest(between);
  if (page === null) return [];
  const beside = nearest(printed.filter((one) => away(one) <= 1 && ((before.length === BESIDE && one.before === before) || (after.length === BESIDE && one.after === after))));
  // A font may give some letters as others, so those next to the dash itself may have to do.
  return beside.length ? beside : printed.filter((one) => {
    if (one.page !== page) return false;
    const [left, right] = [alike([...one.before].reverse(), [...before].reverse()), alike([...one.after], [...after])];
    return left > 0 && right > 0 && left + right >= BESIDE_MIN;
  });
}

/** How many letters two texts begin with alike. */
function alike(a: string[], b: string[]): number {
  const end = a.findIndex((letter, i) => letter !== b[i]);
  return end < 0 ? a.length : end;
}

/** A dash that cannot be measured, with the page of the PDF that it is on where that is known, and the words about it. */
export interface UnsureDash {
  para: StoryPara;
  number: number | null;
  words: string;
}

/** Writes each dash that print draws two letters wide from one sign as two, as it is wanted on a screen. One that cannot be measured is as long as all others for the same use, or else stays as the file has it, whatever room is beside it; both are given back. */
export async function widenDashes(paragraphs: BookPara[], notes: Map<string, StoryPara[]>, { print, match }: Pick<Print, "print" | "match">, pdf: PdfSource): Promise<UnsureDash[]> {
  const printed = print.flatMap(({ letters, dashes = [] }, page) => dashes.map(({ at, length }): Beside => ({
    before: letters.slice(Math.max(0, at - BESIDE), at),
    after: letters.slice(at, at + BESIDE),
    isWide: length === null ? null : length >= WIDE,
    page,
  })));
  const pages = new Map<StoryPara, number>(paragraphs.map((para) => [para, para.page + match.offset]));
  const paras = [...paragraphs, ...[...notes.values()].flat()];
  // What is beside a dash may be in a run of another look, so it is found in the text of them all.
  const all = paras.flatMap((para) => {
    const text = spacedText(para);
    return DASHES.flatMap((sign) => dashesIn(text, sign).map((index) => ({ sign, index }))).map(({ sign, index }) => ({ para, index, text, use: sign + useOf(text, index), own: printedAt(printed, text, index, pages.get(para) ?? null) }));
  });
  // Drawing a page takes long, and most have no dash that is to be measured there.
  const unknown = new Map<number, Beside[]>();
  for (const one of new Set(all.flatMap(({ own }) => own.filter(({ isWide }) => isWide === null)))) append(unknown, print[one.page]!.number, one);
  for (const [number, own] of unknown) {
    const drawn = await drawnDashes(pdf, number);
    for (const one of own) {
      const same = drawn.filter(({ before, after }) => (before || after) && one.before.endsWith(before.slice(-BESIDE)) && one.after.startsWith(after.slice(0, BESIDE)));
      if (same.length && same.every(({ length }) => length >= WIDE === same[0]!.length >= WIDE)) one.isWide = same[0]!.length >= WIDE;
    }
  }
  const wide = new Map<StoryPara, Set<number>>();
  /** Null where print does not tell. */
  const isWideIn = (own: Beside[]): boolean | null => (own.length && own.every(({ isWide }) => isWide === own[0]!.isWide) ? own[0]!.isWide : null);
  const known = new Map<string, boolean[]>();
  for (const { use, own } of all) { const isWide = isWideIn(own); if (isWide !== null) append(known, use, isWide); }
  const unsure: UnsureDash[] = [];
  for (const { para, index, text, use, own } of all) {
    let isWide = isWideIn(own);
    if (isWide === null && !isInNumber(text, index)) {
      const others = known.get(use) ?? [];
      isWide = others.length >= DASHES_MIN && others.every(Boolean);
      const page = pages.get(para);
      const at = own[0]?.page ?? (page === undefined || (para as BookPara).isPageUnsure ? null : pageAt(print, para as BookPara, lettersOf(text.slice(0, index)).length) ?? page);
      unsure.push({ para, number: at === null ? null : print[at]?.number ?? null, words: `${text.slice(0, index).trimStart().slice(-CONTEXT)}${isWide ? "——" : text[index]}${text.slice(index + 1, index + 1 + CONTEXT).trimEnd()}`.replaceAll("\n", " ") });
    }
    if (isWide) wide.set(para, (wide.get(para) ?? new Set<number>()).add(index));
  }
  for (const para of paras) {
    let start = 0;
    para.inlines = para.inlines.map((one) => {
      const from = start;
      start += spacedText({ inlines: [one] }).length;
      return isRun(one) ? { ...one, text: one.text.replace(/[─—―\u2e3a]/g, (dash, at: number) => (dash === TWO_EM || wide.get(para)?.has(from + at) ? "——" : dash)) } : one;
    });
  }
  return unsure;
}

/** Tells of the dashes whose length is not known, by the page of each, or by the title over it where that is not known either. */
export function dashItems(unsure: UnsureDash[], notes: Map<string, StoryPara[]>, titleOver: (para: StoryPara) => string | null): ReportItem[] {
  if (!unsure.length) return [];
  const inNotes = new Set([...notes.values()].flat());
  const whereOf = ({ para, number }: UnsureDash): string => {
    if (number !== null) return pageName(number);
    if (inNotes.has(para)) return "註釋";
    const title = titleOver(para);
    return title ? `〈${title}〉` : pageName(null);
  };
  return [{
    level: "yellow", code: "dashes-unsure", message: `有 ${unsure.length} 個破折號在 PDF 量不到長短，已按書內同類的或 INDD 的寫法處理，請對照印刷`,
    detail: unsure.map((one) => `${whereOf(one)}：${one.words}`).join("\n"), pages: pagesOf(unsure.flatMap(({ number }) => number ?? [])),
  }];
}
