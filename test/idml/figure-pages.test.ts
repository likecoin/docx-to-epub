import { describe, expect, it } from "vitest";
import { buildIdmlWith } from "../../src/idml/build.js";
import { lettersCovered } from "../../src/idml/capture.js";
import { cutFigurePages } from "../../src/idml/figure-pages.js";
import { readIdml } from "../../src/idml/read.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import type { PdfSource, Raster } from "../../src/tables/pdf.js";
import { LINES, TITLE } from "../helpers/make-book.js";
import { fakePdf, makeIdml, para, type ItemSpec } from "../helpers/make-idml.js";

const HEAD = "河邊的燈";
/** A book whose pages after the first two have the running head and a shape of this grey over so much of their height, `words` being also on the last. */
async function open(pages: number, { grey = 225, share = 0.4, words = "" } = {}) {
  const count = pages + 3;
  const story = (i: number): string => (i === 0 ? para("第一章　山谷", { style: "title", size: 20 }) + para(LINES[0]) : i === 1 ? para(LINES[1]) : i === count - 1 ? para(LINES[2]) + words : "");
  const isDrawn = (i: number): boolean => i > 1 && i < count - 1;
  const heads = (i: number): [number, number, string][] => [[40, 30, HEAD], [200, 585, String(i + 1)]];
  const items = Array.from({ length: count }, (_, page): ItemSpec[] => [
    ...(isDrawn(page) ? [] : [{ page, story: `s${page}`, box: [40, 60, 360, 540] } as ItemSpec]),
    { page, story: `h${page}`, box: [40, 15, 300, 40] }, { page, story: `f${page}`, box: [190, 570, 240, 595] },
  ]).flat();
  const stories = Object.fromEntries(Array.from({ length: count }, (_, i) => [...(isDrawn(i) ? [] : [[`s${i}`, story(i)]]), [`h${i}`, para(HEAD)], [`f${i}`, para(String(i + 1))]]).flat());
  const pdf = fakePdf(Array.from({ length: count }, (_, i) => [...heads(i), ...(i === 0 ? [[40, 80, "第一章　山谷"], [40, 110, LINES[0]]] : isDrawn(i) ? [] : [[40, 80, LINES[i === 1 ? 1 : 2]]]) as [number, number, string][]]));
  const render = async (number: number, scale: number): Promise<Raster> => {
    const [width, height] = [400 * scale, 600 * scale];
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    if (isDrawn(number - 1)) for (let at = 0; at < width * Math.round(height * share); at += 1) data.fill(grey, at * 4, at * 4 + 3);
    return { data, width, height };
  };
  Object.assign(pdf, { render, renderWithout: render } satisfies Partial<PdfSource>);
  const book = await readIdml({ idml: await makeIdml({ pages: count, styles: TITLE, stories, items }), pdf });
  const title = book.infos.find(({ text }) => text.startsWith("第一章"))!.index;
  return { book, pdf, title };
}
async function cut(pages: number, { taken = [] as number[], ...rest }: NonNullable<Parameters<typeof open>[1]> & { taken?: number[] } = {}) {
  const { book, pdf, title } = await open(pages, rest);
  return cutFigurePages(book, pdf, await nodeImageProcessor(), new Set([title]), new Set(taken), 4);
}

describe("pages that have nothing but a pale drawing", () => {
  it("go in whole where a book has three or more, and are told of", async () => {
    const { plates, alone, report } = await cut(3);
    expect(plates.map(({ page, isFull, words }) => [page, isFull, words])).toEqual([[2, true, []], [3, true, []], [4, true, []]]);
    expect(plates[0]!.image.href).toContain("005");
    expect(alone).toEqual([3, 4, 5]);
    expect(report).toMatchObject([{ level: "green", code: "figure-pages", pages: [3, 4, 5], detail: "PDF 第 3、4、5 頁" }]);
  });

  it("are in the report of the book they go in", async () => {
    const { book, pdf, title } = await open(3);
    const { report } = await buildIdmlWith({ book, pdf, meta: { title: "河邊的燈", author: "阿明", lang: "zh-Hant" }, structure: [{ index: title, role: "h1" }] }, await nodeImageProcessor());
    expect(report.find(({ code }) => code === "figure-pages")).toMatchObject({ level: "green", pages: [3, 4, 5] });
  });

  it("are left where there are two, be it with another that goes in already", async () => {
    expect((await cut(2)).plates).toEqual([]);
    expect((await cut(3, { taken: [3] })).plates).toEqual([]);
  });

  it("are no grounds that cover their paper, no dark pictures, and nothing small", async () => {
    for (const set of [{ share: 0.9 }, { grey: 40 }, { share: 0.05 }]) expect((await cut(3, set)).plates).toEqual([]);
  });
});

describe("a page with its letters covered", () => {
  it("has paper where they stand, and is otherwise as it was", () => {
    const page = { width: 100, height: 100, data: new Uint8ClampedArray(40000).fill(90) };
    const { data } = lettersCovered(page, [{ x: 20, y: 30 }], 10, 1);
    expect([data[(25 * 100 + 25) * 4], data[(60 * 100 + 25) * 4], page.data[(25 * 100 + 25) * 4]]).toEqual([255, 90, 90]);
  });
});
