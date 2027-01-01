import { describe, expect, it } from "vitest";
import { buildIdmlWith } from "../../src/idml/build.js";
import { readIdml, type IdmlBook } from "../../src/idml/read.js";
import { textOf } from "../../src/idml/stories.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import type { PdfSource } from "../../src/tables/pdf.js";
import { PAGE, fakePdf, makeIdml, paintedRender, para, type ItemSpec } from "../helpers/make-idml.js";

const SIGNS = "晨霧籠罩山谷牧人趕着羊群走過木橋孩子圍坐聽故事";
/** Words that say nothing twice, so many letters long. */
const words = (count: number, from = 0x4e00): string => Array.from({ length: count }, (_, i) => String.fromCharCode(from + i * 3)).join("");
const TEXT = `${SIGNS}。`;
const PAPER = 220;

interface Spec { text: string; size: number; box: ItemSpec["box"]; /** How much darker than the paper its letters are printed. */ ink: number; lineChars?: number }
/** One page with each text in a frame of its own, filled line by line, and a second with the running text. */
async function make(specs: Spec[], { isLayered = true }: { isLayered?: boolean } = {}): Promise<IdmlBook> {
  return (await open(specs, isLayered)).book;
}
async function open(specs: Spec[], isLayered = true): Promise<{ book: IdmlBook; pdf: PdfSource }> {
  const lines = specs.flatMap(({ text, size, box: [x0, y0, x1, y1], ink }) => {
    const across = Math.floor((x1 - x0) / size);
    return Array.from({ length: Math.min(Math.ceil(text.length / across), Math.floor((y1 - y0) / (size * 1.2))) }, (_, i) => ({ x: x0, y: y0 + size + i * size * 1.2, text: text.slice(i * across, (i + 1) * across), size, ink }));
  });
  const pdf = fakePdf([lines.map(({ x, y, text, size }) => [x, y, text, (text.length * size) / 10]), [[40, 100, TEXT]]]);
  const draw = (hasText: boolean) => (number: number, scale: number) => paintedRender((px, py) => {
    const [x, y] = [px / scale, py / scale];
    const own = hasText && number === 1 ? lines.filter((one) => y <= one.y && y > one.y - one.size && x >= one.x && x < one.x + one.text.length * one.size) : [];
    return own.length ? Array(3).fill(PAPER - Math.max(...own.map(({ ink }) => ink))) as number[] : [PAPER, PAPER, PAPER];
  })(number, scale);
  pdf.render = draw(true);
  if (isLayered) pdf.renderWithout = draw(false);
  else delete pdf.renderWithout;
  const book = await readIdml({
    idml: await makeIdml({
      pages: 2, stories: { ...Object.fromEntries(specs.map(({ text, size }, i) => [`s${i}`, para(text, { size })])), body: para(TEXT) },
      items: [...specs.map(({ box }, i): ItemSpec => ({ page: 0, story: `s${i}`, box })), { page: 1, story: "body", box: [40, 60, 360, 540] }],
    }),
    pdf,
  });
  return { book, pdf };
}
const said = (book: IdmlBook): string[] => book.paragraphs.map(textOf).filter(Boolean);
const told = (book: IdmlBook, code: string) => book.report.find((one) => one.code === code);

const WHOLE: ItemSpec["box"] = [0, -10, PAGE.width + 10, PAGE.height + 10];
const ground = (ink: number, box = WHOLE): Spec => ({ text: words(3000), size: 11, box, ink });
const TITLE: Spec = { text: "福音信仰篇", size: 36, box: [150, 260, 390, 310], ink: 130 };

describe("text printed as a pattern", () => {
  it("is left out and told of with its letters and page, where it is faint and runs off every side of its page", async () => {
    const book = await make([ground(40), TITLE]);
    expect(said(book)).toEqual([TITLE.text, TEXT]);
    expect(book.leftOut).toContainEqual(expect.objectContaining({ reason: "pattern", text: words(3000) }));
    expect(told(book, "pattern-left-out")).toMatchObject({ level: "yellow", pages: [1], message: expect.stringContaining("3000 字") as string });
    expect(told(book, "pattern-unsure")).toBeUndefined();
  });

  it("is so where it is too small to read, with its faint names", async () => {
    const name: Spec = { text: "祈禱可以得到朋友嗎", size: 8, box: [40, 40, 300, 52], ink: 30 };
    const title: Spec = { text: "青年疑難手冊問答", size: 14, box: [40, 400, 300, 420], ink: 170 };
    const book = await make([name, { text: words(900), size: 4, box: [40, 60, 200, 200], ink: 30 }, title]);
    expect(said(book)).toEqual([title.text, TEXT]);
    expect(told(book, "pattern-left-out")).toMatchObject({ message: expect.stringContaining("909 字") as string });
  });

  it("stays where it is small but as dark as text, as an imprint or a note is, and is not told of", async () => {
    const small: Spec = { text: words(900), size: 4, box: [40, 60, 200, 200], ink: 200 };
    const book = await make([small]);
    expect(said(book)).toEqual([small.text, TEXT]);
    expect(book.report.filter(({ code }) => code.startsWith("pattern"))).toEqual([]);
  });

  it("stays where it is faint but neither small nor all over its page", async () => {
    const pale: Spec = { text: words(600), size: 10, box: [40, 60, 360, 540], ink: 40 };
    expect(said(await make([pale]))).toEqual([pale.text, TEXT]);
  });

  it("stays but is told of where it is as faint and a little larger, or of fewer letters", async () => {
    for (const near of [{ text: words(900), size: 6, box: [40, 60, 300, 300], ink: 30 }, { text: words(150), size: 4, box: [40, 60, 200, 200], ink: 30 }] as Spec[]) {
      const book = await make([near]);
      expect(said(book)).toEqual([near.text, TEXT]);
      expect(told(book, "pattern-unsure")).toMatchObject({ level: "yellow", pages: [1] });
      expect((await make([{ ...near, ink: 200 }])).report.filter(({ code }) => code.startsWith("pattern"))).toEqual([]);
    }
  });

  it("stays where there are but a few small faint letters", async () => {
    const few: Spec = { text: words(60), size: 4, box: [40, 60, 200, 200], ink: 30 };
    expect(said(await make([few]))).toEqual([few.text, TEXT]);
  });

  it("stays and is told of, where it is all over its page but dark, or how dark it is cannot be told", async () => {
    for (const book of [await make([ground(200)]), await make([ground(40)], { isLayered: false })]) {
      expect(said(book)[0]!.slice(0, 20)).toBe(words(20));
      expect(told(book, "pattern-unsure")).toMatchObject({ level: "yellow", pages: [1] });
      expect(told(book, "pattern-left-out")).toBeUndefined();
    }
  });

  it("makes the page before the first chapter a title page, kept whole, whatever its title is drawn as", async () => {
    const title: Spec = { text: "青年疑難手冊問答", size: 14, box: [40, 400, 300, 420], ink: 170 };
    const { book, pdf } = await open([{ text: words(900), size: 4, box: [40, 60, 200, 200], ink: 30 }, title]);
    const at = book.paragraphs.findIndex((one) => textOf(one) === TEXT);
    const { report, leftOut } = await buildIdmlWith({ book, pdf, meta: { title: "海邊的燈塔", author: "周遠" }, structure: [{ index: at, role: "heading", level: 1 }] }, await nodeImageProcessor());
    expect(report.find(({ code }) => code === "title-pages")).toMatchObject({ pages: [1] });
    expect(leftOut).toContainEqual(expect.objectContaining({ reason: "in-picture", text: title.text }));
    expect(report.filter(({ code }) => code === "title-page-unfound" || code.startsWith("text-"))).toEqual([]);
  });
});
