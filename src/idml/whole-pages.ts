import type { PdfPictures, PdfSource, Raster } from "../tables/pdf.js";
import { cropped, scaled } from "./capture.js";
import { areaOf, fromPdf, holds, shifted, type Layout } from "./layout.js";
import { PAPER, isAlongEdges } from "./page-grounds.js";
import type { PrintedPage } from "./print.js";
import type { Box, Graphic } from "./types.js";

// A page with no words may be all one picture, whose frame has only a part of it, while the rest is of a ground on the master page.

/** A picture on such a page takes this much of it at the least, as an ornament does not. */
const LARGE = 0.25;
/** This much of what is around it is drawn on, where the page is on a ground from edge to edge. */
const NEARLY_ALL = 0.95;
/** Half a pixel to the point tells a ground. */
const SCALE = 0.5;
/** So little of a box that is drawn on is no more than what a soft edge leaves there. */
const SPECKS = 0.001;

/** Gives the only picture of a page with no words all of that page, where print has a ground around it. */
export async function fillPages(pdf: PdfSource, pictures: Graphic[], found: PdfPictures[], { layout, print, offset, hasWords }: { layout: Layout; print: PrintedPage[]; offset: number; hasWords: (story: string) => boolean }): Promise<Graphic[]> {
  const out: Graphic[] = [];
  for (const one of pictures) {
    const { page, pages, box } = one;
    const [printed, own] = [print[page + offset], layout.pages[page]!];
    const whole: Box = { x0: 0, y0: 0, x1: own.width, y1: own.height };
    const isLikely = printed && !printed.letters && pages.length === 1 && areaOf(box) >= LARGE * areaOf(whole) && pictures.every((other) => other === one || !other.pages.includes(page))
      // Its words may be outlines in print, and would be seen twice.
      && !layout.frames.some((frame) => frame.page === page && hasWords(frame.story));
    const trim = printed && shifted(whole, printed.left, printed.top);
    const { images = [], drawings = [], rules = [] } = found[(printed?.number ?? 0) - 1] ?? {};
    out.push(isLikely && isAlongEdges([...images, ...drawings, ...rules].map((drawn) => fromPdf(drawn, printed.view)), trim!) && await isGrounded(pdf, printed.number, trim!, shifted(box, printed.left, printed.top)) ? { ...one, box: whole } : one);
  }
  return out;
}

const isPaper = (data: Raster["data"], i: number): boolean => Math.min(data[i]!, data[i + 1]!, data[i + 2]!) >= PAPER;

/** Whether hardly any of a page is bare paper around a box. */
async function isGrounded(pdf: PdfSource, number: number, page: Box, within: Box): Promise<boolean> {
  const { data, width, height } = cropped(await pdf.render(number, SCALE), scaled(page, SCALE));
  const [box, across] = [shifted(within, -page.x0, -page.y0), { x: (page.x1 - page.x0) / width, y: (page.y1 - page.y0) / height }];
  let [around, bare] = [0, 0];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    if (holds(box, (x + 0.5) * across.x, (y + 0.5) * across.y)) continue;
    const i = (y * width + x) * 4;
    around += 1;
    if (isPaper(data, i)) bare += 1;
  }
  return around > 0 && bare <= (1 - NEARLY_ALL) * around;
}

/** Whether there is only bare paper in a box of a page, drawn at a pixel to the point. */
export function isBare(page: Raster, box: Box): boolean {
  const { data } = cropped(page, scaled(box, 1));
  let drawn = 0;
  for (let i = 0; i < data.length; i += 4) if (!isPaper(data, i)) drawn += 1;
  return drawn <= (SPECKS * data.length) / 4;
}
