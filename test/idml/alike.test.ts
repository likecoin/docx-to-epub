import { describe, expect, it } from "vitest";
import { agreed, alikeOn, firstLike, likeJudged } from "../../src/idml/alike.js";
import { buildIdmlWith, type IdmlBuildResult } from "../../src/idml/build.js";
import { pageCandidates, pagesToJudge, type PageCandidates } from "../../src/idml/candidates.js";
import { pageToJudge } from "../../src/idml/index.js";
import type { JudgedPage } from "../../src/idml/plates.js";
import { readIdml, type IdmlBook } from "../../src/idml/read.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import type { Box } from "../../src/idml/types.js";
import type { PictureJudgement } from "../../src/rules/index.js";
import type { PdfSource } from "../../src/tables/pdf.js";
import { fakePdf, makeIdml, paintedRender, para, type ItemSpec } from "../helpers/make-idml.js";

const meta = { title: "測試書", author: "作者" } as Parameters<typeof buildIdmlWith>[0]["meta"];
const LINE = "晨霧籠罩山谷，牧人趕着羊群慢慢走過村口的老木橋，孩子圍坐在樹下聽老人說故事，黃昏時分傳來悠長的鐘聲。";
const NAMES = ["山谷", "鐘聲", "木橋", "榕樹"];

/** Four chapters, each opening on a page of its own with a picture only the PDF has; `shade` paints that of each page. */
async function make({ isOpener = true, shade = () => 120, hasPart = false, box = [50, 300, 350, 500] }: { box?: [number, number, number, number]; isOpener?: boolean; shade?: (number: number) => number; hasPart?: boolean } = {}): Promise<{ book: IdmlBook; pdf: PdfSource }> {
  const title = (i: number): string => `第${"一二三四"[i]}章　${NAMES[i]}`;
  const items = Array.from({ length: 8 }, (_, page): ItemSpec => ({ page, box: [40, 60, 360, 540], story: `s${page}` }));
  const body = (i: number): string => `${NAMES[i]}的故事。${LINE}`;
  const stories = Object.fromEntries(NAMES.flatMap((_, i) => [
    [`s${2 * i}`, para(title(i), { style: "title", size: 20 }) + (isOpener ? "" : para(body(i)))],
    [`s${2 * i + 1}`, para(`${body(i)}${LINE}`)],
  ]));
  const idml = await makeIdml({ pages: 8, styles: `<ParagraphStyle Self="ParagraphStyle/title" Name="title" PointSize="20"/>`, stories, items });
  const print = NAMES.flatMap((_, i): [number, number, string][][] => [[[40, 80, title(i)], ...(isOpener ? [] : [[40, 110, body(i)] as [number, number, string]])], [[40, 80, `${body(i)}${LINE}`]]]);
  const pdf = fakePdf(print, { images: Object.fromEntries([1, 3, 5, 7].map((number) => [number, [{ box: hasPart ? [0, 0, 400, 600] : box, size: [1200, 800] }]])) });
  if (hasPart) {
    const own = pdf.pictures!.bind(pdf);
    pdf.pictures = async (number) => ({ ...(await own(number)), drawings: number % 2 ? [[100, 150, 250, 250]] : [] });
  }
  const painted = async (number: number, scale: number): ReturnType<PdfSource["render"]> => {
    const [width, height] = [Math.round(400 * scale), Math.round(600 * scale)];
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    // The same ground on every page, and a corner that may differ.
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.fill(x < 100 * scale && y < 340 * scale ? shade(number) : 60 + (x % 90), (y * width + x) * 4, (y * width + x) * 4 + 3);
    return { data, width, height };
  };
  pdf.render = painted;
  pdf.renderWithout = painted;
  return { book: await readIdml({ idml, pdf }), pdf };
}

const say = ({ candidates }: PageCandidates, kept: boolean | string): unknown => {
  const ids = candidates.filter(({ kind }) => kind !== "text").map(({ id }) => id);
  return { pictures: kept ? ids.map((id) => ({ parts: [id], kind: kept === true ? "plate" : kept, caption: [], words: [] })) : [], decoration: kept ? [] : ids, unsure: [] };
};

/** A mark at the top left, as small as may be told of by itself. */
const MARK: Box = { x0: 0, y0: 0, x1: 120, y1: 130 };
/** A page with one picture on it, and what a model says of that. */
const pageWith = (number: number, kept: boolean | string, box: Box = { x0: 50, y0: 100, x1: 350, y1: 300 }, more: Partial<PageCandidates["candidates"][number]> = {}): JudgedPage => {
  const own = { number, trim: { x0: 0, y0: 0, x1: 400, y1: 600 }, candidates: [{ id: "P1", kind: "picture", box, share: ((box.x1 - box.x0) * (box.y1 - box.y0)) / 240000, repeats: 0, text: "", paragraphs: [], isTaken: false, ...more }] } as PageCandidates;
  return { page: own, reply: say(own, kept) };
};

async function build({ book, pdf }: { book: IdmlBook; pdf: PdfSource }, kept: Record<number, boolean | string>, onProgress?: Parameters<typeof buildIdmlWith>[0]["onProgress"]): Promise<IdmlBuildResult> {
  const judged: JudgedPage[] = [];
  for (const [number, isKept] of Object.entries(kept)) {
    const page = await pageCandidates(book, pdf, Number(number));
    judged.push({ page, reply: say(page, isKept) });
  }
  return buildIdmlWith({ book, pdf, meta, judged, onProgress, structure: book.infos.flatMap(({ index, text }) => (/^第.章/.test(text) ? [{ index, role: "h1" as const }] : [])) }, await nodeImageProcessor());
}
const find = (built: IdmlBuildResult, code: string) => built.report.find((one) => one.code === code);

describe("a picture shown on several pages", () => {
  it("is judged once, and the reply does for them all", async () => {
    const made = await make();
    expect(pagesToJudge(made.book)).toEqual([1, 3, 5, 7]);
    const asked = await Promise.all([1, 3, 5, 7].map((number) => pageToJudge({ ...made, number, images: { toSrgbJpeg: async () => ({ data: new Uint8Array() }) } as never })));
    expect(asked.map((one) => one !== null)).toEqual([true, false, false, false]);
    expect((await build(made, { 1: true })).counts).toMatchObject({ pictures: 4 });
    const none = await build(made, { 1: false });
    expect(none.counts).toMatchObject({ pictures: 0 });
    expect(find(none, "pictures-decoration")).toMatchObject({ message: expect.stringContaining("有 1 個"), detail: expect.stringContaining("PDF 第 1、3、5、7 頁：同一幅圖"), pages: [1, 3, 5, 7] });
  });

  it("is counted on all of them in the progress, whose total stays the same", async () => {
    const told: { done?: number; total?: number }[] = [];
    await build(await make(), { 1: true }, (one) => { if (one.stage === "cut-plates") told.push(one); });
    expect([...new Set(told.map(({ total }) => total))]).toEqual([4]);
    expect(told.map(({ done }) => done)).toEqual([...told.map(({ done }) => done)].sort((a, b) => a! - b!));
    expect(told.at(-1)!.done).toBe(4);
  });

  it("is kept everywhere at the openings of chapters when one reply keeps it", async () => {
    for (const kept of [{ 1: true, 3: true, 5: false, 7: true }, { 1: false, 3: false, 5: true, 7: false }]) {
      const built = await build(await make(), kept);
      expect(built.counts).toMatchObject({ pictures: 4 });
      expect(find(built, "pictures-decoration")).toBeUndefined();
      expect(find(built, "pictures-alike")).toMatchObject({ level: "yellow", pages: [1, 3, 5, 7] });
    }
  });

  it("is on no page where it is a small mark in one place, whatever a model calls it, once a reply does not keep it", async () => {
    for (const kept of [{ 1: "logo", 3: "photo", 5: false, 7: "plate" }, { 1: false, 3: "photo", 5: false, 7: false }]) {
      const built = await build(await make({ box: [0, 440, 120, 570] }), kept);
      expect(built.counts).toMatchObject({ pictures: 0 });
      expect(find(built, "pictures-alike")).toMatchObject({ level: "yellow", pages: [1, 3, 5, 7] });
    }
    // All may well keep a code to scan.
    expect((await build(await make({ box: [0, 440, 120, 570] }), { 1: "logo", 3: "photo", 5: "logo", 7: "plate" })).counts).toMatchObject({ pictures: 4 });
  });

  it("is told of in green where it is a small mark that the other pages have for an ornament, though a model was asked about one of them", async () => {
    const one = async (isOpener: boolean) => {
      const made = await make({ box: [0, 440, 120, 570], isOpener });
      made.pdf.render = made.pdf.renderWithout = paint;
      return build(made, { 1: "logo" });
    };
    // In two colours, as a photo would be kept.
    const paint = paintedRender((x) => (x < 60 ? [90, 90, 90] : [200, 200, 200]));
    // At the opening of a chapter it may well belong there.
    expect(find(await one(true), "pictures-repeated")).toMatchObject({ level: "yellow", pages: [1] });
    const known = await one(false);
    expect(known.counts).toMatchObject({ pictures: 0 });
    expect(find(known, "repeated-decoration")).toMatchObject({ level: "green", message: "有 1 個圖案在其他頁的同一位置重複出現，並已當作裝飾，所以沒有放入 EPUB", pages: [1] });
    expect(find(known, "pictures-repeated")).toBeUndefined();
  });

  it("is no mark where it is large, on few pages, or in another place on one, but is at the outer side of each", async () => {
    const { pdf } = await make();
    const at = (x0: number, y0: number): Box => ({ x0, y0, x1: x0 + 120, y1: y0 + 130 });
    const isKept = async (boxes: Box[]) => (await agreed(pdf, boxes.map((box, i) => pageWith(2 * i + 1, i ? "logo" : false, box)), [], () => true)).differing.map((one) => one.isKept);
    const low = at(0, 400);
    expect(await isKept([low, low, low, low])).toEqual([false]);
    expect(await isKept([low, low, low])).toEqual([true]);
    expect(await isKept([low, low, low, at(0, 440)])).toEqual([true]);
    expect(await isKept(Array.from({ length: 4 }, () => ({ x0: 0, y0: 400, x1: 300, y1: 550 })))).toEqual([true]);
    // The squares of the page are painted alike 90 points on.
    const [left, right] = [at(5, 400), at(275, 400)];
    expect(await isKept([left, right, left, right])).toEqual([false]);
  });

  it("is a mark by what is said of it where print has more over it, unless that is of another file", async () => {
    const { pdf } = await make({ shade: (number) => (number > 4 ? 200 : 120) });
    const isKept = async (file?: string) => {
      const pages = [1, 2, 3, 4, 5, 6, 7, 8].map((number) => pageWith(number, number > 1, MARK, (file && { source: { file: number > 4 ? file : "a", crop: [0, 0, 1, 1] } }) as Parameters<typeof pageWith>[3]));
      return (await agreed(pdf, pages, [], () => true)).judged.map(({ reply }) => (reply as { pictures: unknown[] }).pictures.length);
    };
    for (const file of ["a", undefined]) expect(await isKept(file)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(await isKept("b")).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    // On two pages each, they may well be two pictures.
    const two = [3, 4, 5, 6].map((number) => pageWith(number, number < 6, MARK));
    expect((await agreed(pdf, two, [], () => true)).judged.map(({ reply }) => (reply as { pictures: unknown[] }).pictures.length)).toEqual([1, 1, 1, 1]);
  });

  it("takes what is drawn beside a mark with it", async () => {
    const { pdf } = await make();
    // The other part, at `box`, of what page 1 keeps, beside the mark that three more keep and one does not.
    const left = async (box: Box, kind: string, isRepeated = false) => {
      const pages = [1, 3, 5, 7, 9].map((number) => {
        const { page } = pageWith(number, false, { x0: 0, y0: 400, x1: 120, y1: 530 });
        const all = number === 1 || isRepeated ? { ...page, candidates: [{ ...page.candidates[0]!, id: "P2", box }, ...page.candidates] } : page;
        return { page: all, reply: number === 9 && !isRepeated ? say(all, false) : { pictures: [{ parts: number === 9 ? ["P2"] : all.candidates.map(({ id }) => id), kind, caption: [], words: [] }], decoration: number === 9 ? ["P1"] : [], unsure: [] } };
      });
      return ((await agreed(pdf, pages, [], () => true)).judged[0]!.reply as { pictures: { parts: string[] }[] }).pictures.flatMap(({ parts }) => parts);
    };
    for (const kind of ["logo", "plate", "photo"]) {
      expect(await left({ x0: 0, y0: 535, x1: 90, y1: 545 }, kind)).toEqual([]);
      // Not one further off, a larger picture, nor one on other pages too, which goes by what is said of it there.
      expect(await left({ x0: 200, y0: 100, x1: 300, y1: 200 }, kind)).toEqual(["P2"]);
      expect(await left({ x0: 0, y0: 100, x1: 100, y1: 200 }, kind)).toEqual(["P2"]);
      expect(await left({ x0: 122, y0: 350, x1: 400, y1: 600 }, kind)).toEqual(["P2"]);
      expect(await left({ x0: 122, y0: 400, x1: 242, y1: 530 }, kind, true)).toEqual(["P2"]);
    }
  });

  it("is not kept by as many as do not on pages few of which were asked about", async () => {
    const { pdf } = await make();
    const isKept = async (like: number[]) => (await agreed(pdf, [pageWith(1, true), pageWith(3, false)], like.map((number) => pageWith(number, true)), () => false)).differing.map((one) => one.isKept);
    expect(await isKept([5, 7])).toEqual([true]);
    expect(await isKept([5, 7, 9])).toEqual([false]);
  });

  it("goes by most replies elsewhere, and stays when they are even", async () => {
    const made = await make({ isOpener: false });
    expect((await build(made, { 1: true, 3: false, 5: false, 7: false })).counts).toMatchObject({ pictures: 0 });
    expect((await build(made, { 1: true, 3: false, 5: false, 7: true })).counts).toMatchObject({ pictures: 4 });
  });

  it("has the same part of it kept on all pages", async () => {
    const made = await make({ hasPart: true });
    const page = await pageCandidates(made.book, made.pdf, 1);
    const [whole, part] = page.candidates.filter(({ kind }) => kind !== "text").sort((a, b) => b.share - a.share);
    const reply = { pictures: [{ parts: [part!.id], kind: "plate", caption: [], words: [] }], decoration: [whole!.id], unsure: [] };
    const like = await likeJudged(made.book, made.pdf, [{ page, reply }]);
    expect(like.map(({ page: { number } }) => number)).toEqual([3, 5, 7]);
    for (const one of like) expect(one.reply).toEqual(reply);
  });

  it("goes by the replies of pages that were asked about alone", async () => {
    const { pdf } = await make();
    const { differing } = await agreed(pdf, [pageWith(1, true), pageWith(3, false), pageWith(5, false)], [pageWith(7, true)], () => false);
    expect(differing.map(({ isKept }) => isKept)).toEqual([false]);
  });

  it("is another where a part of it differs", async () => {
    const { book, pdf } = await make({ shade: (number) => number * 30 });
    expect(await firstLike(book, pdf, 3)).toBeNull();
    expect(await alikeOn(pdf, await Promise.all([1, 3, 5, 7].map((number) => pageCandidates(book, pdf, number))))).toEqual([]);
  });
});
