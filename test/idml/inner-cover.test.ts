import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { buildIdmlWith, type IdmlBuildResult } from "../../src/idml/build.js";
import { readIdml } from "../../src/idml/read.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import sharp from "sharp";
import type { ImageProcessor } from "../../src/types.js";
import { PAGE, fakePdf, makeIdml, paintedRender, para } from "../helpers/make-idml.js";

const BODY = "晨霧籠罩山谷，牧人趕着羊群走過木橋，村口的老榕樹下，孩子圍坐聽故事。";
const LINE = "木橋那邊的人";

/** A hill under a sun, as light as it is drawn at a point of the page, with a line where that is wanted. */
const hill = (hasLine: boolean) => (x: number, y: number): number =>
  hasLine && y > 490 && y < 502 && x > 60 && x < 130 && x % 10 < 6 ? 10 : y > 70 && y < 130 && x > 60 && x < 330 && x % 40 < 24 ? 20 : y > 380 + 60 * Math.sin(x / 60) ? 80 : Math.hypot(x - 280, y - 240) < 50 ? 250 : 170;
const night = (x: number, y: number): number => (x % 130 < 50 ? 30 : 120) + (y > 300 ? 90 : 0);

type Look = (x: number, y: number) => number;
async function picture(look: Look, tint = [1, 0.85, 0.6]): Promise<Uint8Array> {
  const data = Buffer.alloc(PAGE.width * PAGE.height * 3);
  for (let i = 0; i < PAGE.width * PAGE.height; i += 1) tint.forEach((share, c) => data.writeUInt8(Math.round(look(i % PAGE.width, Math.floor(i / PAGE.width)) * share), i * 3 + c));
  return new Uint8Array(await sharp(data, { raw: { width: PAGE.width, height: PAGE.height, channels: 3 } }).jpeg({ quality: 95 }).toBuffer());
}

/** A book that begins with a page that looks like `look`, on which a line may be printed. */
async function build(look: Look, cover: Look | null, { line = "", change = (own: ImageProcessor): ImageProcessor => own } = {}): Promise<{ built: IdmlBuildResult; text: string; images: number; codes: string[] }> {
  const pdf = fakePdf([line ? [[60, 500, line]] : [], [[40, 80, "第一章　山谷"], [40, 110, BODY]], [[40, 80, BODY]]], { images: { 1: [{ box: [0, 0, 400, 600], size: [1200, 1800] }] } });
  const plain = pdf.render.bind(pdf);
  const painted = paintedRender(() => [0, 0, 0]);
  pdf.render = async (number, scale) => {
    if (number !== 1) return plain(number, scale);
    const raster = await painted(number, scale);
    for (let i = 0; i < raster.data.length / 4; i += 1) raster.data.fill(look((i % raster.width) / scale, Math.floor(i / raster.width) / scale), i * 4, i * 4 + 3);
    return raster;
  };
  pdf.renderWithout = pdf.render;
  const idml = await makeIdml({
    pages: 3, stories: { body: para("第一章　山谷", { size: 20 }) + para(BODY) + para(BODY), ...(line && { line: para(line) }) },
    items: [{ page: 0, box: [0, 0, 400, 600], file: "front.psd" }, ...(line ? [{ page: 0, box: [50, 485, 360, 515] as [number, number, number, number], story: "line" }] : []), { page: 1, id: "a", next: "b", story: "body", box: [40, 60, 360, 140] }, { page: 2, id: "b", previous: "a", story: "body", box: [40, 60, 360, 540] }],
  });
  const book = await readIdml({ idml, pdf });
  const structure = book.infos.flatMap(({ index, text }) => (text.startsWith("第一章") ? [{ index, role: "h1" as const }] : []));
  const built = await buildIdmlWith({ book, pdf, meta: { title: "測試書", author: "某某人" }, structure, ...(cover && { cover: { data: await picture(cover), mime: "image/jpeg" } }) } as Parameters<typeof buildIdmlWith>[0], change(await nodeImageProcessor()));
  const zip = await JSZip.loadAsync(built.epub);
  const files = Object.keys(zip.files).filter((path) => /chapter_\d+\.xhtml$/.test(path)).sort();
  const text = (await Promise.all(files.map((path) => zip.file(path)!.async("string")))).join("");
  return { built, text, images: text.match(/<img/g)?.length ?? 0, codes: built.report.map(({ code }) => code) };
}
const find = ({ report }: IdmlBuildResult, code: string): IdmlBuildResult["report"][number] | undefined => report.find((one) => one.code === code);

describe("the cover once more within a book", () => {
  it("is left out where the cover given is of the same design, in whatever colours", async () => {
    const { built, text, images, codes } = await build(hill(false), hill(false));
    expect(images).toBe(0);
    expect(text).toContain("第一章");
    expect(find(built, "inner-cover-dropped")).toMatchObject({ level: "green", pages: [1] });
    for (const code of ["inner-cover-kept", "pictures-skipped", "conservation-failed"]) expect(codes).not.toContain(code);
  });

  it("takes its words along where the cover says them, and stays as a picture where it does not", async () => {
    const said = await build(hill(true), hill(true), { line: LINE });
    expect(said.text).not.toContain(LINE);
    expect(find(said.built, "inner-cover-dropped")).toMatchObject({ detail: LINE });
    expect(said.codes).not.toContain("conservation-failed");
    const unsaid = await build(hill(true), hill(false), { line: LINE });
    expect(unsaid.images).toBe(1);
    expect(find(unsaid.built, "inner-cover-kept")).toMatchObject({ level: "yellow", pages: [1], detail: LINE });
    expect(unsaid.codes).not.toContain("conservation-failed");
  });

  it("stays where the cover is another, cannot be looked at, or is not there", async () => {
    for (const made of [await build(hill(false), night), await build(hill(false), null), await build(hill(false), hill(false), { change: ({ pixels: _, ...own }) => own })]) {
      expect(made.images).toBe(1);
      expect(find(made.built, "inner-cover-kept")).toMatchObject({ level: "yellow", pages: [1] });
      expect(made.codes).not.toContain("inner-cover-dropped");
    }
  });

  it("is no page with but a sign on it, whatever the cover", async () => {
    const sign: Look = (x, y) => (Math.hypot(x - 200, y - 500) < 12 ? 120 : 236);
    for (const cover of [hill(false), null]) {
      const { codes } = await build(sign, cover);
      expect(codes).not.toContain("inner-cover-dropped");
      expect(codes).not.toContain("inner-cover-kept");
    }
  });
});
