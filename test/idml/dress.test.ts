import { describe, expect, it } from "vitest";
import type { Candidate } from "../../src/idml/candidates.js";
import { withoutDress } from "../../src/idml/dress.js";
import type { JudgedPage } from "../../src/idml/plates.js";
import type { IdmlBook } from "../../src/idml/read.js";
import type { Box } from "../../src/idml/types.js";
import type { PictureJudgement } from "../../src/rules/index.js";
import type { PdfSource } from "../../src/tables/pdf.js";
import { paintedRender } from "../helpers/make-idml.js";

const MARK: Box = { x0: 0, y0: 0, x1: 120, y1: 130 };
type Said = "picture" | "decoration" | "captioned";
const judged = (number: number, said: Said, { kind = "picture", box = MARK }: Partial<Pick<Candidate, "kind" | "box">> = {}): JudgedPage => {
  const share = ((box.x1 - box.x0) * (box.y1 - box.y0)) / 240000;
  const one = { id: "P1", kind, box, share, repeats: 0, text: "", paragraphs: [], isTaken: false } as Candidate;
  const words = { ...one, id: "T1", kind: "text", box: { x0: 0, y0: 140, x1: 120, y1: 160 }, text: "木橋", paragraphs: [0] } as Candidate;
  const reply = { pictures: said === "decoration" ? [] : [{ parts: ["P1"], kind: "logo", caption: said === "captioned" ? ["T1"] : [], words: [] }], decoration: said === "decoration" ? ["P1"] : [], unsure: [] };
  return { page: { number, trim: { x0: 0, y0: 0, x1: 400, y1: 600 }, candidates: [one, words] }, reply } as unknown as JudgedPage;
};
/** A book of ten pages, those `marked` with the image of the mark, which reaches past the trim. */
const made = (marked: number[], greyOn: (number: number) => number = () => 90): [IdmlBook, PdfSource] => [
  { cleared: new Map(), print: Array.from({ length: 10 }, (_, i) => ({ number: i + 1, view: [0, 0, 400, 600] })) } as unknown as IdmlBook,
  { pictures: async (number: number) => ({ images: marked.includes(number) ? [[-40, 460, 130, 640]] : [], sizes: [], drawings: [] }), render: async (number: number, scale: number) => paintedRender((x, y) => Array<number>(3).fill(x < 120 && y < 130 ? greyOn(number) : 255))(number, scale) } as unknown as PdfSource,
];
const kept = ({ judged: all }: { judged: JudgedPage[] }): boolean[] => all.map(({ reply }) => (reply as PictureJudgement).pictures.length > 0);

describe("what dresses page after page", () => {
  it("is no picture where print has the image at the same place on three more pages, be they asked about or not", async () => {
    const { judged: [one], gone } = await withoutDress(...made([2, 4, 6, 8]), [judged(2, "picture")]);
    expect(gone).toEqual([{ number: 2, id: "P1" }]);
    expect(one!.reply).toMatchObject({ pictures: [], decoration: ["P1"] });
    expect(kept(await withoutDress(...made([2, 4, 6]), [judged(2, "picture")]))).toEqual([true]);
  });

  it("stays where each page has another picture at that place, as the portraits of several people are", async () => {
    expect(kept(await withoutDress(...made([2, 4, 6, 8], (number) => number * 25), [judged(2, "picture"), judged(4, "decoration")]))).toEqual([true, false]);
  });

  it("stays where it has a caption, is large, or is kept on all the pages that have it", async () => {
    const book = made([2, 4, 6, 8]);
    expect(kept(await withoutDress(...book, [judged(2, "captioned")]))).toEqual([true]);
    expect(kept(await withoutDress(...book, [judged(2, "picture", { box: { x0: 0, y0: 0, x1: 200, y1: 180 } })]))).toEqual([true]);
    expect(kept(await withoutDress(...book, [2, 4, 6, 8].map((number) => judged(number, "picture"))))).toEqual([true, true, true, true]);
  });

  it("is no picture where a drawing is decoration on most of the pages that have it there", async () => {
    const column = { kind: "drawing" as const, box: { x0: 0, y0: 0, x1: 250, y1: 600 } };
    const pages = (...said: Said[]): JudgedPage[] => said.map((one, i) => judged(i + 1, one, column));
    expect(kept(await withoutDress(...made([]), pages("picture", "decoration", "decoration", "decoration")))).toEqual([false, false, false, false]);
    expect(kept(await withoutDress(...made([]), pages("picture", "picture", "decoration", "decoration", "decoration"))).slice(0, 2)).toEqual([true, true]);
    expect(kept(await withoutDress(...made([]), [judged(9, "picture", { ...column, box: { ...column.box, x1: 240 } }), ...pages("decoration", "decoration", "decoration")]))[0]).toBe(true);
  });

  it("stays where it is another drawing than those of the other pages there", async () => {
    const column = { kind: "drawing" as const };
    const pages = (["picture", "decoration", "decoration", "decoration"] as const).map((said, i) => judged(i + 1, said, column));
    expect(kept(await withoutDress(...made([], (number) => (number === 1 ? 30 : 200)), pages))[0]).toBe(true);
    expect(kept(await withoutDress(...made([]), pages))[0]).toBe(false);
  });

  it("leaves a reply that is none as it is", async () => {
    const one = { ...judged(2, "picture"), reply: "?" };
    expect((await withoutDress(...made([2, 4, 6, 8]), [one])).judged[0]).toBe(one);
  });
});
