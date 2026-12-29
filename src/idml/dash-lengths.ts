import type { PdfSource, Raster } from "../tables/pdf.js";
import { lettersOf } from "../text/letters.js";
import { boxOfRun, readPage } from "./blank-signs.js";
import { cropped, scaled } from "./capture.js";
import { middleColour } from "./grounds.js";
import type { Run } from "./print.js";

// A PDF gives the length of a run and not of a sign within it, so a dash that stands among words is measured where it is drawn.

/** A dash by the letters on either side of it in its run, and how many letters long the line of it is. */
export interface DrawnDash {
  before: string;
  after: string;
  length: number;
}

const LONE = /(?<![─—―])[─—―](?![─—―])/g;
/** Pixels to the point. */
const SCALE = 3;
/** A pixel so far from the colour of the paper in any is drawn. */
const APART = 64;
/** The line of a dash is no thicker than this, to the size of its letters, and no shorter. */
const THICK = 0.2;
const SHORT = 0.5;
/** It is no further than this, in letters, from where it would be if all letters were as wide. */
const OFF = 1.5;
const PAST = 1.2;
/** Letters that are no more than such a line themselves. */
const LINES = /[一ー－–\-_＿]/;
/** Narrow letters take this much of the room of a wide one. */
const NARROW = 0.5;

interface Line {
  middle: number;
  length: number;
}

/** The lines along a run that have nothing over or under them, in letters from where it begins. */
function linesIn(raster: Raster, { isDown, height: size }: Run): Line[] {
  const { data, width, height } = raster;
  const [along, across] = isDown ? [height, width] : [width, height];
  const paper = middleColour(raster, { x0: 0, y0: 0, x1: width, y1: height });
  const isDrawn = (a: number, b: number): boolean => {
    const i = (isDown ? a * width + b : b * width + a) * 4;
    return paper.some((level, c) => Math.abs(data[i + c]! - level) > APART);
  };
  const em = size * SCALE;
  const lines: Line[] = [];
  let from: number | null = null;
  for (let a = 0; a <= along; a += 1) {
    let [first, last] = [-1, -1];
    if (a < along) for (let b = 0; b < across; b += 1) if (isDrawn(a, b)) [first, last] = [first < 0 ? b : first, b];
    const isThin = first >= 0 && last - first + 1 <= THICK * em;
    if (isThin) from ??= a;
    else if (from !== null) {
      if (a - from >= SHORT * em) lines.push({ middle: (from + a) / 2 / em, length: (a - from) / em });
      from = null;
    }
  }
  return lines;
}

/** Where a dash would be in its run, in letters from where that begins, going by those on either side of it. */
function guessed({ text, length, height }: Run, at: number): number {
  const wideOf = (part: string): number => [...part].reduce((sum, letter) => sum + (letter > "\u2e7f" || /[─—―]/.test(letter) ? 1 : NARROW), 0);
  const [before, all] = [wideOf(text.slice(0, at)), wideOf(text)];
  return ((before + 0.5) / all) * (length / height);
}

/** The dashes of one sign that stand among words on a page, but for those whose line is not told from others. */
export async function drawnDashes(pdf: PdfSource, number: number): Promise<DrawnDash[]> {
  const { runs } = await readPage(pdf, number);
  const own = runs.flatMap((run) => {
    const dashes = [...run.text.matchAll(LONE)].map(({ index }) => index);
    return dashes.length && lettersOf(run.text) ? [{ run, dashes }] : [];
  });
  if (!own.length) return [];
  const page = await pdf.render(number, SCALE);
  return own.flatMap(({ run, dashes }) => {
    // The line may be longer than the room its font gives it, and go on past the end of the run.
    const lines = linesIn(cropped(page, scaled(boxOfRun(run, PAST * run.height), SCALE)), run);
    return dashes.flatMap((at): DrawnDash[] => {
      const [before, after] = [run.text.slice(0, at), run.text.slice(at + 1)];
      // One of these beside it may be taken for it.
      if (LINES.test(before.trimEnd().slice(-1)) || LINES.test(after.trimStart().slice(0, 1))) return [];
      const place = guessed(run, at);
      const off = (line: Line): number => Math.abs(line.middle - place);
      const [line] = lines.filter((one) => off(one) <= OFF + one.length / 2).sort((a, b) => off(a) - off(b));
      return line ? [{ before: lettersOf(before), after: lettersOf(after), length: line.length }] : [];
    });
  });
}
