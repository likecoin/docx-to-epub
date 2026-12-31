import { expect, it } from "vitest";
import { buildIdmlWith } from "../../src/idml/build.js";
import { readIdml } from "../../src/idml/read.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import type { PdfSource } from "../../src/tables/pdf.js";
import { chapter, LINES, TITLE } from "../helpers/make-book.js";
import { fakePdf, makeIdml, paintedRender, PAGE } from "../helpers/make-idml.js";
const PAGES = [chapter("第一章　晨霧", ...LINES), chapter("第二章　榕樹", ...LINES), chapter("第三章　鐘聲", ...LINES)];
it("is told of when the EPUB is made, for a picture of the file that may lie on its side", async () => {
  const own = fakePdf(PAGES.map(({ print }) => print));
  const pdf: PdfSource = { ...own,
    page: async (n) => { const page = await own.page(n); return { ...page, items: [...page.items, ...(n > 1 ? [] : [..."高度米坡面水位"]).map((str, i) => ({ str, transform: [0, 10, -10, 0, 200, PAGE.height - 350 - i * 10], width: 10, height: 10 }))] as typeof page.items }; },
    render: (n, scale) => paintedRender((x) => (x / scale < 250 ? [40, 40, 40] : [250, 250, 250]))(n, scale) };
  const idml = await makeIdml({ pages: 3, stories: Object.fromEntries(PAGES.map(({ story }, i) => [`s${i}`, story])), styles: TITLE, items: [...PAGES.map((_, page) => ({ page, box: [40, 60, 360, 240] as [number, number, number, number], story: `s${page}` })), { page: 0, box: [100, 280, 300, 560], file: "a.ai", id: "a" }] });
  const book = await readIdml({ idml, pdf });
  // As one with names on it is, which is cut out with them.
  book.pictures.set("a", { ...book.layout.graphics.find(({ id }) => id === "a")!, hasNames: true });
  const { report, counts } = await buildIdmlWith({ book, pdf, meta: { title: "書", author: "甲" } as never }, await nodeImageProcessor());
  expect(counts.pictures).toBe(1);
  expect(report.map(({ code }) => code)).toContain("picture-lying");
});
