import type { PdfPictures, Raster } from "../tables/pdf.js";
import type { ReportItem } from "../types.js";
import { areaOf, around, boxOn, clipped, fromPdf, gapOf, likeness, overlap, shifted, type Layout } from "./layout.js";
import type { Drawn } from "./lettering.js";
import { append, pagesOf } from "./lists.js";
import { lettersOf, usualSize, type Place, type PrintedPage } from "./print.js";
import { notesOf, textOf, type Stories } from "./stories.js";
import type { Box, Graphic, StoryPara } from "./types.js";
import { HOLLOW, REPEATED, nameIn, placeOf, sizeOf, sortLeftovers, unfoundPages, type Leftovers, type Mark, type Split } from "./untold.js";
import { isBare } from "./whole-pages.js";
import { cropped, scaled } from "./capture.js";
import { isCode, isSquare } from "./codes.js";

type Reason = "not-in-pdf" | "spread" | "full-page" | "text-over" | "composite" | "decoration" | "tiny";

export interface SkippedPicture {
  reason: Reason;
  /** The page's name in InDesign, and its number in the PDF, null when it has none. */
  page: string;
  number: number | null;
  /** The numbers of the other pages it goes on over. */
  others?: number[];
  file: string;
  /** Its page in the layout, and what shows of it there. */
  at: { page: number; box: Box };
}

const FULL_PAGE = 0.75;
/** Of its page, a repeated picture that takes less than this decorates it. */
const SMALL = 0.08;
/** Smaller on both sides than this, in points, it is an ornament. */
const TINY = 40;
/** A thread this long is the running text. */
const LONG = 3;
/** What two boxes may share where they only touch. */
const TOUCHING = 0.03;

/** Text this near a picture's edge, such as a folio under it, is not on it. */
const EDGE = 6;

/** Letters stand this far out of their frame at most, in points. */
export const OUT = 12;

const within = ({ x0, y0, x1, y1 }: Box, x: number, y: number, edge = EDGE): boolean => x > x0 + edge && x < x1 - edge && y > y0 + edge && y < y1 - edge;

/** Boxes this alike are of one picture. */
const SAME = 0.6;

/** What shows of each image of a page. The PDF gives one pasted into a smaller shape whole, and each is of one graphic at most. */
export function shownBoxes(images: Box[], graphics: Pick<Graphic, "box" | "whole">[]): Box[] {
  const pairs = images
    .flatMap((image, i) => graphics.map((graphic) => ({ i, graphic, like: Math.max(likeness(image, graphic.box), graphic.whole ? likeness(image, graphic.whole) : 0) })))
    .filter(({ like }) => like >= SAME)
    .sort((a, b) => b.like - a.like);
  const out = [...images];
  const [placed, used] = [new Set<number>(), new Set<unknown>()];
  for (const { i, graphic } of pairs) {
    if (placed.has(i) || used.has(graphic)) continue;
    placed.add(i);
    used.add(graphic);
    if (graphic.whole) out[i] = graphic.box;
  }
  return out;
}

/** The images of a page of the PDF as far as they show, from the top left of it. */
export function shownImages({ layout, print, offset }: { layout: Layout; print: PrintedPage[]; offset: number }, number: number, images: number[][]): Box[] {
  const halves = print.flatMap((printed, at) => (printed.number === number ? [{ printed, on: at - offset }] : []));
  if (!halves.length) return [];
  const usual = usualSize(layout.pages);
  const trim = halves.map(({ printed: { left, top }, on }) => { const { width, height } = layout.pages[on] ?? usual; return { x0: left, y0: top, x1: left + width, y1: top + height }; }).reduce(around);
  const graphics = layout.graphics.flatMap((graphic) => {
    // The part of it that is on this page may be the smaller.
    const half = halves.find(({ on }) => on === graphic.page) ?? halves.find(({ on }) => graphic.pages.includes(on) || graphic.bled?.includes(on));
    if (!half) return [];
    const { left, top } = half.printed;
    const here = (box: Box): Box => clipped(shifted(boxOn(layout, { page: graphic.page, box }, half.on), left, top), trim);
    return [{ box: here(graphic.box), ...(graphic.whole && { whole: here(graphic.whole) }) }];
  });
  return shownBoxes(images.map((box) => clipped(fromPdf(box, halves[0]!.printed.view), trim)), graphics);
}

/** Letters not found are elsewhere when they are this many times those printed where they should be. */
const MISSING = 1.2;

/** Whether pages lie side by side with nothing between, so that what goes over them can be put together. */
function areJoined({ pages }: Layout, own: number[]): boolean {
  const sides = own.map((at) => pages[at]!).sort((a, b) => a.left - b.left);
  return sides.every((page, i) => !i || (Math.abs(page.top - sides[i - 1]!.top) < 1 && Math.abs(page.height - sides[i - 1]!.height) < 1 && Math.abs(page.left - sides[i - 1]!.left - sides[i - 1]!.width) < 1));
}

/** A picture set anew keeps its shape but for this share of it, and takes this much of its page. */
const SHAPE = 0.05;
const RESET_LEAST = 0.4;

/** Pictures over a whole spread that the PDF has on one page of its own, made smaller to go on it, as a fold-out has. The other page is one it lacks. */
export function resetPictures({ layout, print, offset, found }: { layout: Layout; print: PrintedPage[]; offset: number; found: PdfPictures[] }): Map<string, Graphic> {
  // Not those past its end.
  const isLacking = (on: number): boolean => on + offset >= 0 && on + offset < print.length && !print[on + offset];
  const out = new Map<string, Graphic>();
  for (const graphic of layout.graphics) {
    const own = [...new Set([graphic.page, ...graphic.pages])];
    const there = own.filter((on) => print[on + offset]);
    if (there.length !== 1 || own.length < 2 || !own.every((on) => on === there[0] || isLacking(on)) || !areJoined(layout, own)) continue;
    const page = there[0]!;
    const { number, view } = print[page + offset]!;
    if (print.filter((one) => one.number === number).length > 1) continue;
    const { box } = graphic;
    const shapeOf = (one: Box): number => Math.log((one.x1 - one.x0) / (one.y1 - one.y0));
    const [x0, y0, x1, y1] = view as [number, number, number, number];
    const alike = (found[number - 1]?.images ?? []).map((one) => fromPdf(one, view)).filter((one) => areaOf(one) >= RESET_LEAST * (x1 - x0) * (y1 - y0)).filter((one) => Math.abs(shapeOf(one) - shapeOf(box)) <= SHAPE);
    if (alike.length !== 1) continue;
    const { width, height } = layout.pages[page]!;
    out.set(graphic.id, { ...graphic, page, pages: [page], box: clipped(boxOn(layout, graphic, page), { x0: 0, y0: 0, x1: width, y1: height }), reset: { number, box: alike[0]! } });
  }
  return out;
}

/** Drawn at so many pixels to the point, the squares of a small code are told apart. */
const CODE_SCALE = 6;

/** Whether both sides are so short that it is an ornament. */
const isTiny = ({ x0, y0, x1, y1 }: Box): boolean => x1 - x0 < TINY && y1 - y0 < TINY;

/** Marks the pictures on so many pages that they would be taken to adorn them, but are codes to scan, as a reader needs them wherever they are. */
export async function markCodes({ layout, print, offset }: { layout: Layout; print: PrintedPage[]; offset: number }, draw: (number: number, scale: number) => Promise<Raster>): Promise<void> {
  const placesOf = new Map<string, Graphic[]>();
  for (const one of layout.graphics) if (one.source) append(placesOf, one.source, one);
  /** Those that may be codes, by the page one of them is on, as each page takes much memory. */
  const maybe = new Map<number, { all: Graphic[]; box: Box }[]>();
  for (const all of placesOf.values()) {
    if (new Set(all.map(({ page }) => page)).size < REPEATED) continue;
    const one = all.find(({ page, box }) => {
      const { width, height } = layout.pages[page]!;
      const isWhole = box.x0 >= 0 && box.y0 >= 0 && box.x1 <= width && box.y1 <= height;
      return print[page + offset] && isWhole && isSquare(box) && !isTiny(box) && areaOf(box) < SMALL * width * height;
    });
    if (one) append(maybe, one.page, { all, box: one.box });
  }
  for (const [page, own] of maybe) {
    const { number, left, top } = print[page + offset]!;
    const raster = await draw(number, CODE_SCALE);
    for (const { all, box } of own) if (isCode(cropped(raster, scaled(shifted(box, left, top), CODE_SCALE)))) for (const one of all) one.isRepeatedCode = true;
  }
}

/** Tells the pictures that stand on their own, which can be cut out of the PDF, from all that take judgement. */
export function sortPictures({ layout, print, offset, stories, flow = [], isHidden = (): boolean => false, isInCaption = (): boolean => false, isPhoto = (): boolean => false, reset = new Map() }: { reset?: ReadonlyMap<string, Graphic>; layout: Layout; print: PrintedPage[]; offset: number; stories: Stories; isHidden?: (page: number, i: number) => boolean; isInCaption?: (page: number, i: number) => boolean; isPhoto?: (page: number, box: Box) => boolean; flow?: { story: string; page: number; place: Place | null; inlines: StoryPara["inlines"] }[] }): { single: Graphic[]; skipped: SkippedPicture[] } {
  const single: Graphic[] = [];
  const skipped: SkippedPicture[] = [];
  const pagesOf = new Map<string, Set<number>>();
  for (const { source, page } of layout.graphics) if (source) pagesOf.set(source, (pagesOf.get(source) ?? new Set()).add(page));

  /** The pages of each story's frames. */
  const threads = new Map<string, number[]>();
  for (const { story, page } of layout.frames) append(threads, story, page);
  const isOutlined = (story: string): boolean =>
    (stories.paragraphs.get(story) ?? []).some((para) => {
      const letters = lettersOf(textOf(para));
      return letters !== "" && !threads.get(story)!.some((page) => print[page + offset]?.letters.includes(letters.slice(0, 8)));
    });
  // The frames of the running text go on behind pictures, so there it takes a page none of whose paragraphs are found.
  const isOutlinedOn = (story: string, page: number): boolean => {
    if (threads.get(story)!.length < LONG) return isOutlined(story);
    const own = flow.filter((para) => para.story === story);
    const next = own.findIndex((para) => para.place && para.page >= page);
    if (own[next]?.page === page) return false;
    // Those lost between what is found before the page and after it may be on it, unless print has as many there in other words.
    const before = (next < 0 ? own : own.slice(0, next)).reverse();
    const last = before.findIndex((para) => para.place);
    const lengthOf = (para: (typeof own)[number]): number => lettersOf(textOf(para)).length;
    const lost = before.slice(0, last < 0 ? undefined : last).reduce((sum, para) => sum + lengthOf(para), 0);
    const pages = threads.get(story)!.map((one) => one + offset);
    const from = before[last]?.place ? { ...before[last].place, at: before[last].place.at + lengthOf(before[last]) } : { page: Math.min(...pages), at: 0 };
    const to = own[next]?.place ?? { page: Math.max(...pages) + 1, at: 0 };
    // Only what is printed in its own frames may be of it, and the notes there are not.
    let printed = 0;
    for (let at = Math.max(0, from.page); at <= Math.min(to.page, print.length - 1); at += 1) {
      const frames = layout.frames.filter((one) => one.story === story && one.page === at - offset);
      const { x, y } = print[at] ?? { x: [], y: [] };
      for (let i = at === from.page ? from.at : 0; i < (at === to.page ? to.at : x.length); i += 1) if (frames.some(({ box }) => within(box, x[i]!, y[i]!, -OUT))) printed += 1;
    }
    const noted = own.filter(({ place }) => place && place.page >= from.page && place.page <= to.page).flatMap(notesOf).flatMap((id) => stories.notes.get(id) ?? []).reduce((sum, para) => sum + lettersOf(textOf(para)).length, 0);
    return lost > MISSING * Math.max(0, printed - noted);
  };

  for (const graphic of layout.graphics) {
    const anew = reset.get(graphic.id);
    if (anew) {
      single.push(anew);
      continue;
    }
    const { page, pages, file, source } = graphic;
    const { label, width, height } = layout.pages[page]!;
    const printed = print[page + offset];
    /** What shows of it on each of its pages, from the top left of that page. */
    const parts = pages.map((on) => ({ on, seen: clipped(boxOn(layout, graphic, on), { x0: 0, y0: 0, x1: layout.pages[on]!.width, y1: layout.pages[on]!.height }) })).filter(({ seen }) => areaOf(seen) > 0);
    const visible = parts.map(({ on, seen }) => boxOn(layout, { page: on, box: seen }, page)).reduce(around);
    const crossesOn = (on: number, seen: Box) => (other: Box): boolean => overlap(seen, other) > TOUCHING * Math.min(areaOf(seen), areaOf(other));
    const isSpread = parts.length > 1;
    let isUnderCaption = false;
    const hasText = parts.some(({ on, seen }) => {
      const own = print[on + offset];
      const over = [...(own?.x.keys() ?? [])].filter((i) => within(seen, own!.x[i]!, own!.y[i]!) && !isHidden(on + offset, i));
      // No one is asked about a spread, so a caption printed over it is taken off here.
      const isCaption = isSpread && over.length > 0 && over.every((i) => isInCaption(on + offset, i)) && parts.every((part) => isPhoto(part.on + offset, part.seen));
      isUnderCaption ||= isCaption;
      return (over.length > 0 && !isCaption) ||
        // Words outlined for print are only in the InDesign file.
        layout.frames.some((frame) => frame.page === on && crossesOn(on, seen)(frame.box) && isOutlinedOn(frame.story, on));
    });
    const isCrossed = parts.some(({ on, seen }) => layout.graphics.some((other) => other !== graphic && other.pages.includes(on) && crossesOn(on, seen)(boxOn(layout, other, on))));
    const reason: Reason | null =
      !printed ? "not-in-pdf"
      : !areJoined(layout, parts.map(({ on }) => on)) || parts.some(({ on }) => !print[on + offset]) ? "spread"
      : (pagesOf.get(source ?? "")?.size ?? 0) >= REPEATED && areaOf(visible) < SMALL * width * height && !graphic.isRepeatedCode ? "decoration"
      : isTiny(visible) ? "tiny"
      // One over a whole spread with no words on it is there to be seen, but a page may have a ground alone, and so may a spread that shares it.
      : areaOf(visible) >= FULL_PAGE * width * height && !(isSpread && (!source || pagesOf.get(source)!.size === 1)) ? "full-page"
      : hasText ? "text-over"
      : isCrossed ? "composite"
      : null;
    const others = parts.flatMap(({ on }) => print[on + offset]?.number ?? []).filter((number) => number !== printed?.number);
    if (reason) skipped.push({ reason, page: label, number: printed?.number ?? null, ...(others.length && { others }), file, at: { page, box: visible } });
    else single.push({ ...graphic, pages: parts.map(({ on }) => on), box: visible, ...(isUnderCaption ? { isUnderCaption } : {}) });
  }
  return { single, skipped };
}

/** Of a page, what a picture must take at the least to be told of. */
const NOTICED = 0.01;
const DRAWINGS = 10;
/** What shows of the next page's picture where the two meet is narrower than this, in points. */
const STRIP = 24;
/** A line of running text that is printed as outlines is no higher than this, in points. */
const LINE_HIGH = 24;
/** Nor is the sign of a publisher lower than this. */
const SIGN = 12;

/** What shows on a page by less than this, in points, is of its edge. */
const RIM = 2;
/** A page that opens a part has no more letters than this. */
const isOfFew = (letters: number): boolean => letters > 0 && letters <= 80;
/** The kind of what is too small for its size alone to tell of it. */
export const SLIGHT = "細小圖形";
/** A picture that is an image, which is less often but an ornament than what is drawn. */
export const IMAGE = "圖片";

export interface StrayPicture {
  /** The page of the PDF, counted from 1. */
  number: number;
  kind: string;
  /** Whether all that the first page of the book has is small, as the sign of whoever publishes it is. */
  isSign?: boolean;
}

/** What the PDF has that the InDesign file has no placed picture for. */
export interface Stray {
  /** The pages with pictures, such as a logo drawn in it. */
  stray: StrayPicture[];
  /** Lettering that is drawn as shapes, where neither file has it as text. */
  lettering: Mark[];
  /** Frames, repeated ornaments and specks, which are taken for no picture. */
  ornaments: Mark[];
}

/** Finds what only the PDF has, so that nothing it shows is left out untold. */
export async function strayPictures({ layout, print, offset, paragraphs, found, split, draw }: { split: Split; /** Draws a page of the PDF at a pixel to the point. */ draw: (number: number) => Promise<Raster>; layout: Layout; print: PrintedPage[]; offset: number; found: PdfPictures[]; paragraphs: { page: number; story: string; place: unknown; inlines: StoryPara["inlines"] }[] }): Promise<Stray> {
  if (!found.length) return { stray: [], lettering: [], ornaments: [] };
  // Words turned into outlines are drawings too.
  const outlined = new Set(paragraphs.filter((para) => !para.place && lettersOf(textOf(para))).map(({ page }) => page + offset));
  const isUnfound = unfoundPages(paragraphs, layout.frames, (page) => print[page + offset]?.letters ?? "");
  const leftovers: Leftovers[] = [];
  const pages = new Map<number, string>();
  /** Small pictures by their size: the same one on many pages decorates them. */
  const small = new Map<string, Mark[]>();
  /** Likewise what is drawn in a path or a few. */
  const alone = new Map<string, Mark[]>();
  /** And large pictures beside the pages that open parts, by their place. */
  const large = new Map<string, Mark[]>();
  /** What is drawn on each page. */
  const sketches: { number: number; left: number; top: number; whole: number; strokes: Box[]; hasLetters: (box: Box) => boolean }[] = [];
  for (let number = 1; number <= found.length; number += 1) {
    const { images, drawings, parts, rules } = found[number - 1]!;
    for (const [at, printed] of print.entries()) {
      // A page that print lacks leaves a gap.
      if (printed?.number !== number) continue;
      // One only the PDF has, such as a cover, is as large as the rest.
      const page = layout.pages[at - offset] ?? usualSize(layout.pages);
      const onPage = ([x0, y0, x1, y1]: number[]): Box => {
        const [left, top] = [printed.view[0]! + printed.left, printed.view[3]! - printed.top];
        return { x0: Math.max(0, x0! - left), y0: Math.max(0, top - y1!), x1: Math.min(page.width, x1! - left), y1: Math.min(page.height, top - y0!) };
      };
      const known = layout.graphics.filter(({ pages: own }) => own.includes(at - offset)).map(({ page: on, box, whole }) => {
        const boxHere = (one: Box): Box => clipped(boxOn(layout, { page: on, box: one }, at - offset), { x0: 0, y0: 0, x1: page.width, y1: page.height });
        return { box: boxHere(box), ...(whole && { whole: boxHere(whole) }) };
      });
      const isStray = (box: Box): boolean => areaOf(box) > 0 && !known.some((one) => overlap(one.box, box) > 0.5 * areaOf(box));
      const whole = page.width * page.height;
      // One that goes over the edge may be cut so that it shows beyond that alone, as the picture of the page beside does.
      const seen: Box[] = [];
      let raster: Raster | undefined;
      for (const box of images.map(onPage)) {
        const isAtEdge = box.x0 <= 0 || box.y0 <= 0 || box.x1 >= page.width || box.y1 >= page.height;
        // The edge itself may be drawn over by a hair.
        const within = { x0: Math.max(RIM, box.x0), y0: Math.max(RIM, box.y0), x1: Math.min(page.width - RIM, box.x1), y1: Math.min(page.height - RIM, box.y1) };
        if (!isAtEdge || !isStray(box) || (areaOf(within) > 0 && !isBare((raster ??= await draw(number)), shifted(within, printed.left, printed.top)))) seen.push(box);
      }
      const unknown = shownBoxes(seen, known).filter(isStray);
      const stray = unknown.filter((box) => areaOf(box) > NOTICED * whole && Math.min(box.x1 - box.x0, box.y1 - box.y0) > STRIP);
      // One on a page of no words, beside one of few, may go on from that as its lines do.
      const isBeside = !printed.letters.length && layout.pages.some(({ spread }, other) => other !== at - offset && spread === layout.pages[at - offset]?.spread && isOfFew(print[other + offset]?.letters.length ?? 0));
      for (const box of stray) {
        if (areaOf(box) < SMALL * whole) append(small, nameIn(small, sizeOf(box)), { number, box: shifted(box, printed.left, printed.top) });
        else if (!isBeside) pages.set(number, IMAGE);
        else append(large, nameIn(large, placeOf(box)), { number, box: shifted(box, printed.left, printed.top) });
      }
      const hasLetters = (box: Box): boolean => printed.x.some((x, i) => x >= box.x0 - 2 && x <= box.x1 + 2 && printed.y[i]! >= box.y0 - 2 && printed.y[i]! <= box.y1 + 2);
      const drawn = drawings.map((one, i): Drawn => ({ box: onPage(one), parts: parts?.[i] ?? 1 })).filter(({ box }) => areaOf(box) > 0);
      const lettered = new Set(drawn.filter(({ box }) => hasLetters(box)));
      const bare = drawn.filter((one) => !lettered.has(one));
      // Words the InDesign file has are in the book, however they are printed.
      const said = layout.frames.filter(({ story, page: on }) => on === at - offset && isUnfound(story, on)).map(({ box }) => box);
      // A line of them is no drawing where the page has no other letters.
      const isLine = (box: Box): boolean => !printed.letters.length && Math.min(box.x1 - box.x0, box.y1 - box.y0) <= LINE_HIGH && said.some((frame) => overlap(frame, box) > 0.5 * areaOf(box));
      if (!outlined.has(at)) sketches.push({ number, left: printed.left, top: printed.top, whole, strokes: bare.map(({ box }) => box).filter((box) => isStray(box) && !isLine(box)), hasLetters });

      leftovers.push({
        number, left: printed.left, top: printed.top, area: whole, bare, isStray, hasLetters,
        lettered: [...lettered].map(({ box }) => box).filter(isStray),
        images: unknown.filter((box) => !stray.includes(box)),
        plain: (rules ?? []).map(onPage).filter((box) => box.x1 >= box.x0 && box.y1 >= box.y0),
        said,
      });
    }
  }
  const tellAs = (kind: string) => ({ number }: Mark): void => {
    if (!pages.has(number)) pages.set(number, kind);
  };
  // A figure drawn in one place on many pages dresses them, and is apart from what one of them has besides.
  const placed = new Map<string, Set<number>>();
  for (const { number, strokes } of sketches) for (const box of strokes) placed.set(placeOf(box), (placed.get(placeOf(box)) ?? new Set()).add(number));
  const isOften = (box: Box): boolean => placed.get(placeOf(box))!.size >= REPEATED;
  let known: Map<string, Set<number>> | undefined;
  /** On which pages shapes of each size are, which few books are asked for. */
  const sizesOf = (): Map<string, Set<number>> => {
    if (known) return known;
    known = new Map();
    for (const { number, strokes } of sketches) for (const box of strokes) {
      const name = nameIn(known, sizeOf(box));
      known.set(name, (known.get(name) ?? new Set()).add(number));
    }
    return known;
  };
  /** Whether shapes that come again and again stand around words, wherever on their pages those are, as the frame of a card does. */
  const isFrame = (own: Box[], hasLetters: (box: Box) => boolean): boolean => {
    const box = own.reduce(around);
    return own.reduce((sum, one) => sum + areaOf(one), 0) < HOLLOW * areaOf(box) && hasLetters(box) && own.every((one) => sizesOf().get(nameIn(sizesOf(), sizeOf(one)))!.size >= REPEATED);
  };
  const figures = new Map<string, Mark[]>();
  for (const { number, left, top, whole, strokes, hasLetters } of sketches) {
    const isDrawn = (own: Box[]): boolean => own.length >= DRAWINGS && areaOf(own.reduce(around)) > NOTICED * whole;
    const [often, own] = [strokes.filter(isOften), strokes.filter((box) => !isOften(box))];
    if (isDrawn(often) && !isFrame(often, hasLetters)) append(figures, nameIn(figures, placeOf(often.reduce(around))), { number, box: shifted(often.reduce(around), left, top) });
    if (isDrawn(own) && !isFrame(own, hasLetters)) tellAs("圖形或標誌")({ number, box: own[0]! });
    // A few paths are each told of by themselves.
    for (const box of strokes.length < DRAWINGS ? strokes : own.length < DRAWINGS ? own : []) {
      if (areaOf(box) <= NOTICED * whole) continue;
      if (areaOf(box) < SMALL * whole) append(alone, nameIn(alone, sizeOf(box)), { number, box: shifted(box, left, top) });
      else tellAs("圖形或標誌")({ number, box });
    }
  }
  const { lettering, slight, ornaments } = await sortLeftovers(leftovers, split, [
    { byName: small, once: ({ number }): void => void pages.set(number, IMAGE) },
    { byName: large, once: ({ number }): void => void pages.set(number, IMAGE) },
    { byName: figures, once: tellAs("圖形或標誌") },
    { byName: alone, once: tellAs("圖形或標誌") },
  ]);
  slight.forEach(tellAs(SLIGHT));
  const first = print[offset];
  const isSign = (number: number): boolean => number === first?.number && !first.letters.length && !paragraphs.some(({ page }) => page === 0);
  const sign = ornaments.find(({ number, box }) => isSign(number) && !pages.has(number) && Math.min(box.x1 - box.x0, box.y1 - box.y0) >= SIGN && areaOf(box) < SMALL * areaOf({ x0: 0, y0: 0, x1: layout.pages[0]!.width, y1: layout.pages[0]!.height }));
  if (sign) pages.set(sign.number, SLIGHT);
  return {
    stray: [...pages].sort(([a], [b]) => a - b).map(([number, kind]) => ({ number, kind, ...(kind === SLIGHT && isSign(number) && { isSign: true }) })),
    lettering, ornaments: sign ? ornaments.filter(({ number }) => number !== sign.number) : ornaments,
  };
}

/** The pictures only the PDF has, for someone to look at on its page, those of the pages `unasked` by themselves, as there may be more than a model is asked about. */
export function strayItems(stray: StrayPicture[], unasked: ReadonlySet<number>): ReportItem[] {
  const told = (code: string, all: StrayPicture[], message: string): ReportItem[] => (!all.length ? [] : [{
    level: "yellow", code, message, detail: all.map(({ number, kind, isSign }) => `PDF 第 ${number} 頁：${isSign ? "標誌" : kind}`).join("\n"), pages: all.map(({ number }) => number),
  }]);
  const asked = stray.filter(({ number }) => !unasked.has(number));
  const others = stray.filter(({ number }) => unasked.has(number));
  return [
    ...told("pdf-only-picture", asked, `PDF 有 ${asked.length} 頁的圖沒有放入 EPUB，請按頁碼核對；如需要，請自行補圖`),
    ...told("pictures-unasked", others, `有 ${others.length} 頁未經 AI 判斷，圖沒有放入 EPUB，請按頁碼核對；如需要，請自行補圖`),
  ];
}

const CAPTION_CHARS = 200;
export const CAPTION_GAP = 30;
/** One that begins with the number of its picture may be longer, and further from it. */
const [NUMBERED_CHARS, NUMBERED_GAP] = [400, 48];
const NUMERALS = "[\\d０-９〇一二三四五六七八九十百]+";
const NUMBERED = new RegExp(`^\\s*[（(【]?\\s*(?:(?:圖|图|照片|相片)\\s*${NUMERALS}(?:[-–.．]${NUMERALS})*|fig(?:ure|\\.)?\\s*\\d+(?:[-–.]\\d+)*)\\s*[、，:：.．｜|）)】\\s]`, "i");
/** Whether a text begins with the number of a picture and a sign after it, as 圖九、, which one that only speaks of it does not. */
export const isNumberedCaption = (text: string): boolean => NUMBERED.test(text);
/** Of two pictures a caption is as near to, it belongs to the one above. */
const BESIDE = 5;

/** Whether a frame has words, and no more than a caption does. */
export const isShort = ({ paragraphs }: { paragraphs: StoryPara[] }): boolean => {
  const { length } = paragraphs.map(textOf).join("").trim();
  return length > 0 && length <= CAPTION_CHARS;
};

/** A picture as on the page where its caption is, when it goes on to another page and has none on its own. */
export function byCaption(graphic: Graphic, layout: Layout, framesOn: (page: number) => { box: Box; paragraphs: StoryPara[] }[]): Graphic {
  const own = [graphic.page, ...graphic.pages.filter((on) => on !== graphic.page)].map((page) => ({ ...graphic, page, box: boxOn(layout, graphic, page) }));
  return own.find(({ page, box }) => captionOf(box, framesOn(page))) ?? graphic;
}

/** The words in a frame of their own that stand by a picture. With `isFar`, those that begin with the number of a picture, further from it. */
export function captionOf<T extends { box: Box; paragraphs: StoryPara[] }>(picture: Box, frames: T[], isFar = false): T | null {
  let best: { frame: T; gap: number } | null = null;
  for (const frame of frames) {
    const text = frame.paragraphs.map(textOf).join("").trim();
    const isOne = isFar ? isNumberedCaption(text) && text.length <= NUMBERED_CHARS : isShort(frame);
    const gap = isOne ? gapUnder(picture, frame.box, isFar) : null;
    if (gap !== null && (!best || gap < best.gap)) best = { frame, gap };
  }
  return best?.frame ?? null;
}

/** How far under or beside a picture a caption is, null where it is too far from it to be its own. */
export function gapUnder(picture: Box, box: Box, isFar = false): number | null {
  const across = Math.min(picture.x1, box.x1) - Math.max(picture.x0, box.x0);
  const down = Math.min(picture.y1, box.y1) - Math.max(picture.y0, box.y0);
  const isBelow = across > 0.5 * Math.min(box.x1 - box.x0, picture.x1 - picture.x0) && box.y0 >= picture.y0 + (picture.y1 - picture.y0) / 2;
  const isBeside = down > 0.5 * Math.min(box.y1 - box.y0, picture.y1 - picture.y0);
  const gap = isBelow ? Math.max(0, -down) : Math.max(0, -across) + BESIDE;
  return (isBelow || isBeside) && gap <= (isFar ? NUMBERED_GAP : CAPTION_GAP) ? gap : null;
}

/** Pictures no further apart than this, in points, are set as one, which a caption under one of them is of. */
export const ADJOINING = 12;
/** The sides of two pictures that are set as a pair differ by no more than this share of them. */
const PAIRED = 0.2;

const isNear = (a: number, b: number, whole = Math.max(a, b)): boolean => Math.abs(a - b) <= PAIRED * whole;

/** Whether two pictures are about as large. */
export function areAlike(one: Box, other: Box): boolean {
  return isNear(one.x1 - one.x0, other.x1 - other.x0) && isNear(one.y1 - one.y0, other.y1 - other.y0);
}

/** Whether two pictures are a pair: as large, and right beside or under each other. */
export function arePaired(one: Box, other: Box): boolean {
  const [width, height] = [Math.max(one.x1 - one.x0, other.x1 - other.x0), Math.max(one.y1 - one.y0, other.y1 - other.y0)];
  const isAcross = isNear(one.x0, other.x0, width) && isNear(one.x1, other.x1, width);
  const isDown = isNear(one.y0, other.y0, height) && isNear(one.y1, other.y1, height);
  return isAcross !== isDown && areAlike(one, other) && gapOf(one, other) <= ADJOINING;
}

/** A caption that names several pictures from one side to the other. */
const ALONG = /([左右])\s*[至到往]\s*([左右])/;

/** Which way a caption goes through the pictures it names, null when it does not say. */
export function wayOf(caption: string): "right" | "left" | null {
  const [, from, to] = ALONG.exec(caption) ?? [];
  return !from || from === to ? null : from === "左" ? "right" : "left";
}

/** What a caption says that is of several pictures. */
const OF_SEVERAL = [
  // 上｜, 上為 and 上方 begin what is said of one, where 牆上是 and 江面上方 are but words.
  /(?:^|[\s\p{P}\p{S}])[上下左右中前後后]{1,2}[頁页]?\s*[｜|︱:：]/u,
  /(?:^|[\s\p{P}\p{S}])[上下左右]\s*(?:[為为是]|[邊边方面])/u,
  /(?:^|[\s\p{P}\p{S}]|[由從从自])[左右上下]起/u,
  /[上下左右]{1,2}[圖图]|[兩两二三四五六七八九十幾几各][張张幅]|[（(]\s*[上下左右中]{1,2}\s*[）)]|\b(?:top|bottom|upper|lower|left|right|above|below)\b/i,
  // 圖 3 及 4, while 圖 3-1 is the first of the third chapter.
  /[圖图]\s*[\d一二三四五六七八九十]+(?:[.-]\d+)?\s*(?:[、,，至\-–—~～及和與与]\s*[圖图]\s*[\d一二三四五六七八九十]|[、,，至~～及和與与]\s*(?:\d{1,2}(?![\d年月日])|[一二三四五六七八九十]+(?!\p{Script=Han})))/u,
];

/** Whether a caption tells which of several pictures it speaks of. */
export const saysSeveral = (caption: string): boolean => wayOf(caption) !== null || OF_SEVERAL.some((one) => one.test(caption.trim()));

/** What stands before the words of a caption: which picture it means, or its number. */
const LEAD = /^(?:[上下左右前後后][圖图頁页]?\s*[｜|:：]|[圖图]\s*[\d.\-－]+)\s*/;
/** A caption that names two things and no more is at most this long, and one phrase. */
const NAMES_MAX = 30;
/** Words that have one of the letters for “and” in them. */
const NO_AND = /和[平諧谐解尚服約约好風风合記记]|[共溫温飽饱總总柔緩缓調调議议講讲仁永太]和|埃及|[普涉提波觸触]及|及[時时格第]|[參参給给贈赠授]與|[參参给赠授]与|[與与][會会眾众]/g;
/**
 * Whether a caption is one short phrase that names two things, which may be a picture each.
 * It goes by one book of those looked at. A longer one, or one that names them by 、 or by above and below, is not found, and a name with 和 in it that `NO_AND` lacks is taken for two.
 */
export function namesTwo(caption: string): boolean {
  const said = caption.trim().replace(LEAD, "").replace(/[。．.]$/, "").replace(NO_AND, (word) => "口".repeat(word.length));
  return said.length <= NAMES_MAX && !/[，,。；;！!？?：:]/.test(said) && /\S{2}[及與和与]\S{2}/.test(said);
}

const WHY: Record<Reason, string> = {
  "not-in-pdf": "PDF 沒有這一頁",
  spread: "跨頁圖，未能拼合",
  "full-page": "整頁圖",
  "text-over": "圖上有文字",
  composite: "幾幅圖重疊",
  decoration: "多頁重複的圖案",
  tiny: "細小圖案",
};

/** What was not cut out, for someone to look at on its page; a model may still be asked about some of it if `isAskable`. */
export function skippedItems(skipped: SkippedPicture[], isAskable: boolean): ReportItem[] {
  if (!skipped.length) return [];
  const pages = pagesOf(skipped.flatMap(({ number, others = [] }) => (number === null ? others : [number, ...others])));
  return [{
    level: "yellow",
    code: "pictures-skipped",
    message: `有 ${skipped.length} 個圖片物件沒有放入 EPUB，請按頁碼核對；${isAskable ? "可返回「確認章名」一步按「讓 AI 判斷」補回，或自行補圖" : "如需要，請自行補圖"}`,
    detail: skipped.map(({ reason, page, number, others = [], file }) => `${number === null ? `INDD 第 ${page} 頁` : `PDF 第 ${[number, ...others].sort((a, b) => a - b).join("、")} 頁`}：${WHY[reason]}${file ? `（${file}）` : ""}`).join("\n"),
    pages,
  }];
}
