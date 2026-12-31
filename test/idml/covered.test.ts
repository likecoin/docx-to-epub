import { describe, expect, it } from "vitest";
import { isInside } from "../../src/idml/covered.js";
import { readIdml, type IdmlBook } from "../../src/idml/read.js";
import { textOf } from "../../src/idml/stories.js";
import type { PdfCover } from "../../src/tables/pdf.js";
import { fakePdf, makeIdml, PAGE, para, type ItemSpec } from "../helpers/make-idml.js";

const TEXT = "晨霧籠罩山谷，牧人趕着羊群走過木橋。";
const OLD = "舊版的河流資料";
const NEW = "新版的燈塔資料";
const COUNT = (text: string): number => text.replace(/[，。]/g, "").length;

const rect = ([x0, y0, x1, y1]: number[]): Pick<PdfCover, "outlines" | "box"> => {
  const [bottom, top] = [PAGE.height - y1!, PAGE.height - y0!];
  return { outlines: [[x0!, bottom, x1!, bottom, x1!, top, x0!, top]], box: [x0!, bottom, x1!, top] };
};
type Said = [text: string, x: number, y: number];
/** One page, with `texts` drawn in turn; `cover` is drawn after so many letters, as the PDF has it, and `shapes` are what the file has. */
async function make(texts: Said[], cover: { box: number[]; under: number } | null, shapes: Partial<ItemSpec>[] = cover ? [{ box: cover.box as ItemSpec["box"] }] : [], count = texts.reduce((sum, [text]) => sum + COUNT(text), 0)): Promise<IdmlBook> {
  const pdf = fakePdf([texts.map(([text, x, y]) => [x, y, text])]);
  const { pictures } = pdf;
  pdf.pictures = async (number) => ({ ...(await pictures!(number)), letters: count, hides: [], ...(cover && { covers: [{ under: cover.under, isEvenOdd: false, ...rect(cover.box) }] }) });
  return readIdml({
    idml: await makeIdml({
      pages: 1, stories: Object.fromEntries(texts.map(([text], i) => [`s${i}`, para(text)])),
      graphic: '<Graphic><Color Self="Color/Grey" Space="CMYK" ColorValue="0 0 0 20"/><Color Self="Color/Paper" Space="CMYK" ColorValue="0 0 0 0"/></Graphic>',
      items: [...texts.map(([, x, y], i): ItemSpec => ({ page: 0, story: `s${i}`, box: [x, y - 10, 380, y + 10] })), ...shapes.map((one): ItemSpec => ({ page: 0, box: [0, 0, 9, 9], drawn: 'FillColor="Color/Grey"', ...one }))],
    }),
    pdf,
  });
}
const said = (book: IdmlBook): string[] => book.paragraphs.map(textOf).filter(Boolean);
const told = (book: IdmlBook, code: string) => book.report.find((one) => one.code === code);
const BOX = [30, 180, 390, 220];
const BASE: Said[] = [[TEXT, 40, 100], [OLD, 40, 200]];
const UNDER = COUNT(TEXT) + COUNT(OLD);

describe("text under a shape", () => {
  it("is left out and told of with its page, where a solid shape is over all of it", async () => {
    const book = await make([...BASE, [NEW, 40, 210]], { box: BOX, under: UNDER });
    expect(said(book)).toEqual([TEXT, NEW]);
    expect(book.leftOut).toContainEqual(expect.objectContaining({ reason: "covered", text: OLD }));
    expect(told(book, "covered-left-out")).toMatchObject({ level: "yellow", pages: [1], detail: `PDF 第 1 頁「${OLD}」` });
  });

  it("is so under the white of the paper too", async () => {
    expect(said(await make(BASE, { box: BOX, under: UNDER }, [{ box: BOX as ItemSpec["box"], drawn: 'FillColor="Color/Paper"' }]))).toEqual([TEXT]);
  });

  it("stays where the shape is its ground, drawn before it", async () => {
    const book = await make(BASE, { box: BOX, under: COUNT(TEXT) });
    expect(said(book)).toEqual([TEXT, OLD]);
    expect(book.report.filter(({ code }) => code.startsWith("covered"))).toEqual([]);
  });

  it("stays, and is told of, where the shape prints over other inks, is not in the file, or leaves some in sight", async () => {
    const cover = { box: BOX, under: UNDER };
    const some = { box: [30, 180, 90, 220], under: UNDER };
    for (const book of [await make(BASE, cover, [{ box: BOX as ItemSpec["box"], drawn: 'FillColor="Color/Grey" OverprintFill="true"' }]), await make(BASE, cover, []), await make(BASE, some)]) {
      expect(said(book)).toEqual([TEXT, OLD]);
      expect(told(book, "covered-unsure")).toMatchObject({ level: "yellow", pages: [1], detail: `PDF 第 1 頁「${OLD}」` });
      expect(told(book, "covered-left-out")).toBeUndefined();
    }
  });

  it("stays where the two ways of counting letters differ", async () => {
    expect(said(await make(BASE, { box: BOX, under: UNDER }, undefined, UNDER + 1))).toEqual([TEXT, OLD]);
  });

  it("stays as often as print shows the same words", async () => {
    // Drawn over at the same spot, print has the two as one.
    for (const y of [200, 212]) expect(said(await make([...BASE, [OLD, 40, y]], { box: BOX, under: UNDER }))).toEqual([TEXT, OLD]);
    expect(said(await make([[TEXT, 40, 100], ["河流", 40, 200], ["河流", 40, 210]], { box: BOX, under: COUNT(TEXT) + 2 }))).toEqual([TEXT, "河流"]);
  });
});

describe("isInside", () => {
  const ring = { under: 1, box: [0, 0, 9, 9], outlines: [[0, 0, 9, 0, 9, 9, 0, 9], [3, 3, 6, 3, 6, 6, 3, 6]] };
  it("goes by how a shape is filled", () => {
    expect([isInside({ ...ring, isEvenOdd: true }, 1, 1), isInside({ ...ring, isEvenOdd: true }, 4, 4), isInside({ ...ring, isEvenOdd: false }, 4, 4), isInside({ ...ring, isEvenOdd: false }, 12, 4)]).toEqual([true, false, true, false]);
  });
});
