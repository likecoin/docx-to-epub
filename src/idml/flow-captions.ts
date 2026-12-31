import { mainOf } from "./lists.js";
import { areaOf, around, boxOn, gapOf, holds, overlap } from "./layout.js";
import { areAlike, arePaired, gapUnder, isNumberedCaption, isShort, namesTwo, saysSeveral } from "./pictures.js";
import type { Plate } from "./plates.js";
import { letterBox, lettersOf, reachIn } from "./print.js";
import type { BookPara, IdmlBook } from "./read.js";
import { excerpt, textOf } from "./stories.js";
import { pageIn, told } from "./structure.js";
import { cellsIn } from "./tables.js";
import type { ReportItem } from "../types.js";
import type { Box, Graphic, Inline } from "./types.js";

/** What a caption belongs to: a cut picture, or the paragraph that has it. */
type Target = Plate | BookPara;

export interface FlowCaptions {
  /** The captions of each, by their positions. */
  of: Map<Target, number[]>;
  /** The pictures that are of one caption, all of them in their order, by the last. */
  grouped: Map<Target, BookPara[]>;
  /** The captions that may be of two pictures, though they are bound to one. */
  ofTwo: Set<BookPara>;
  report: ReportItem[];
}

/** A picture on a page, and whether it has no caption by itself. */
interface Shown {
  of: Target;
  page: number;
  box: Box;
  isFree: boolean;
}

/** So many captions together on a page are a list of the pictures. */
const LISTED = 3;
/** Two pictures as near to a caption as this leave it unsure whose it is, in points. */
const ALIKE = 5;
/** So many times nearer to one picture than to the next, a caption is of that one. */
const CLEARLY = 2;

/** The frame a paragraph is printed in, of those its story has on the page. */
export function frameOf({ layout, print }: Pick<IdmlBook, "layout" | "print">, { story, page, place }: BookPara): Box | undefined {
  const own = layout.frames.filter((one) => one.story === story && one.page === page).map(({ box }) => box);
  return (place && own.find((box) => holds(box, print[place.page]!.x[place.at]!, print[place.page]!.y[place.at]!))) ?? own[0];
}

const styleOf = ({ styleName, size }: BookPara): string => `${styleName}|${size}`;
const pictureIn = ({ inlines }: BookPara, pictures: ReadonlyMap<string, Graphic>): Graphic[] => inlines.flatMap((one) => (one.kind === "graphic" && !one.inLine ? (pictures.get(one.id) ?? []) : []));

/**
 * Finds the captions that are set in the running text, by the paragraph style that those in frames of their own have, each beside or under one picture.
 * So are found those in frames of their own whose picture was cut out of print, which nothing had bound them to.
 * One that is as near to several, or to none, stays in the text and is told of.
 */
export function flowCaptions(book: IdmlBook, pictures: ReadonlyMap<string, Graphic>, plates: Plate[], isOther: (index: number) => boolean): FlowCaptions {
  const { paragraphs, print, layout } = book;
  // Where captions are set as the text is, nothing tells them from it.
  const letters = new Map<string, number>();
  for (const para of paragraphs) if (!para.isPlaced && !para.isCaption) letters.set(styleOf(para), (letters.get(styleOf(para)) ?? 0) + textOf(para).length);
  const usual = mainOf(letters);
  const known = new Set(paragraphs.filter((para) => para.isCaption && para.styleName).map(styleOf).filter((style) => style !== usual));
  const of: FlowCaptions["of"] = new Map();
  const gone = new Set(plates.flatMap(({ caption, words }) => [...caption, ...words]));
  const inFrame = ({ story, page }: BookPara): BookPara[] => paragraphs.filter((one) => one.isPlaced && one.story === story && one.page === page);
  const own = paragraphs.flatMap((para, index) => (known.has(styleOf(para)) && !para.isPicture && !para.isCaption && !para.isOfText && para.table === null && !gone.has(index) && !isOther(index) && isShort({ paragraphs: para.isPlaced ? inFrame(para) : [para] }) ? [index] : []));
  // Those that have a caption are none a caption may be of, but tell of one that stands by them.
  const all: Shown[] = [
    ...plates.filter(({ isTable, isFull }) => !isTable && !isFull).map((one): Shown => ({ of: one, page: one.page, box: one.box, isFree: !one.caption.length })),
    ...paragraphs.flatMap((para, index) => (textOf(para).trim() || gone.has(index) || isOther(index) ? [] : pictureIn(para, pictures).flatMap((one) =>
      // One over the binding is on both pages.
      (one.pages.length > 1 ? one.pages : [one.page]).map((page): Shown => ({ of: para, page, box: page === one.page ? one.box : boxOn(layout, one, page), isFree: !paragraphs[index + 1]?.isCaption }))))),
  ];
  const printedBox = (para: BookPara): Box => {
    const { page, at } = para.place!;
    const { x, y } = print[page]!;
    return x.slice(at, Math.max(at + 1, reachIn(print, para.place!, para) + 1)).map((left, i) => letterBox(left, y[at + i]!, para.size ?? 0, book.isVertical)).reduce(around);
  };
  const grouped: FlowCaptions["grouped"] = new Map();
  const unsure: number[] = [];
  for (const index of own) {
    const para = paragraphs[index]!;
    const before = paragraphs[index - 1];
    const onPage = all.filter(({ page }) => page === para.page);
    const near = onPage.filter(({ isFree }) => isFree);
    let found: Target | undefined;
    const frame = para.isPlaced ? frameOf(book, para) : undefined;
    // What is within a picture is one of its labels, and a frame that has more than captions is no caption.
    if (frame && (onPage.some((one) => overlap(one.box, frame) > 0.5 * areaOf(frame)) || !inFrame(para).every((one) => known.has(styleOf(one)) || !textOf(one).trim()))) {
      if (near.length) unsure.push(index);
      continue;
    }
    // Right under a line of pictures alone, it is of all of them.
    if (before && before.story === para.story && before.page === para.page && !textOf(before).trim() && near.some((one) => one.of === before)) found = before;
    else if (frame || para.place) {
      const box = frame ?? printedBox(para);
      const far = near.map((one) => ({ ...one, gap: gapOf(one.box, box) })).sort((a, b) => a.gap - b.gap);
      const gaps = far.filter((one) => gapUnder(one.box, box) !== null);
      if (gaps[0] && (gaps[1] === undefined || gaps[1].of === gaps[0].of || gaps[1].gap - gaps[0].gap > ALIKE)) found = gaps[0].of;
      // The only one of a page may stand anywhere in its margin, and is of all of a group.
      if (frame && near.length && own.every((at) => paragraphs[at]!.page !== para.page || (paragraphs[at]!.story === para.story && frameOf(book, paragraphs[at]!) === frame))) {
        const first = far.find((one) => one.of === found) ?? far[0]!;
        const group = [first];
        for (const one of group) group.push(...far.filter((other) => !group.includes(other) && arePaired(one.box, other.box)));
        const isSure = found || far.every((one) => group.includes(one) || one.gap > CLEARLY * first.gap);
        const whole = [...new Set(group.map((one) => one.of))];
        const together = paragraphs.filter((one) => one.isPicture && whole.includes(one));
        // Only those the file has as pictures can be put together.
        const last = together.length === whole.length ? together.at(-1) : undefined;
        // One as near to a picture that has its caption may be a note on that.
        const isOfTaken = onPage.some((one) => !one.isFree && gapOf(one.box, box) <= CLEARLY * first.gap);
        found = !isSure || isOfTaken ? undefined : whole.length > 1 ? last : first.of;
        if (found && whole.length > 1) grouped.set(found, together);
      }
    }
    const lines = found && of.get(found);
    // What another line is of already is not of this one, but where the two are one caption.
    if (!found || (lines && lines.at(-1) !== index - 1)) {
      if (near.length) unsure.push(index);
    } else if (lines) lines.push(index);
    else of.set(found, [index]);
  }
  const ofTwo = captionsOfTwo(paragraphs, all, { of, grouped });
  // What begins with the number of a picture, in a frame of its own or set otherwise than the text, says itself that it is a caption.
  const settled = new Set([...unsure, ...[...of.values()].flat()]);
  const alone = paragraphs.flatMap((para, index) => (isNumberedCaption(textOf(para)) && !settled.has(index) && !para.isCaption && !para.isOfText && para.table === null && !gone.has(index) && !isOther(index) && (para.isPlaced || styleOf(para) !== usual) ? [index] : []));
  const unbound = alone.filter((index) => alone.filter((at) => paragraphs[at]!.story === paragraphs[index]!.story && paragraphs[at]!.page === paragraphs[index]!.page).length < LISTED);
  const line = (index: number): { number: number | null; said: string } => ({ number: pageIn(book, index), said: excerpt(textOf(paragraphs[index]!).trim()) });
  const bound = [...of.values()].flat().sort((a, b) => a - b);
  return {
    of,
    grouped,
    ofTwo: new Set(ofTwo.map((index) => paragraphs[index]!)),
    report: [
      ...told("captions-in-text", `有 ${bound.length} 段排在正文裏的圖說，已按樣式和位置放到所屬的圖下面`, bound.map(line)).map((item) => ({ ...item, level: "green" as const })),
      ...told("captions-unsure", `有 ${unsure.length} 段文字的樣式與圖說相同，但未能確定屬於哪一幅圖，已留在正文，請核對`, unsure.map(line)),
      ...told("caption-unbound", `有 ${unbound.length} 條圖說找不到所屬的圖，已留在正文，請核對圖和圖說的位置`, unbound.map(line)),
      ...told("captions-of-two", `有 ${ofTwo.length} 條圖說可能同時說兩張大小相近的圖，請核對圖說屬於一張還是兩張`, ofTwo.map(line)),
    ],
  };
}

/** The captions that name two things where another picture as large as theirs has none, by their positions. */
function captionsOfTwo(paragraphs: BookPara[], all: Shown[], { of, grouped }: Pick<FlowCaptions, "of" | "grouped">): number[] {
  const shared = new Set<Target>([...grouped.values()].flat());
  const positions = new Map(paragraphs.map((para, index) => [para, index]));
  const captionsOf = (one: Target): number[] => {
    if (!("inlines" in one)) return [...one.caption, ...(of.get(one) ?? [])];
    const own: number[] = [];
    for (let at = positions.get(one)! + 1; paragraphs[at]?.isCaption; at += 1) own.push(at);
    return [...own, ...(of.get(one) ?? [])];
  };
  const isBare = (one: Shown): boolean => one.isFree && !of.has(one.of) && !shared.has(one.of);
  const found = all.flatMap((one) => {
    if (shared.has(one.of)) return [];
    const [index, ...more] = captionsOf(one.of).filter((at) => textOf(paragraphs[at]!).trim());
    if (index === undefined || more.length) return [];
    const text = textOf(paragraphs[index]!);
    return namesTwo(text) && !saysSeveral(text) && all.some((other) => other.of !== one.of && other.page === one.page && isBare(other) && areAlike(other.box, one.box)) ? [index] : [];
  });
  return [...new Set(found)].sort((a, b) => a - b);
}

export interface PictureLabels {
  /** The words right over each picture, by its id. */
  of: Map<string, Inline[]>;
  /** The rows they are, by their positions. */
  rows: Set<number>;
}

/** A label over a picture is a name or a few words. */
const LABEL_LETTERS = 12;

/** The names over pictures that stand side by side, where a table has them in a row of its own right over as many pictures in the next. */
export function labelsOver({ paragraphs }: Pick<IdmlBook, "paragraphs">, hasPicture: (id: string) => boolean): PictureLabels {
  const out: PictureLabels = { of: new Map(), rows: new Set() };
  for (const [index, para] of paragraphs.entries()) {
    const under = paragraphs[index + 1];
    if (para.table === null || para.isPicture || para.inlines.some((one) => one.kind === "gap" && one.isWithin) || !under || under.story !== para.story || textOf(under).trim() || paragraphs[index - 1]?.table === para.table) continue;
    const ids = under.inlines.flatMap((one) => (one.kind === "graphic" ? [one.id] : []));
    const cells = cellsIn(para);
    const isLabel = (inlines: Inline[]): boolean => { const { length } = lettersOf(textOf({ inlines })); return length > 0 && length <= LABEL_LETTERS && inlines.every(({ kind }) => kind === "text"); };
    if (ids.length < 2 || cells.length !== ids.length || !ids.every(hasPicture) || !cells.every(isLabel)) continue;
    ids.forEach((id, i) => out.of.set(id, cells[i]!));
    out.rows.add(index);
  }
  return out;
}
