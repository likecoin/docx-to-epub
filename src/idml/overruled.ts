import type { PdfSource, Raster } from "../tables/pdf.js";
import { parsePictureResponse, type PictureJudgement } from "../rules/pictures.js";
import { OFTEN, type Candidate, type PageCandidates } from "./candidates.js";
import { cropped, scaled } from "./capture.js";
import { cutWhole, isSame } from "./judge.js";
import { gapOf, areaOf, overlap } from "./layout.js";
import { legendsIn } from "./legends.js";
import { PAPER } from "./page-grounds.js";
import { CAPTION_GAP } from "./pictures.js";
import type { JudgedPage } from "./plates.js";
import { lettersOf } from "./print.js";
import type { IdmlBook } from "./read.js";
import { remembered } from "./remember.js";
import type { Box } from "./types.js";

/** A picture with a caption takes at least this much of its page, and one with labels alone so much. */
const CAPTIONED = 0.05;
const LARGE = 0.4;
/** So many short texts on a picture are labels of it. */
const LABELS = 3;
const LABEL_LETTERS = 12;
/** What stands on a ground takes this much of the page. */
const ON_GROUND = 0.05;
/** A ground with pictures on it has no more than this besides its one colour, and a paper less than that. */
const GROUND_SHOWS = 0.15;
const PAPER_SHOWS = 0.03;
/** How much a level of red, green or blue is off that colour in what is not of it. */
const OFF = 24;
/** Pixels to the point are enough to tell. */
const SCALE = 1;
const WITHIN = 0.8;
/** The words a caption begins with, as in 圖三 or 地圖：. */
const CAPTION = /^\s*[（(【]?\s*(?:\p{Script=Han}{0,2}(?:圖|图|照片|相片)\s*[\d０-９一二三四五六七八九十:：]|(?:fig(?:ure|\.)?|map|photo)\s*[\d:：])/iu;

/** Which of a page is kept though a model has it for decoration, or is not sure of it. */
export interface Overruled {
  page: PageCandidates;
  id: string;
}

type Picture = PictureJudgement["pictures"][number];
interface Said {
  page: PageCandidates;
  reply: PictureJudgement;
}

/** The texts that are the caption or the labels of a picture. */
const usedIn = ({ pictures }: PictureJudgement): Set<string> => new Set(pictures.flatMap(({ caption = [], words = [] }) => [...caption, ...words]));
const holdsMost = (box: Box, one: Box): boolean => overlap(box, one) > WITHIN * areaOf(one);

/** The share of a box that is neither of its usual colour nor bare paper, but for what stands on it. */
function shownIn(page: Raster, box: Box, over: Box[]): number {
  const { data, width, height } = cropped(page, box);
  const holes = over.map((one) => ({ x0: one.x0 - box.x0 - 1, y0: one.y0 - box.y0 - 1, x1: one.x1 - box.x0 + 1, y1: one.y1 - box.y0 + 1 }));
  const seen: number[] = [];
  for (let y = 0; y < height; y += 1) {
    const row = holes.filter((one) => y >= one.y0 && y <= one.y1);
    for (let x = 0; x < width; x += 1) if (!row.some((one) => x >= one.x0 && x <= one.x1)) seen.push((y * width + x) * 4);
  }
  if (!seen.length) return 0;
  const usual = [0, 1, 2].map((c) => {
    const levels = new Uint32Array(256);
    for (const at of seen) levels[data[at + c]!]! += 1;
    let left = seen.length / 2;
    return levels.findIndex((count) => (left -= count) <= 0);
  });
  // Bare paper shows about a tint that does not take the whole page.
  const isBare = (at: number): boolean => [0, 1, 2].every((c) => data[at + c]! >= PAPER);
  return seen.filter((at) => !isBare(at) && usual.some((level, c) => Math.abs(data[at + c]! - level) > OFF)).length / seen.length;
}

const shares = new WeakMap<IdmlBook, Map<string, Promise<number>>>();

/**
 * Keeps the pictures that a reply leaves out and that are none of what dresses a page: the other half of one that it keeps on the page beside,
 * the nearest to a caption of no other, and one that is large and has labels. No key to the colours of a map is taken for its caption.
 */
export async function overruled(book: IdmlBook, pdf: PdfSource, judged: JudgedPage[], isInBook: (page: PageCandidates, one: Candidate) => boolean): Promise<{ judged: JudgedPage[]; kept: Overruled[] }> {
  const { paragraphs } = book;
  const legends = legendsIn(paragraphs);
  const kept: Overruled[] = [];
  const replies = new Map<PageCandidates, PictureJudgement>();
  for (const { page, reply } of judged) {
    const own = parsePictureResponse(reply, page.candidates);
    if (own) replies.set(page, { ...own, pictures: own.pictures.map((one) => withoutLegends(page, one)) });
  }
  const said = [...replies].map(([page, reply]): Said => ({ page, reply }));
  // What the other page says of a half is known best, but there may be more to say it of afterwards.
  for (const one of said) keepHalves(one);
  for (const one of said) await keepOn(one);
  for (const one of said) keepHalves(one);
  return { judged: judged.map((one) => (replies.has(one.page) ? { ...one, reply: replies.get(one.page) } : one)), kept };

  function withoutLegends({ candidates }: PageCandidates, one: Picture): Picture {
    const isLegend = (id: string): boolean => { const own = candidates.find((text) => text.id === id)!.paragraphs; return own.length > 0 && own.every((index) => legends.has(index)); };
    const keys = (one.caption ?? []).filter(isLegend);
    if (!keys.length) return one;
    // One that is drawn within the picture is of it.
    const boxes = candidates.filter(({ id }) => one.parts.includes(id)).map(({ box }) => box);
    const inside = keys.filter((id) => { const { box } = candidates.find((text) => text.id === id)!; return boxes.some((own) => overlap(own, box) > 0.5 * areaOf(box)); });
    return { ...one, caption: one.caption!.filter((id) => !keys.includes(id)), words: [...(one.words ?? []), ...inside] };
  }

  /** Text in frames of its own on a picture. */
  function textsOn({ candidates }: PageCandidates, { box }: Candidate): Candidate[] {
    return candidates.filter((one) => one.kind === "text" && one.paragraphs.length > 0 && holdsMost(box, one.box) && one.paragraphs.every((index) => paragraphs[index]!.isPlaced && !paragraphs[index]!.isCaption));
  }
  function labelsOn(page: PageCandidates, one: Candidate): Candidate[] {
    return textsOn(page, one).filter(({ text }) => { const { length } = lettersOf(text); return length > 0 && length <= LABEL_LETTERS; });
  }

  function keep({ page, reply }: Said, one: Candidate, kind: Picture["kind"], caption: string[]): void {
    const used = usedIn(reply);
    const words = textsOn(page, one).map(({ id }) => id).filter((id) => !used.has(id) && !caption.includes(id));
    reply.pictures.push({ parts: [one.id], kind, caption: caption.filter((id) => !used.has(id)), words });
    reply.decoration = reply.decoration.filter((id) => id !== one.id);
    reply.unsure = reply.unsure.filter((id) => id !== one.id);
    kept.push({ page, id: one.id });
  }

  function captionsOn({ candidates }: PageCandidates): Candidate[] {
    return candidates.filter((one) => one.kind === "text" && one.paragraphs.length > 0 && !one.paragraphs.some((index) => legends.has(index))
      && one.paragraphs.every((index) => paragraphs[index]!.isCaption || paragraphs[index]!.isPlaced) && (one.paragraphs.some((index) => paragraphs[index]!.isCaption) || CAPTION.test(one.text)));
  }

  async function keepOn(own: Said): Promise<void> {
    const { page, reply } = own;
    const drawn = page.candidates.filter(({ kind }) => kind !== "text");
    const isKept = (one: Candidate): boolean => isInBook(page, one) || reply.pictures.some(({ parts }) => parts.includes(one.id));
    const isSeen = (one: Candidate): boolean => isKept(one) || drawn.some((other) => isKept(other) && areaOf(other.box) >= areaOf(one.box) && isSame(other.box, one.box));
    let raster: Raster | undefined;
    /** Whether it is more than the paper of its page, or the ground that other pictures stand on. */
    const isPicture = async (one: Candidate): Promise<boolean> => {
      if (one.repeats >= OFTEN) return false;
      const shown = await shownOf(one);
      return shown >= PAPER_SHOWS && !(shown <= GROUND_SHOWS && holdsPicture(one, isKept));
    };
    const holdsPicture = (one: Candidate, isOf: (other: Candidate) => boolean): boolean => drawn.some((other) => other !== one && other.share >= ON_GROUND && areaOf(other.box) < 0.95 * areaOf(one.box) && holdsMost(one.box, other.box) && isOf(other));
    const shownOf = (one: Candidate): Promise<number> => {
      const over = page.candidates.filter((other) => other !== one && areaOf(other.box) < 0.95 * areaOf(one.box) && overlap(other.box, one.box) > 0);
      return remembered(shares, book, `${page.number}|${one.id}`, async () => shownIn((raster ??= await pdf.render(page.number, SCALE)), scaled(one.box, SCALE), over.map(({ box }) => scaled(box, SCALE))));
    };
    const paired = usedIn(reply);
    for (const caption of captionsOn(page).filter(({ id }) => !paired.has(id))) {
      const near = drawn.filter(({ share, box }) => share >= CAPTIONED && gapOf(box, caption.box) <= CAPTION_GAP).sort((a, b) => gapOf(a.box, caption.box) - gapOf(b.box, caption.box) || areaOf(b.box) - areaOf(a.box));
      // A caption printed on a ground is nearest to that, but is of the picture there.
      const grounds = new Set<Candidate>();
      for (const one of near) if (holdsPicture(one, (other) => near.includes(other)) && (await shownOf(one)) <= GROUND_SHOWS) grounds.add(one);
      for (const one of [...near.filter((other) => !grounds.has(other)), ...grounds]) {
        if (isSeen(one)) break;
        if (!(await isPicture(one))) continue;
        keep(own, one, labelsOn(page, one).length >= LABELS ? "diagram" : "photo", [caption.id]);
        break;
      }
    }
    for (const one of drawn.filter(({ share }) => share >= LARGE).sort((a, b) => areaOf(b.box) - areaOf(a.box))) {
      if (!isSeen(one) && labelsOn(page, one).length >= LABELS && (await isPicture(one))) keep(own, one, "diagram", []);
    }
  }

  /** Whether a half is among the parts of a picture, or one that stands for all of it is. */
  function isChosen(page: PageCandidates, parts: string[], half: Candidate): boolean {
    return parts.includes(half.id) || parts.some((id) => cutWhole(page, page.candidates.find((one) => one.id === id)!) === half);
  }

  /** What is kept on one page of a spread is kept on the other. */
  function keepHalves({ page, reply }: Said): void {
    for (const { parts, kind } of [...reply.pictures]) for (const half of page.candidates) {
      if (kind === "table" || !half.isCut || !half.graphics?.length || !isChosen(page, parts, half)) continue;
      for (const other of said) {
        if (other.page === page) continue;
        const rest = other.page.candidates.find((one) => one.isCut && one.graphics?.some((id) => half.graphics!.includes(id)));
        if (!rest || isInBook(other.page, rest) || other.reply.pictures.some((one) => isChosen(other.page, one.parts, rest))) continue;
        const caption = captionsOn(other.page).filter(({ box }) => gapOf(box, rest.box) <= CAPTION_GAP).map(({ id }) => id);
        keep(other, rest, kind, caption);
      }
    }
  }
}
