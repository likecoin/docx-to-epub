import type { PdfSource } from "../tables/pdf.js";
import { parsePictureResponse, type PictureJudgement } from "../rules/pictures.js";
import type { Candidate } from "./candidates.js";
import { cropped, picturesOn, squaresOf, withoutText } from "./capture.js";
import { areaOf, fromPdf, overlap } from "./layout.js";
import type { JudgedPage } from "./plates.js";
import { printedPage } from "./print.js";
import type { IdmlBook } from "./read.js";
import type { Box } from "./types.js";

/** What is at one place on so many pages more dresses them. */
const PAGES = 3;
/** This many times as many pages must have it for decoration as for a picture. */
const MOST = 3;
/** A mark takes no more of its page than this. */
const MARK = 0.1;
/** Two places this near, in points, are one. */
const NEAR = 2;
/** So much of what is offered is the mark itself. */
const MAIN = 0.5;
/** Two are of one look where so many of the squares they are parted into, so many each way, have no colour that is further off than this, of 255. */
const LOOK = { squares: 16, colour: 24, alike: 0.9 } as const;

const isAt = (one: Box, other: Box): boolean => (["x0", "y0", "x1", "y1"] as const).every((side) => Math.abs(one[side] - other[side]) <= NEAR);

/**
 * Takes out of the replies what dresses page after page, whatever a model calls it on one of them: a drawing that most pages have at the same place for decoration, and that looks the same on some of them,
 * and a small image that print has at the same place on others and looks the same there, be they asked about or not. What has a caption or labels stays. Gives what it took out as well, for someone to look at.
 */
export async function withoutDress(book: IdmlBook, pdf: PdfSource, judged: JudgedPage[]): Promise<{ judged: JudgedPage[]; gone: { number: number; id: string }[] }> {
  const all: { number: number; id: string }[] = [];
  const replies = judged.map(({ page, reply }) => parsePictureResponse(reply, page.candidates));
  const isChosen = (reply: PictureJudgement | null, { id }: Candidate): boolean => !!reply?.pictures.some(({ parts }) => parts.includes(id));
  const likeOn = (i: number, own: Candidate): Candidate[] => judged[i]!.page.candidates.filter(({ kind, box }) => kind === own.kind && isAt(box, own.box));
  /** Whether the other pages that have such a drawing there mostly have it for decoration. */
  const isDrawnAgain = async (own: Candidate, number: number): Promise<boolean> => {
    const like = replies.flatMap((reply, i) => {
      const [one] = likeOn(i, own);
      return one && reply ? [{ isPicture: isChosen(reply, one), isDecoration: reply.decoration.includes(one.id), number: judged[i]!.page.number }] : [];
    });
    const against = like.filter(({ isDecoration }) => isDecoration);
    if (against.length < PAGES || against.length < MOST * like.filter(({ isPicture }) => isPicture).length) return false;
    let alike = 0;
    for (const one of against) if (await isSeenAlike(number, one.number, own.box) && (alike += 1) >= PAGES) return true;
    return false;
  };
  /** Whether all the pages asked about that have it there keep it, as a code to scan, and are so many. */
  const isWanted = (own: Candidate): boolean => {
    const like = replies.flatMap((reply, i) => likeOn(i, own).map((one) => isChosen(reply, one)));
    return like.length >= PAGES && like.every(Boolean);
  };
  const placed = new Map<number, Box[]>();
  const imagesOn = async (number: number): Promise<Box[]> => {
    const known = placed.get(number);
    if (known) return known;
    const { view } = printedPage(book.print, number);
    const found = ((await picturesOn(book, pdf, number))?.images ?? []).map((one) => fromPdf(one, view));
    placed.set(number, found);
    return found;
  };
  const looks = new Map<string, Promise<Float64Array | null>>();
  const lookAt = (number: number, box: Box): Promise<Float64Array | null> => {
    const name = [number, ...Object.values(box)].join();
    const known = looks.get(name) ?? withoutText(pdf, number, 1).then((page) => {
      const shown = cropped(page, box);
      return Math.min(shown.width, shown.height) >= LOOK.squares ? squaresOf(shown, LOOK.squares, LOOK.squares) : null;
    });
    looks.set(name, known);
    return known;
  };
  /** Whether two pages show the same at one place, as far as that can be told. */
  const isSeenAlike = async (number: number, other: number, box: Box): Promise<boolean> => {
    const [one, two] = [await lookAt(number, box), await lookAt(other, box)];
    if (!one || !two) return true;
    let alike = 0;
    for (let at = 0; at < one.length; at += 3) if ([0, 1, 2].every((c) => Math.abs(one[at + c]! - two[at + c]!) <= LOOK.colour)) alike += 1;
    return alike >= LOOK.alike * (one.length / 3);
  };
  const numbers = [...new Set(book.print.map(({ number }) => number))];
  const isPrintedAgain = async (number: number, { box }: Candidate): Promise<boolean> => {
    const own = (await imagesOn(number)).filter((one) => overlap(one, box) >= MAIN * areaOf(box));
    if (!own.length) return false;
    let count = 0;
    for (const other of numbers) {
      if (other !== number && (await imagesOn(other)).some((one) => own.some((mark) => isAt(mark, one))) && (await isSeenAlike(number, other, box))) count += 1;
      if (count >= PAGES) return true;
    }
    return false;
  };
  const left = await Promise.all(judged.map(async (one, i): Promise<JudgedPage> => {
    const reply = replies[i];
    if (!reply) return one;
    const gone: string[] = [];
    for (const { parts, caption = [], words = [] } of reply.pictures) {
      if (parts.length !== 1 || caption.length || words.length) continue;
      const own = one.page.candidates.find(({ id }) => id === parts[0])!;
      if ((own.kind === "drawing" && (await isDrawnAgain(own, one.page.number))) || (own.kind === "picture" && own.share <= MARK && !isWanted(own) && (await isPrintedAgain(one.page.number, own)))) gone.push(own.id);
    }
    if (!gone.length) return one;
    all.push(...gone.map((id) => ({ number: one.page.number, id })));
    return { ...one, reply: { ...reply, pictures: reply.pictures.filter(({ parts }) => !gone.includes(parts[0]!)), decoration: [...reply.decoration, ...gone] } };
  }));
  return { judged: left, gone: all.sort((a, b) => a.number - b.number) };
}
