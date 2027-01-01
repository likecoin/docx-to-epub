import type { PdfSource, Raster } from "../tables/pdf.js";
import type { BookMeta, ImageProcessor, ImageRef, ReportItem } from "../types.js";
import { cropped, inkOf, isRunningLine, pictureFile, pieceCutter, picturesOn, scaled, squaresOf, withoutText } from "./capture.js";
import { drawnOpener } from "./drawn-titles.js";
import { acrossFold } from "./folds.js";
import { isNumber } from "./headings.js";
import { around, clipped, grown, holds, onTrimmed, overlap, shifted } from "./layout.js";
import { append, pagesOf } from "./lists.js";
import { originsOf, type Origin } from "./origins.js";
import { tintOf } from "./page-grounds.js";
import type { Plate } from "./plates.js";
import { letterBox, lettersOf, ownersOf, reachIn, repeatedWords, type PrintedPage } from "./print.js";
import type { BookPara, IdmlBook } from "./read.js";
import { remembered } from "./remember.js";
import { notesOf, textOf } from "./stories.js";
import { mainTitle } from "./title-page.js";
import { folioOf, type Box } from "./types.js";

/** A page designed as a whole around its title, which goes into the book as a picture of it. */
export interface Opener {
  image: ImageRef;
  /** The page of its title in the InDesign file, counted from 0, and the other of a spread that is one with it. */
  pages: number[];
  /** The page of the PDF, counted from 1, and what of it the picture shows. */
  number: number;
  box: Box;
  /** The paragraphs that are its title, which stay in the book unseen. */
  titles: number[];
  /** The other paragraphs drawn in it, which leave the running text for it. */
  words: number[];
  /** Whether it is all its page of the PDF has, which may have two. */
  isAlone: boolean;
}

export interface Openers {
  openers: Opener[];
  report: ReportItem[];
}

/** Beside its title, a page has a line or two at most, as an epigraph is. */
const OTHER_LETTERS = 80;
const OTHER_SENTENCES = 2;
/** Outside its pattern it may have more, where others of its level are as they should be. */
const APART_LETTERS = 200;
const APART_LEAST = 3;
/** Those of one level are all kept as they are designed where so many of them can be, and none of them else. */
const MOST = 0.8;
/** Pixels to the point are enough to tell what is on a page. */
const SCALE = 1;
/** No channel of paper is under this, be it cream or a faint grey. */
const PAPER = 232;
/** Of the letters of a title, this share on a colour tells that it stands on a ground. */
const ON_GROUND = 0.6;
/** The page is looked at in squares this wide, in points, and an illustration takes this share of them, which lines and small signs do not. */
const SQUARE = 8;
const DRAWN = 0.04;
/** A phone is about this wide, in the points of its screen, where a title of fewer cannot be read. */
const PHONE = 360;
const LEGIBLE = 10;
/** The paper left around what is on a white page, in points. */
const MARGIN = 6;
/** Images that take so much of a page are what its title stands on. */
const PICTURED = 0.5;
/** The space left around a pattern cut out of its page, in points. */
const EDGED = 2;
/** What comes this near to every edge takes the whole page, in points. */
const BLEEDS = 4;
/** Such a page is cut this much within its trim, where a crop mark or the end of its ground may show. */
export const CUT = 1.5;
/** What is cut out of a page whole, from its own top left. */
export const insideTrim = ({ width, height }: { width: number; height: number }): Box => grown({ x0: 0, y0: 0, x1: width, y1: height }, -CUT);

/** The paragraphs with words on a page. */
export const wordsOn = (paragraphs: BookPara[], page: number): number[] => paragraphs.flatMap((para, index) => (para.page === page && !para.isPicture && textOf(para).trim() ? [index] : []));
/** So far within the edge of a page, in pixels, its ground is told, which is of one colour when nearly all of it differs no more than this. */
const EDGE = 4;
const ALIKE = 12;
const ONE_GROUND = 0.9;
/** On a faint tint, what differs from it by more than this is drawn, be it white. */
const FAINT = 6;
/** So few letters may be set each at its own height. */
const SCATTERED = 8;
/** Letters this near, in points, are printed one over the other. */
const SAME_PLACE = 2;
/** Print differs from its page without text by this much where a letter is. */
const SEEN = 40;

type Doubt = "long" | "unfound" | "small" | "levels" | "odd" | "text" | "set";
const DOUBT: Record<Doubt, string> = {
  long: "圖上的引言較長",
  unfound: "未能在印刷頁確認標題的位置",
  small: "縮至手機闊度後，標題太小",
  levels: "同一頁有不同級別的標題",
  odd: "同級的其他章首頁多數不能保留整頁設計",
  text: "未能分開頁上的文字和圖",
  set: "標題旁邊有每頁相同的大字，沒有放入",
};

/** Where the letters of a page are that has a few words and no more. */
interface Sparse {
  /** Those of each paragraph, none for one not found there. */
  spots: Map<number, number[]>;
  /** Those of the folio and the running head. */
  heads: number[];
  /** Those of the files placed on it. */
  loose: number[];
}

/** A page with a title and next to nothing else. */
interface Bare extends Sparse {
  page: number;
  titles: number[];
  words: number[];
  /** Whether it has more beside its title than an epigraph. */
  isLong: boolean;
}

/** A line that parts the running head and the folio from a page runs along this much of it, this near to its edge. */
const [RUNS, NEAR_EDGE] = [0.6, 0.15];
/** What is drawn may reach past such a line by this much, in points. */
const PAST = 3;

/** About as large as the letters of a running head are, and how far apart two of a line may be, in points, as a dash or a space is between some. */
const [HEAD_SIZE, HEAD_GAP] = [12, 36];
/** The running head and the folio of a page as the boxes of their lines, each of which may run down the page or across it, with the room that print may set them off by. */
function linesOfHeads({ x, y }: PrintedPage, heads: number[], isVertical: boolean): Box[] {
  const lines: number[][] = [];
  for (const i of heads) {
    const last = lines.at(-1)?.at(-1);
    const [across, down] = last === undefined ? [Infinity, Infinity] : [Math.abs(x[i]! - x[last]!), Math.abs(y[i]! - y[last]!)];
    if (Math.min(across, down) <= HEAD_SIZE / 2 && Math.max(across, down) <= HEAD_GAP) lines.at(-1)!.push(i);
    else lines.push([i]);
  }
  return lines.map((line) => grown(boxesAt({ x, y }, line, HEAD_SIZE, isVertical).reduce(around), 2));
}

/** Where the running head and the folio of a page are, from the top left of the PDF's page, which a picture of the page goes without. */
export function headMarks(book: IdmlBook, page: number, ownedOn: ReturnType<typeof ownedIn>): Box[] {
  const at = page + book.match.offset;
  const printed = book.print[at]!;
  const heads = [...originsOf(book, at, ownedOn(at))].flatMap(([i, origin]) => (origin === "head" ? [i] : [])).sort((a, b) => a - b);
  return linesOfHeads(printed, heads, book.isVertical).map((mark) => shifted(mark, printed.left, printed.top));
}

/** Whether a line goes up the page, and where it is across it, or else down it. */
function wayOf({ x0, y0, x1, y1 }: Box): { isUp: boolean; at: number } {
  const isUp = y1 - y0 > x1 - x0;
  return { isUp, at: (isUp ? x0 + x1 : y0 + y1) / 2 };
}

/** The lines that part the running head and the folio of a page from it, which many pages have, from the top left of its trim. */
function edgeLines({ running }: IdmlBook, printed: PrintedPage, trim: Box, rules: number[][]): Box[] {
  const [across, down] = [trim.x1 - trim.x0, trim.y1 - trim.y0];
  const all = rules.map((rule) => onTrimmed(rule, printed));
  const long = all.filter((one, i) => {
    const { isUp, at } = wayOf(one);
    const [length, high, most] = isUp ? [one.y1 - one.y0, down, across] : [one.x1 - one.x0, across, down];
    return isRunningLine(running, rules[i]!) && length >= RUNS * high && Math.min(at, most - at) <= NEAR_EDGE * most;
  });
  // A picture over it may have it drawn in pieces.
  return all.filter((one) => long.includes(one) || (Math.min(one.x1 - one.x0, one.y1 - one.y0) <= 1 && long.some((line) => wayOf(line).isUp === wayOf(one).isUp && Math.abs(wayOf(line).at - wayOf(one).at) <= 1)));
}

/** Whether a line from the top of a page to its foot, or across it, has a place on its outer side, by so much. */
function isPast(line: Box, page: Box, { x, y }: { x: number; y: number }, by = 0): boolean {
  const { isUp, at } = wayOf(line);
  const [all, own] = isUp ? [page.x1, x] : [page.y1, y];
  return at < all / 2 ? own < at - by : own > at + by;
}

/** What of a page is within those lines, but for one with something of its own past it. */
function withinLines(page: Box, lines: Box[], hasOwnPast: (line: Box) => boolean): Box {
  return lines.reduce((within, line) => {
    if (hasOwnPast(line)) return within;
    const { isUp, at } = wayOf(line);
    const isBefore = at < (isUp ? page.x1 : page.y1) / 2;
    const side = isUp ? (isBefore ? { x0: at + CUT } : { x1: at - CUT }) : isBefore ? { y0: at + CUT } : { y1: at - CUT };
    return clipped(within, { ...page, ...side });
  }, page);
}

/** What such a page looks like in print. */
interface Look {
  /** Whether its title stands on a ground, or beside an illustration. */
  isDesign: boolean;
  box: Box;
  /** What is drawn there, for a page that is not one picture to its edges. */
  ink?: Box;
  /** Whether it is a panel on its page, and not all of that. */
  isPanel?: true;
  /** The pages of the InDesign file it takes. */
  pages: number[];
  /** The folio, the running head and the lines that part them from the page, which are of the book. */
  marks: Box[];
  isAlone: boolean;
  doubt: Doubt | null;
}

const isDark = ({ data }: Raster, i: number): boolean => Math.min(data[i]!, data[i + 1]!, data[i + 2]!) < PAPER;

/** The page a title is on. One too short to be looked for is taken to be on that of the text after it, but may have a page before for itself. */
function pageOfTitle({ paragraphs, print, match }: IdmlBook, index: number): number {
  const { page, place, inlines } = paragraphs[index]!;
  const own = lettersOf(textOf({ inlines }));
  if (place || !own) return page;
  const from = index ? paragraphs[index - 1]!.page + 1 : 0;
  const alone = Array.from({ length: Math.max(0, page - from) }, (_, i) => from + i).filter((at) => {
    const letters = print[at + match.offset]?.letters;
    return letters && letters.replaceAll(own, "") === "";
  });
  return alone.length === 1 ? alone[0]! : page;
}

/** The pages that have a title and at most a line or two with it, none of which goes on over the page. */
function barePages(book: IdmlBook, levels: number[], bookTitle: string): Bare[] {
  const { paragraphs, print, match } = book;
  const title = lettersOf(bookTitle);
  const ownedOn = ownedIn(book);
  const on = new Map<number, number[]>();
  paragraphs.forEach((para, index) => {
    if (!para.isPicture && textOf(para).trim()) append(on, levels[index]! > 0 ? pageOfTitle(book, index) : para.page, index);
  });
  return [...on].flatMap(([page, all]): Bare[] => {
    const titles = all.filter((index) => levels[index]! > 0);
    const words = all.filter((index) => levels[index] === 0);
    const at = page + match.offset;
    if (!titles.length || !print[at] || lettersOf(titles.map((index) => textOf(paragraphs[index]!)).join("")) === title) return [];
    const other = words.map((index) => textOf(paragraphs[index]!)).join("\n");
    const { length } = lettersOf(other);
    if (length > APART_LETTERS) return [];
    const isLong = length > OTHER_LETTERS || (other.match(/[。！？!?]+/g)?.length ?? 0) > OTHER_SENTENCES;
    const sparse = sparseOn(book, at, all, ownedOn);
    return sparse ? [{ page, titles, words, isLong, ...sparse }] : [];
  });
}

/** Which letters of a page are of which paragraphs, looked for through the book once and only when asked. */
export function ownedIn({ paragraphs, print }: IdmlBook): (at: number) => ReadonlyMap<number, number> | undefined {
  let owners: ReturnType<typeof ownersOf> | undefined;
  return (at) => (owners ??= ownersOf(paragraphs, print)).get(at);
}

/** Where the letters of a page are if it has no running text beside its paragraphs, and none of these is to stay text or goes on over the page. */
export function sparseOn(book: IdmlBook, at: number, all: number[], ownedOn: ReturnType<typeof ownedIn>, isTitlePage = false): Sparse | null {
  const { paragraphs, contents } = book;
  if (all.some((index) => contents.has(index) || paragraphs[index]!.table !== null || (paragraphs[index]!.isCaption && !isTitlePage) || notesOf(paragraphs[index]!).length)) return null;
  const owned = ownedOn(at);
  const spots = spotsOn(book, at, all, owned);
  if (all.some((index) => paragraphs[index]!.place && spots.get(index)!.length !== lettersOf(textOf(paragraphs[index]!)).length)) return null;
  const known = new Set([...spots.values()].flat());
  const rest = [...originsOf(book, at, owned)].filter(([i]) => !known.has(i));
  // Text that began on an earlier page may end on this one.
  if (rest.some(([, origin]) => origin === "text")) return null;
  const of = (...origins: Origin[]): number[] => rest.flatMap(([i, own]) => (origins.includes(own) ? [i] : [])).sort((a, b) => a - b);
  return { spots, heads: of("head"), loose: of("file", "again") };
}

interface Spot { x: number; y: number }
const isSamePlace = (one: Spot, other: Spot): boolean => Math.abs(one.x - other.x) <= SAME_PLACE && Math.abs(one.y - other.y) <= SAME_PLACE;

/** Where the letters of paragraphs are on a page. One too short to be looked for through the book is found among the letters no other has, where they say it in one place, which print may do twice over. */
function spotsOn({ paragraphs, print, layout, match }: IdmlBook, at: number, all: number[], owned: ReadonlyMap<number, number> | undefined): Map<number, number[]> {
  const { letters, x, y } = print[at]!;
  const page = layout.pages[at - match.offset];
  const folio = page ? lettersOf(folioOf(page)) : "";
  const run = (from: number, length: number): number[] => Array.from({ length }, (_, i) => from + i);
  return new Map(all.map((index) => {
    const para = paragraphs[index]!;
    if (para.place) return [index, para.place.page === at ? run(para.place.at, reachIn(print, para.place, para)) : []];
    const own = lettersOf(textOf(para));
    const placesOf = (said: string): number[] => (said ? run(0, letters.length).filter((from) => letters.startsWith(said, from) && run(from, said.length).every((i) => !owned?.has(i))) : []);
    const isOneOf = (all: number[]): boolean => all.every((from) => isSamePlace({ x: x[from]!, y: y[from]! }, { x: x[all[0]!]!, y: y[all[0]!]! }));
    // The 2 of a page numbered 32 is not that of its chapter.
    const inFolio = new Set(folio.length > own.length ? placesOf(folio).flatMap((from) => run(from, folio.length)) : []);
    const everywhere = placesOf(own);
    const outside = everywhere.filter((from) => !inFolio.has(from));
    const found = outside.length ? outside : everywhere;
    const isOnePlace = isOneOf(found);
    // Print may have the parts of a title in another order, as its number after its name.
    const parts = found.length ? [] : textOf(para).split(/\s+/).map(lettersOf).filter(Boolean).map((part) => ({ part, places: placesOf(part) }));
    if (parts.length > 1 && parts.every(({ part, places }) => part.length > 1 && places.length > 0 && isOneOf(places))) return [index, parts.flatMap(({ part, places }) => places.flatMap((from) => run(from, part.length))).sort((a, b) => a - b)];
    // Letters set up and down about a line may come in any order, where each is on the page but once.
    const apart = found.length || own.length < 2 || own.length > SCATTERED ? [] : [...own].map((letter) => run(0, letters.length).filter((i) => letters[i] === letter && !owned?.has(i)));
    if (apart.length && apart.every((spots) => spots.length === 1)) return [index, apart.flat()];
    return [index, isOnePlace ? found.flatMap((from) => run(from, own.length)) : []];
  }));
}

/** The boxes of letters on a page, from its top left. */
export function boxesAt({ x, y }: Pick<PrintedPage, "x" | "y">, spots: number[], em: number, isVertical: boolean): Box[] {
  const spread = (all: number[]): number => Math.max(...spots.map((i) => all[i]!)) - Math.min(...spots.map((i) => all[i]!));
  // A title may run down the page of a book that runs across.
  const runsDown = spots.length > 1 ? spread(y) > spread(x) : isVertical;
  return spots.map((i) => letterBox(x[i]!, y[i]!, em, runsDown));
}

/** Whether two pages side by side are on one ground, not paper, which shows along the tops and the feet of both whatever stands on it. */
function isOneGround(page: Raster, ...halves: Box[]): boolean {
  const spots = halves.flatMap(({ x0, y0, x1, y1 }) => [Math.round(y0) + EDGE, Math.round(y1) - EDGE].flatMap((y) => Array.from({ length: Math.floor(x1 - x0) - 2 * EDGE }, (_, i) => (y * page.width + Math.round(x0) + EDGE + i) * 4)));
  const first = spots[0]!;
  return spots.filter((i) => isDark(page, i) && [0, 1, 2].every((c) => Math.abs(page.data[i + c]! - page.data[first + c]!) <= ALIKE)).length >= ONE_GROUND * spots.length;
}

/** A page in so many squares across and down is of one ground, paper or not, where none is this far from the first: the grain of a texture evens out, and a drawing does not. */
const EVEN = { across: 24, down: 34, far: 12 };
/** Grain is all over the page, so that no square has less than this share of the most in any, and hardly a pixel of it is as far off as a stroke. A thin drawing is in some squares alone. */
const GRAIN = { least: 1 / 6, stroke: 48, strokes: 0.0005 };
function isEven(page: Raster): boolean {
  const { across, down, far } = EVEN;
  const { data, width, height } = page;
  if (width < across || height < down) return false;
  const means = squaresOf(page, across, down);
  if (!means.every((value, i) => Math.abs(value - means[i % 3]!) <= far)) return false;
  const most = new Float64Array(across * down);
  let strokes = 0;
  // At its edges the facing page may show.
  for (let y = BLEEDS; y < height - BLEEDS; y += 1) for (let x = BLEEDS; x < width - BLEEDS; x += 1) {
    const i = (y * width + x) * 4;
    const off = Math.max(Math.abs(data[i]! - means[0]!), Math.abs(data[i + 1]! - means[1]!), Math.abs(data[i + 2]! - means[2]!));
    if (off > GRAIN.stroke) strokes += 1;
    const square = Math.floor((y * down) / height) * across + Math.floor((x * across) / width);
    if (off > most[square]!) most[square] = off;
  }
  const largest = Math.max(...most);
  return strokes <= GRAIN.strokes * width * height && (largest <= far || Math.min(...most) >= GRAIN.least * largest);
}

/** Letters that are to be seen on a page: those of a title, or of all it says. */
interface Said {
  size: number;
  /** Whether it is but the number of a chapter, which says little without its name. */
  isNumber: boolean;
  spots: number[];
  /** Whether it is known to be there as shapes. */
  isDrawn?: boolean;
}
const saidBy = ({ paragraphs }: IdmlBook, { spots }: Sparse, index: number): Said => ({ size: paragraphs[index]!.size ?? 10, isNumber: isNumber(textOf(paragraphs[index]!)), spots: spots.get(index)! });

/** Letters so many times as large as the text are set for show, as those of a running head are not. */
const SHOWN = 1.4;

/** What is printed large beside the title of a page of what the pages have in common, `repeated`, with where it is and begins. */
function shownOn({ print, match }: IdmlBook, { page, loose, heads }: Bare, repeated: string[]): (Spot & { said: string; own: number[] })[] {
  const { letters, x, y } = print[page + match.offset]!;
  // So large, it is no running head wherever it stands.
  const open = [...heads, ...loose].sort((a, b) => a - b);
  const all = open.map((i) => letters[i]!).join("");
  return repeated.flatMap((said) => {
    const from = said.length > 1 ? all.indexOf(said) : -1;
    if (from < 0) return [];
    const own = open.slice(from, from + said.length);
    return [{ said, own, x: x[own[0]!]!, y: y[own[0]!]! }];
  });
}

/** Whether nothing is drawn on a page but in some boxes, whatever the PDF tells of, as of a gradient it does not. */
async function seeIsAllOf(book: IdmlBook, pdf: PdfSource, page: number, boxes: Box[]): Promise<boolean> {
  const { number, left, top } = book.print[page + book.match.offset]!;
  const { width, height } = book.layout.pages[page]!;
  const bare = cropped(await withoutText(pdf, number, SCALE), scaled(shifted({ x0: 0, y0: 0, x1: width, y1: height }, left, top), SCALE));
  // At its edges a crop mark or the facing page may show.
  const inside = { x0: BLEEDS, y0: BLEEDS, x1: bare.width - BLEEDS, y1: bare.height - BLEEDS };
  return !inkOf(bare, inside, undefined, boxes.map((box) => scaled(grown(box, EDGED), SCALE)));
}

const alone = new WeakMap<IdmlBook, Map<string, Promise<boolean>>>();
const isAllOf = (book: IdmlBook, pdf: PdfSource, page: number, boxes: Box[]): Promise<boolean> => remembered(alone, book, JSON.stringify([page, boxes]), () => seeIsAllOf(book, pdf, page, boxes));

interface Looked {
  isKept?: boolean;
  /** What of the page is a design apart from its other words. */
  apart?: Box | null;
}

/** Looks at a page in print, without its text and, where that is a design or `isKept`, with it. */
async function lookAt(book: IdmlBook, pdf: PdfSource, page: number, said: Said[], heads: number[], { isKept, apart }: Looked): Promise<Look | null> {
  const { print, match, layout } = book;
  const printed = print[page + match.offset]!;
  const { number, left, top } = printed;
  const { width, height } = layout.pages[page]!;
  const trim = shifted({ x0: 0, y0: 0, x1: width, y1: height }, left, top);
  // Paper with nothing on it but text and lines is no design, and drawing it takes time. A plain ground is told of as a line is.
  const found = await picturesOn(book, pdf, number);
  const isLine = ([x0, y0, x1, y1]: number[]): boolean => Math.min(Math.abs(x1! - x0!), Math.abs(y1! - y0!)) < SQUARE;
  const isNone: Look = { isDesign: false, box: trim, pages: [page], marks: [], isAlone: false, doubt: null };
  if (!isKept && found && !found.images.length && !found.drawings.length && (found.rules ?? []).every(isLine) && !book.cleared.has(number)) return isNone;
  const hasName = said.some((one) => !one.isNumber);
  const own = said.map(({ size, spots, isDrawn, isNumber: isOne }) => ({ isDrawn, isFaint: isOne && hasName && spots.length > 0, letters: boxesAt(printed, spots, size, book.isVertical).map((box) => shifted(box, left, top)) }));
  const drawn = await withoutText(pdf, number, SCALE);
  const bare = cropped(drawn, scaled(trim, SCALE));
  if (!bare.data.length) return null;
  const inPage = (box: Box): Box => shifted(box, -trim.x0, -trim.y0);

  /** The share of a letter's box that passes a test, by pixels. */
  const shareOf = (box: Box, passes: (i: number) => boolean): number => {
    const { x0, y0, x1, y1 } = scaled(inPage(box), SCALE);
    let [count, some] = [0, 0];
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(bare.height, y1); y += 1) {
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(bare.width, x1); x += 1) {
        count += 1;
        if (passes((y * bare.width + x) * 4)) some += 1;
      }
    }
    return count ? some / count : 0;
  };
  const letters = own.flatMap((one) => one.letters);
  const isOnGround = letters.length > 0 && letters.filter((box) => shareOf(box, (i) => isDark(bare, i)) > 0.5).length >= ON_GROUND * letters.length;

  const [across, down] = [Math.ceil(bare.width / SQUARE), Math.ceil(bare.height / SQUARE)];
  const squares = new Set<number>();
  const tint = tintOf(bare, EDGE, PAPER);
  const isDrawnAt = (i: number): boolean => isDark(bare, i) || (tint !== null && tint.some((value, c) => Math.abs(bare.data[i + c]! - value) > FAINT));
  for (let y = 0; y < bare.height; y += 1) for (let x = 0; x < bare.width; x += 1) if (isDrawnAt((y * bare.width + x) * 4)) squares.add(Math.floor(y / SQUARE) * across + Math.floor(x / SQUARE));
  if (!isKept && !isOnGround && squares.size < DRAWN * across * down) return isNone;

  const all = await pdf.render(number, SCALE);
  const whole = cropped(all, scaled(trim, SCALE));
  if (bare.data.length !== whole.data.length) return null;
  // The folio and the running head are of the book, not of the page.
  const marks = heads.map((i) => scaled(letterBox(printed.x[i]!, printed.y[i]!, 12, book.isVertical), SCALE));
  const ink = inkOf(whole, { x0: 0, y0: 0, x1: whole.width, y1: whole.height }, undefined, marks);
  if (!ink) return null;
  const seen = scaled(ink, 1 / SCALE);
  const isFull = tint !== null || seen.x0 <= BLEEDS && seen.y0 <= BLEEDS && seen.x1 >= width - BLEEDS && seen.y1 >= height - BLEEDS;
  const shown = isFull ? trim : shifted({ x0: Math.max(0, seen.x0 - MARGIN), y0: Math.max(0, seen.y0 - MARGIN), x1: Math.min(width, seen.x1 + MARGIN), y1: Math.min(height, seen.y1 + MARGIN) }, trim.x0, trim.y0);

  // The number of a chapter may be as faint as a watermark beside its name.
  const isSeen = own.every(({ letters: all, isDrawn, isFaint }) => isDrawn || isFaint || all.length > 0 && all.every((letter) => shareOf(letter, (i) => [0, 1, 2].some((c) => Math.abs(whole.data[i + c]! - bare.data[i + c]!) > SEEN)) > 0));
  // The other page of a spread may have pictures of its own, or be one with this.
  const others = print.flatMap((one, at) => {
    if (one.number !== number || one === printed) return [];
    const { width: across, height: down } = layout.pages[at - match.offset] ?? layout.pages[page]!;
    const half = shifted({ x0: 0, y0: 0, x1: across, y1: down }, one.left, one.top);
    const [other, said] = [drawn, all].map((own) => cropped(own, scaled(half, SCALE))) as [Raster, Raster];
    return [{ page: at - match.offset, half, isBare: !other.data.some((value, i) => Math.abs(value - said.data[i]!) > SEEN), isBlank: !inkOf(other, { x0: 0, y0: 0, x1: other.width, y1: other.height }) || isEven(other) }];
  });
  const joined = isFull && !apart ? others.filter(({ half, isBare }) => isBare && isOneGround(drawn, scaled(trim, SCALE), scaled(half, SCALE))) : [];
  const { x0, y0, x1, y1 } = [shown, ...joined.map(({ half }) => half)].reduce(around);
  const lines = edgeLines(book, printed, trim, found?.rules ?? []);
  const paper = { x0: 0, y0: 0, x1: width, y1: height };
  const ofHeads = new Set(heads);
  /** The letters of what the book has on the page, as the name of a part over its line. */
  const words = lines.length ? [...(ownedIn(book)(page + match.offset)?.keys() ?? [])].filter((i) => !ofHeads.has(i)) : [];
  /** Whether a title, or anything drawn that is not one even ground, is past a line. */
  const hasOwnPast = (line: Box): boolean => {
    if (words.some((i) => isPast(line, paper, { x: printed.x[i]!, y: printed.y[i]! }))) return true;
    if (letters.map(inPage).some((one) => isPast(line, paper, { x: (one.x0 + one.x1) / 2, y: (one.y0 + one.y1) / 2 }))) return true;
    let first = -1;
    for (let y = EDGE; y < height - EDGE; y += 1) for (let x = EDGE; x < width - EDGE; x += 1) {
      if (!isPast(line, paper, { x, y }, PAST) || lines.some((other) => holds(other, x, y, PAST))) continue;
      const i = (Math.floor(y * SCALE) * bare.width + Math.floor(x * SCALE)) * 4;
      if (first < 0) first = i;
      // A ground that goes on to the edge is of the page.
      if (isFull && [0, 1, 2].some((c) => bare.data[i + c]! < 255 - SEEN)) return true;
      if ([0, 1, 2].some((c) => Math.abs(bare.data[i + c]! - bare.data[first + c]!) > FAINT)) return true;
    }
    return false;
  };
  // A pattern may go on to the edge of the page, where the next one or a crop mark begins.
  const edge = isFull ? grown({ x0, y0, x1, y1 }, -CUT) : { x0, y0, x1, y1 };
  const box = apart ? clipped(shifted(grown(apart, EDGED), left, top), grown(trim, -CUT)) : joined.length ? edge : clipped(edge, shifted(withinLines(paper, lines, hasOwnPast), left, top));
  const names = said.filter((one) => !one.isNumber);
  const isLegible = Math.max(...(names.length ? names : said).map(({ size }) => size)) * PHONE >= LEGIBLE * (box.x1 - box.x0);
  const isAlone = others.every((one) => joined.includes(one) || (one.isBare && one.isBlank));
  // Without the lines, a number in the margin may be of anything. Past them a head may say the title of the chapter again.
  const ofTitles = new Set([...words, ...said.flatMap(({ spots }) => spots)]);
  const outer = [...printed.x.keys()].filter((i) => ofHeads.has(i) || (!ofTitles.has(i) && lines.some((line) => isPast(line, paper, { x: printed.x[i]!, y: printed.y[i]! }))));
  const ofBook = [...linesOfHeads(printed, lines.length ? outer : heads, book.isVertical), ...lines.map((line) => grown(line, 1))].map((mark) => shifted(mark, left, top));
  return { isDesign: true, marks: ofBook, box, ...(!isFull && !apart && { ink: shifted(seen, left, top) }), ...(apart && { isPanel: true as const }), pages: [page, ...joined.flatMap((one) => (layout.pages[one.page] ? [one.page] : []))], isAlone, doubt: !isSeen ? "unfound" : !isLegible ? "small" : null };
}

/** What pages were found to look like, as drawing one takes long and no choice changes it but what is its title. */
const looks = new WeakMap<IdmlBook, Map<string, Promise<Look | null>>>();
const look = (book: IdmlBook, pdf: PdfSource, page: number, said: Said[], heads: number[], how: Looked = {}): Promise<Look | null> => remembered(looks, book, JSON.stringify([page, said, how]), () => lookAt(book, pdf, page, said, heads, how));

/** Cuts out the pages that are designed as a whole around their titles, numbered on from `count`. */
export async function cutOpeners(book: IdmlBook, pdf: PdfSource, processor: ImageProcessor, levels: number[], bookTitle: string, count: number): Promise<Openers> {
  if (!pdf.renderWithout) return { openers: [], report: [] };
  const { print, match, layout, paragraphs } = book;
  // A sign alone has no letters.
  const hasLetters = (index: number): boolean => lettersOf(textOf(paragraphs[index]!)) !== "";
  // What is in one story with its title is the text it stands over, not an epigraph.
  const isOverText = ({ titles, words }: Bare): boolean => words.some((word) => titles.some((title) => paragraphs[word]!.story === paragraphs[title]!.story));
  /** The title of the book and what is under it, as every page between the parts has them. */
  const titled = new Map<number, Set<number>>();
  /** Pages of a title over a picture with too much said there to be kept as one, told of with those like them. */
  const long: { number: number; level: number }[] = [];
  const tellLong = async (number: number, level: number): Promise<void> => {
    if (await isPictured(number)) long.push({ number, level });
  };
  const isPictured = async (number: number): Promise<boolean> => {
    const size = layout.pages[0]!;
    return ((await picturesOn(book, pdf, number))?.images ?? []).reduce((sum, [x0, y0, x1, y1]) => sum + Math.abs((x1! - x0!) * (y1! - y0!)), 0) >= PICTURED * size.width * size.height;
  };
  const found: { bare: Bare; level: number; look: Look; isDrawn: boolean; isOverText: boolean }[] = [];
  const repeated = [...repeatedWords(book.leftOut.filter(({ size = 0 }) => size >= SHOWN * book.usual.size))];
  const bares = barePages(book, levels, bookTitle).map((bare) => ({ ...bare, level: Math.min(...bare.titles.map((index) => levels[index]!)), shown: shownOn(book, bare, repeated) }));
  const [title, name] = [bookTitle, mainTitle(bookTitle)].map(lettersOf) as [string, string];
  for (const { level, shown, ...bare } of bares) {
    // The title of the book over that of a part is one design with it, though all of it is text on white paper.
    const elsewhere = bares.filter((other) => other.page !== bare.page && other.level === level).flatMap((other) => other.shown);
    const again = shown.filter((one) => elsewhere.some((other) => other.said === one.said && isSamePlace(one, other)));
    const isTitled = again.some(({ said }) => title.includes(said) || (name.length > 1 && said.includes(name)));
    if (isTitled) {
      const own = new Set(again.flatMap((one) => one.own));
      titled.set(bare.page, own);
      bare.heads = bare.heads.filter((i) => !own.has(i));
      bare.loose = [...new Set([...bare.loose, ...own])].sort((a, b) => a - b);
    }
    const { page, spots, titles, words, loose, heads, isLong } = bare;
    const printed = print[page + match.offset]!;
    const boxOf = (own: number[], size: number): Box[] => (own.length ? [boxesAt(printed, own, size, book.isVertical).reduce(around)] : []);
    const at = new Map([...titles, ...words].flatMap((index) => boxOf(spots.get(index)!, paragraphs[index]!.size ?? 10).map((box) => [index, box] as const)));
    const named = titles.filter(hasLetters);
    const { drawn, apart, others } = drawnOpener(book, page, named, words, at, loose.flatMap((i) => boxOf([i], 10)), await picturesOn(book, pdf, printed.number));
    const own = apart && (await isAllOf(book, pdf, page, [apart, ...others])) ? apart : null;
    // With a longer epigraph it is kept only as the others of its level are.
    const isPlaced = new Set(titles.map((index) => levels[index])).size === 1 && words.every((index) => at.has(index) || !hasLetters(index));
    const isHard = isLong && !own;
    const seen = isHard && !isPlaced ? null : await look(book, pdf, page, named.map((index) => ({ ...saidBy(book, bare, index), isDrawn: drawn.has(index) })), heads, { apart: own, isKept: isTitled });
    if (isHard && !(seen?.isDesign && !seen.doubt)) {
      await tellLong(printed.number, level);
      continue;
    }
    if (!seen) continue;
    const isLost = !own && words.some((index) => hasLetters(index) && !at.has(index));
    const isMixed = new Set(titles.map((index) => levels[index])).size > 1;
    found.push({
      bare: own ? { ...bare, words: [] } : bare, level, isDrawn: drawn.size > 0, isOverText: isOverText(bare),
      look: { ...seen, doubt: !seen.isDesign ? (again.length ? "set" : null) : isLost ? "unfound" : seen.doubt ?? (isMixed ? "levels" : null) },
    });
  }
  /** How many pages of a level can be kept, and whether they are most of it, by those with no more than an epigraph. */
  const kept = new Map([...new Set(found.map(({ level }) => level))].map((level) => {
    const all = found.filter((one) => one.level === level && !one.bare.isLong && (one.look.isDesign || !one.isOverText));
    const { length } = all.filter(({ look: { isDesign, doubt } }) => isDesign && !doubt);
    return [level, { length, isMost: length >= MOST * all.length }];
  }));
  const doubts: { number: number; why: Doubt }[] = [];
  const openers: Opener[] = [];
  /** The levels of those in doubt. */
  const unsure = new Set<number>();
  const told: number[] = [];
  const cutPieces = pieceCutter(book, pdf, processor);
  for (const { bare, level, isDrawn, look: { isDesign, box, pages, marks, isAlone, doubt, ink, isPanel } } of found) {
    const isFull = !ink && !isPanel;
    const { number } = print[bare.page + match.offset]!;
    if (!isDesign) {
      if (!doubt) continue;
      doubts.push({ number, why: doubt });
      unsure.add(level);
      continue;
    }
    const { length, isMost } = kept.get(level)!;
    if (bare.isLong && (length < APART_LEAST || !isMost)) {
      if (bare.words.length) await tellLong(number, level);
      continue;
    }
    const why = doubt ?? (isMost ? null : "odd");
    const fold = why || pages.length > 1 || !isFull ? null : await acrossFold(book, pdf, bare.page);
    const { data } = why ? { data: null } : await cutPieces(fold?.pieces ?? [{ number, box, marks }], undefined, "page");
    if (!data) {
      doubts.push({ number, why: why ?? "text" });
      unsure.add(level);
      continue;
    }
    if (isDrawn) told.push(number);
    openers.push({ image: pictureFile(count + openers.length + 1, data), pages: fold ? [...pages, fold.page] : pages, number, box, titles: bare.titles, words: bare.words, isAlone });
  }
  for (const { number, level } of long) if (unsure.has(level)) doubts.push({ number, why: "long" });
  doubts.sort((a, b) => a.number - b.number);
  const report: ReportItem[] = [];
  if (openers.length) {
    const pages = pagesOf(openers.map(({ number }) => number));
    report.push({ level: "green", code: "opener-pages", message: `有 ${openers.length} 頁章首頁的標題和圖是一個整體，已保留整頁設計，標題仍在目錄；如要改用文字標題，請到上方「排版選項」選擇`, detail: `PDF 第 ${pages.join("、")} 頁`, pages });
  }
  if (told.length) report.push({ level: "yellow", code: "opener-drawn", message: `有 ${told.length} 頁章首頁的標題在 PDF 是圖形字，已按位置和字數跟 INDD 的標題核對，並保留整頁設計；請看一看圖內的標題和目錄是否相同`, detail: `PDF 第 ${pagesOf(told).join("、")} 頁`, pages: pagesOf(told) });
  if (doubts.length) {
    report.push({ level: "yellow", code: "opener-unsure", message: `有 ${doubts.length} 頁章首頁可能是整頁設計，未能確定，已用文字標題，請核對`, detail: doubts.map(({ number, why }) => `PDF 第 ${number} 頁：${DOUBT[why]}`).join("\n"), pages: pagesOf(doubts.map(({ number }) => number)) });
  }
  return { openers, report };
}

export interface TitlePages {
  /** Those that go in as pictures of themselves. */
  plates: Plate[];
  /** The pages of the PDF these are all of. */
  alone: number[];
  report: ReportItem[];
}

/** What a title page has to read: the title of the book, then whatever else is set on it. */
function saidOn(title: string, words: string[]): string {
  const own = words.map((text) => text.replace(/\s+/g, " ").trim()).filter((text) => lettersOf(text) && !lettersOf(title).includes(lettersOf(text)));
  return own.length ? [title, ...own].join("\u3000") : "";
}

/** The room left on each side of a title page cut from white paper, as a share of the picture, and in points at the least. */
const [ROOM, ROOM_LEAST] = [0.03, 2];
/** What is drawn on such a page, with that room around it as far as its trim allows. */
export function roomAround(ink: Box, trim: Box): Box {
  const [across, down] = [ink.x1 - ink.x0, ink.y1 - ink.y0].map((one) => Math.max(ROOM_LEAST, (one * ROOM) / (1 - 2 * ROOM))) as [number, number];
  return clipped({ x0: ink.x0 - across, y0: ink.y0 - down, x1: ink.x1 + across, y1: ink.y1 + down }, trim);
}

/** Lettering lower than this, in points, is of an imprint or a dedication rather than of a title. */
const TITLE_HIGH = 12;
/** A line of the book's title in letters this large, in points, is its title page's, not its imprint's. */
const TITLE_SIZE = 18;

/** Lettering so many times as long as it is high is a name, as a mark of whoever publishes the book is not. */
const TITLE_LONG = 2.5;
/** So many lines of small lettering are of a text, as of the series a book is in. */
const TEXT_LINES = 6;
/** Who wrote, drew or made a book, as 林溪 著, on a line or after all else. */
const CREDIT = /(?:^|\s)\S{2,}\s*(?:編著|编著|合著|[著繪绘編编譯译撰])(?=\s|$)/;

/** The lines of lettering on a page, how high and how long each is. */
function letteringOn({ print, match, layout, lettering }: IdmlBook, page: number): { high: number; long: number }[] {
  const printed = print[page + match.offset];
  const own = layout.pages[page];
  if (!printed || !own) return [];
  const trim = shifted({ x0: 0, y0: 0, x1: own.width, y1: own.height }, printed.left, printed.top);
  return lettering.filter(({ number, box }) => number === printed.number && overlap(box, trim) > 0).map(({ box }) => {
    const [across, down] = [box.x1 - box.x0, box.y1 - box.y0];
    return { high: Math.min(across, down), long: Math.max(across, down) };
  });
}

/**
 * The page before `first` that has nothing but drawings, among them the largest lettering of any such page, null where none is large enough.
 * The first page of the book is its cover or half title where there is another.
 */
function letteredPage(book: IdmlBook, first: number, innerCover: number | null): number | null {
  const { paragraphs, print, match, layout } = book;
  const pages = print.flatMap((printed, at) => {
    const page = at - match.offset;
    if (!layout.pages[page] || page < 0 || page >= first || page === innerCover) return [];
    if (printed.letters.length || wordsOn(paragraphs, page).length) return [];
    const high = Math.max(0, ...letteringOn(book, page).map((line) => line.high));
    return high >= TITLE_HIGH ? [{ page, high }] : [];
  });
  const inside = pages.length > 1 ? pages.filter(({ page }) => page > 0) : pages;
  return inside.sort((a, b) => b.high - a.high)[0]?.page ?? null;
}

/**
 * Cuts out the title pages, before the first chapter, whose title is drawn or is one with an illustration or a ground,
 * numbered on from `count`, and tells of words such a page should have and has not. An inner cover is none.
 */
export async function cutTitlePages(book: IdmlBook, pdf: PdfSource, processor: ImageProcessor, titles: ReadonlySet<number>, meta: Pick<BookMeta, "title" | "author" | "lang">, count: number, innerCover: number | null = null): Promise<TitlePages> {
  const { print, match, paragraphs } = book;
  const title = lettersOf(meta.title);
  // A subtitle may stand apart from the title, or not at all.
  const name = lettersOf(mainTitle(meta.title));
  // Its subtitle is on the page whether or not it was typed in.
  const full = [book.named.fullTitle ?? "", meta.title].map(lettersOf).find((one) => one.startsWith(name)) ?? title;
  const out: TitlePages = { plates: [], alone: [], report: [] };
  if (!pdf.renderWithout || !title) return out;
  const isBookTitle = (index: number): boolean => title.startsWith(lettersOf(textOf(paragraphs[index]!)));
  const isBookTitlePart = (index: number): boolean => title.includes(lettersOf(textOf(paragraphs[index]!))) || full.includes(lettersOf(textOf(paragraphs[index]!)));
  const first = paragraphs.find((_, index) => titles.has(index) && !isBookTitle(index))?.page ?? -1;
  const ownedOn = ownedIn(book);
  const cutPieces = pieceCutter(book, pdf, processor);
  let [isTitleDrawn, isTitleSaid, isTitleSet, isNamed] = [false, false, false, false];
  const texts: number[] = [];
  /** Puts a page in as a picture of itself, and tells whether it could. */
  const add = async (page: number, seen: Pick<Look, "box" | "ink" | "isAlone">, words: number[]): Promise<boolean> => {
    const { number, left, top } = print[page + match.offset]!;
    const own = book.layout.pages[page]!;
    // Words some letter of which is a picture would be read out broken.
    const said = saidOn(meta.title, words.flatMap((index) => (paragraphs[index]!.inlines.some(({ kind }) => kind === "graphic") ? [] : [textOf(paragraphs[index]!)])));
    const fold = await acrossFold(book, pdf, page);
    if (fold) {
      const { data } = await cutPieces(fold.pieces, undefined, "page");
      if (data) {
        out.plates.push({ image: pictureFile(count + out.plates.length + 1, data), said, page: Math.min(page, fold.page), box: { x0: 0, y0: 0, x1: own.width, y1: own.height }, isFull: true, isImageOnly: false, caption: [], words, over: [page, fold.page] });
        if (seen.isAlone) out.alone.push(number, fold.number);
        return true;
      }
    }
    const box = seen.ink ? roomAround(seen.ink, shifted({ x0: 0, y0: 0, x1: own.width, y1: own.height }, left, top)) : seen.box;
    const { data } = await cutPieces([{ number, box }], undefined, "page");
    if (!data) return false;
    out.plates.push({ image: pictureFile(count + out.plates.length + 1, data), said, page, box: shifted(box, -left, -top), isFull: true, isImageOnly: false, caption: [], words });
    if (seen.isAlone) out.alone.push(number);
    return true;
  };
  // Each of its authors may have a line of their own.
  const names = meta.author.split(/[、，,;；/／&＆]/).map((one) => one.trim()).filter(Boolean);
  const authors = names.map(lettersOf);
  for (let page = 0; page < first; page += 1) {
    const at = page + match.offset;
    const printed = print[at];
    if (!printed) continue;
    isTitleSet ||= paragraphs.some((para) => para.page === page && (para.size ?? 0) >= TITLE_SIZE && lettersOf(textOf(para)).startsWith(name));
    const { letters } = printed;
    // Two names or more are seldom in the order print has them.
    const all = wordsOn(paragraphs, page);
    // The printed contents may name the author, below a running head that is the title: of their page only the text counts, and for the author what is no entry.
    const saidIn = (some: number[]): string => some.map((index) => lettersOf(textOf(paragraphs[index]!))).join("");
    const others = all.filter((index) => !book.contents.has(index));
    const [forName, forAuthor] = others.length < all.length ? [saidIn(all), saidIn(others)] : [letters, letters];
    isNamed ||= (name.length > 1 && forName.includes(name)) || authors.some((one) => one.length > 1 && forAuthor.includes(one));
    // Of a page with a pattern of letters, only the others count.
    const isPatterned = book.patterned.has(page);
    if ((isPatterned ? saidIn(all) : letters).length > OTHER_LETTERS || page === innerCover) continue;
    // It may be on lines of its own, but a word of a sentence is none.
    const lines = all.map((index) => lettersOf(textOf(paragraphs[index]!)));
    const isName = lines.some((_, from) => lines.some((__, to) => to >= from && lines.slice(from, to + 1).join("") === name));
    const [hasTitle, hasAuthor] = [isName || letters.includes(title), authors.every((one) => one.length > 1 && letters.includes(one)) && authors.length > 0];
    // Where the title is drawn, whoever the page says wrote the book tells what it is, be it not the name typed in.
    const isCredited = !hasTitle && (all.some((index) => textOf(paragraphs[index]!).split("\n").some((line) => CREDIT.test(line.trim()))) || (!all.length && CREDIT.test(letters)))
      && letteringOn(book, page).some(({ high, long }) => high >= TITLE_HIGH && long >= TITLE_LONG * high);
    if (!hasTitle && !hasAuthor && !isCredited && !isPatterned) continue;
    // Who wrote the book may stand by a picture as a caption does.
    const sparse = sparseOn(book, at, all, ownedOn, true);
    if (!sparse || all.some((index) => lettersOf(textOf(paragraphs[index]!)).length > sparse.spots.get(index)!.length)) continue;
    const { loose, heads } = sparse;
    // A letter of the title that no font has may be a picture in its line.
    const [isNameLacking, isTitleLacking] = [name, full].map((one) => [...one].some((letter) => !letters.includes(letter)));
    const isPartDrawn = all.some((index, i) => {
      if (!lines[i] || !isBookTitlePart(index) || !paragraphs[index]!.inlines.some(({ kind }) => kind === "graphic")) return false;
      // A subtitle may not be there at all, so only its own line tells that some of it is drawn.
      return isNameLacking || (isTitleLacking && !name.includes(lines[i]!));
    });
    const seen = await look(book, pdf, page, [...all.map((index) => saidBy(book, sparse, index)), { size: 10, isNumber: false, spots: isPatterned ? [] : loose, isDrawn: !all.length }].filter((one) => one.spots.length), heads, { isKept: isPartDrawn || isCredited || isPatterned });
    const isDrawn = !hasTitle || isPartDrawn;
    if (seen?.isDesign && seen.doubt !== "unfound" && (await add(page, seen, all))) {
      isTitleDrawn ||= isDrawn;
      continue;
    }
    // What only the picture of a page says is lost with it.
    texts.push(printed.number);
    isTitleSaid ||= isName || all.some((index) => lettersOf(textOf(paragraphs[index]!)).includes(title));
  }
  // Where all of a title page is drawn, no letter of it tells whose it is.
  const isFound = out.plates.length > 0;
  const drawn = isFound || isTitleSaid || isTitleSet ? null : letteredPage(book, first, innerCover);
  if (drawn !== null) {
    const seen = await look(book, pdf, drawn, [], [], { isKept: true });
    if (seen && (await add(drawn, seen, []))) isTitleDrawn = true;
  }
  const pages = out.plates.map(({ page }) => print[page + match.offset]!.number);
  // A page whose text is all drawn has nothing else to go in as.
  const told: number[] = [];
  for (let page = 0; page < first; page += 1) {
    const printed = print[page + match.offset];
    if (!printed || page === innerCover || printed.letters.length || wordsOn(paragraphs, page).length || out.plates.some((one) => one.page === page || one.over?.includes(page))) continue;
    if (letteringOn(book, page).filter(({ high, long }) => high < TITLE_HIGH && long >= TITLE_LONG * high).length < TEXT_LINES) continue;
    const seen = await look(book, pdf, page, [], [], { isKept: true });
    if (seen && (await add(page, seen, []))) told.push(printed.number);
  }
  if (told.length) out.report.push({ level: "yellow", code: "text-drawn", pages: told, message: `有 ${told.length} 頁的文字在 INDD 和 PDF 都是圖形，沒有文字可用，已保留整頁的圖；如要改為文字，請自行輸入`, detail: `PDF 第 ${told.join("、")} 頁` });
  if (pages.length) {
    out.report.push({
      level: isTitleDrawn ? "yellow" : "green", code: "title-pages", pages,
      message: `書名頁（PDF 第 ${pages.join("、")} 頁）的書名和圖是一個整體，已保留整頁設計${isTitleDrawn ? "。書名有圖形字，請核對" : ""}`,
    });
  }
  const twice = paragraphs.flatMap((para, index) => {
    const own = lettersOf(textOf(para));
    if (para.place || para.page >= first || !own || out.plates.some(({ page }) => page === para.page)) return [];
    const isAgain = paragraphs.some((other, at) => at !== index && other.page === para.page && other.place && lettersOf(textOf(other)) === own);
    const printed = print[para.page + match.offset];
    return isAgain && printed && printed.letters.split(own).length === 2 ? [{ number: printed.number, text: textOf(para).trim() }] : [];
  });
  if (twice.length) {
    out.report.push({ level: "yellow", code: "title-line-twice", pages: pagesOf(twice.map(({ number }) => number)), message: `書名頁有 ${twice.length} 行文字在 INDD 出現兩次，PDF 只印一次，EPUB 已照 INDD 保留，請核對`, detail: twice.map(({ number, text }) => `PDF 第 ${number} 頁：多出「${text}」`).join("\n") });
  }
  if (!isFound && texts.length && !isTitleSaid) {
    out.report.push({ level: "yellow", code: "title-page-lacks", pages: pagesOf(texts), message: `書名頁的文字沒有書名「${meta.title}」，可能是圖形，請自行補上` });
  }
  // Neither is anywhere before the first chapter, so either there is no title page or what was typed in is not what print has.
  if (first > 0 && !pages.length && !isNamed && !isTitleSet) {
    out.report.push({ level: "yellow", code: "title-page-unfound", message: "書內沒有書名頁，如需要請自行加上" });
  }
  return out;
}
