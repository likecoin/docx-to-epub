import { describe, expect, it } from "vitest";
import { acrossFold } from "../../src/idml/folds.js";
import type { IdmlBook } from "../../src/idml/read.js";
import type { PdfSource, Raster } from "../../src/tables/pdf.js";

const [WIDTH, HEIGHT] = [100, 300];
/** The grey of a place on a page of the PDF. */
type Paint = (x: number, y: number, number: number) => number;
/** A spread of two pages, the second with these letters, painted so. */
function made(paint: Paint, { letters = "", spread = 0 } = {}): [IdmlBook, PdfSource] {
  const page = (at: number) => ({ left: at * WIDTH, top: 0, width: WIDTH, height: HEIGHT, spread: at * spread });
  const book = {
    layout: { pages: [page(0), page(1)] }, match: { offset: 0 }, paragraphs: [],
    print: ["", letters].map((own, i) => ({ number: i + 1, left: 0, top: 0, letters: own })),
  };
  const render = async (number: number, scale: number): Promise<Raster> => {
    const [width, height] = [WIDTH * scale, HEIGHT * scale];
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.fill(paint(x / scale, y / scale, number), (y * width + x) * 4, (y * width + x) * 4 + 3);
    return { data, width, height };
  };
  return [book as unknown as IdmlBook, { render, renderWithout: render } as unknown as PdfSource];
}
/** Hills that go on over the fold. */
const hills: Paint = (x, y, number) => 150 + 60 * Math.sin(y / 40 + (x + (number - 1) * WIDTH) / 200);

describe("a picture over the fold of two pages", () => {
  it("is one, from the left page to the right, asked about from either", async () => {
    for (const page of [0, 1]) {
      const fold = (await acrossFold(...made(hills), page))!;
      expect(fold).toMatchObject({ page: 1 - page, number: 2 - page });
      expect(fold.pieces.map(({ number }) => number)).toEqual([1, 2]);
      // Each goes up to the fold.
      expect([fold.pieces[0]!.box.x1, fold.pieces[1]!.box.x0]).toEqual([WIDTH, 0]);
    }
  });

  it("is none of two pictures, or of a plain ground that both have", async () => {
    expect(await acrossFold(...made((x, y, number) => (number === 1 ? hills(x, y, 1) : 150 + 60 * Math.cos(y / 11))), 0)).toBeNull();
    expect(await acrossFold(...made(() => 180), 0)).toBeNull();
  });

  it("is none where the other page has words, or is of another spread", async () => {
    expect(await acrossFold(...made(hills, { letters: "木橋" }), 0)).toBeNull();
    expect(await acrossFold(...made(hills, { spread: 1 }), 0)).toBeNull();
  });
});
