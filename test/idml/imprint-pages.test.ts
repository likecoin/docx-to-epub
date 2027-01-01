import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { buildIdmlWith } from "../../src/idml/build.js";
import { readIdml } from "../../src/idml/read.js";
import { textOf } from "../../src/idml/stories.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import { fakePdf, makeIdml, para, type BookSpec } from "../helpers/make-idml.js";

const meta = { title: "山谷的鐘聲", author: "甲乙" } as Parameters<typeof buildIdmlWith>[0]["meta"];
const LINE = "晨霧籠罩山谷，牧人趕着羊群走過木橋，遠處傳來鐘聲。";
const IMPRINT = ["作　者　甲乙", "出　版　某某出版社", "出版日期　二〇二五年一月", "國際書號　ISBN 978-0-00-000000-0", "版權所有　翻印必究"];
const unseen = (text: string): string => `</CharacterStyleRange><CharacterStyleRange AppliedCharacterStyle="CharacterStyle/$ID/[No character style]" FillColor="Swatch/None"><Content>${text}</Content></CharacterStyleRange><CharacterStyleRange AppliedCharacterStyle="CharacterStyle/$ID/[No character style]">`;

interface Piece {
  page: number;
  lines: string[];
  /** What print has of it, all its lines unless given. */
  seen?: string[];
  x?: number;
  y?: number;
}

async function book(pages: number, pieces: Piece[], outside: string[] = []) {
  const spec: BookSpec = { pages, stories: {}, items: [] };
  const print: [number, number, string][][] = Array.from({ length: pages }, () => []);
  pieces.forEach(({ page, lines, seen = lines, x = 40, y = 100 }, i) => {
    seen.forEach((line, row) => print[page]!.push([x, y + 30 * row, line]));
    if (!lines.length) return;
    spec.stories[`t${i}`] = lines.map((line) => para(line)).join("");
    spec.items.push({ page, story: `t${i}`, box: [x, y - 20, x + 150, y + 30 * lines.length], id: `f${i}` });
  });
  if (outside.length) {
    spec.stories.outside = outside.map((line) => para(line)).join("");
    spec.items.push({ page: 0, story: "outside", box: [900, 60, 1100, 200], id: "outside" });
  }
  const pdf = fakePdf(print);
  const read = await readIdml({ idml: await makeIdml(spec), pdf });
  const built = await buildIdmlWith({ book: read, pdf, meta }, await nodeImageProcessor());
  const zip = await JSZip.loadAsync(built.epub);
  const html = (await Promise.all(Object.keys(zip.files).filter((one) => /chapter_\d+\.xhtml$/.test(one)).sort().map((one) => zip.file(one)!.async("string")))).join("");
  const item = (code: string) => built.report.find((one) => one.code === code);
  expect(item("conservation-failed")).toBeUndefined();
  return { html, item, texts: read.paragraphs.map(textOf), paragraphs: read.paragraphs };
}
const text = (page: number): Piece => ({ page, lines: [LINE, LINE.replace("晨霧", "細雨")] });

describe("lines of an imprint in no colour", () => {
  const lines = [unseen("《湖邊的書》"), unseen("（副題）"), ...IMPRINT];
  it("are left out though an old imprint outside the pages has them in no colour too", async () => {
    const made = await book(2, [text(0), { page: 1, lines, seen: IMPRINT }], lines);
    expect(made.html).not.toContain("湖邊的書");
    expect(made.html).not.toContain("副題");
    expect(made.item("unpainted-paragraphs")).toMatchObject({ level: "green", pages: [2] });
    expect(made.item("unpainted-kept")).toBeUndefined();
  });

  it("stay, and are told of, where print has them or another story shows them", async () => {
    expect((await book(2, [text(0), { page: 1, lines, seen: ["《湖邊的書》", "（副題）", ...IMPRINT] }])).html).toContain("湖邊的書");
    const shown = await book(2, [text(0), { page: 1, lines, seen: IMPRINT }], ["《湖邊的書》"]);
    expect(shown.html).toContain("湖邊的書");
    expect(shown.item("unpainted-kept")).toMatchObject({ level: "yellow", pages: [2] });
  });
});

describe("a title in no colour that the contents have in none either", () => {
  it("stays, as print may draw both as shapes", async () => {
    const title = unseen("第一章　晨霧");
    const made = await book(3, [{ page: 0, lines: [title], seen: [] }, { page: 1, lines: [title, LINE], seen: [LINE] }, text(2)]);
    expect(made.texts.filter((one) => one.includes("第一章"))).toHaveLength(2);
    expect(made.item("unpainted-kept")).toMatchObject({ level: "yellow" });
  });
});

describe("a title in two frames that each show a part of it", () => {
  const first: Piece = { page: 1, lines: [`<Content>山谷</Content>${unseen("的鐘聲")}`], seen: ["山谷"], x: 200, y: 40 };
  const second: Piece = { page: 1, lines: [`${unseen("山谷")}<Content>的鐘聲</Content>`], seen: ["的鐘聲"], x: 200, y: 400 };
  it("is one line, whichever frame comes first", async () => {
    for (const both of [[first, second], [second, first]]) {
      const made = await book(2, [text(0), { page: 1, lines: IMPRINT }, ...both]);
      expect(made.texts.filter((one) => one.includes("山谷的鐘聲"))).toHaveLength(1);
      expect(made.texts).not.toContain("的鐘聲");
      expect(made.item("unpainted-unsure")).toBeUndefined();
    }
  });

  it("has one space between its parts where both frames have it, and its place is in its frame", async () => {
    const made = await book(2, [text(0), { page: 1, lines: [LINE.replace("籠罩山谷", "看見山谷"), ...IMPRINT] },
      { ...first, x: 200, y: 40, lines: [`<Content>山谷　</Content>${unseen("的鐘聲")}`] },
      { ...second, lines: [`${unseen("山谷")}<Content>　的鐘聲</Content>`] }]);
    const title = made.paragraphs.find((para) => textOf(para) === "山谷　的鐘聲")!;
    expect(title.place!.at).toBeGreaterThan(LINE.length);
  });

  it("is kept where its parts are the same", async () => {
    const part = (y: number, line: string): Piece => ({ page: 1, lines: [line], seen: ["謝謝"], x: 200, y });
    const made = await book(2, [text(0), { page: 1, lines: IMPRINT }, part(40, `<Content>謝謝</Content>${unseen("謝謝")}`), part(400, `${unseen("謝謝")}<Content>謝謝</Content>`)]);
    expect(made.texts.filter((one) => one === "謝謝謝謝")).toHaveLength(1);
  });

  it("is told of as in print though other words stand between its parts there", async () => {
    const made = await book(3, [{ page: 0, lines: [first.lines[0]!], seen: ["山谷"], y: 60 }, { page: 0, lines: ["甲乙"], y: 200 }, { page: 0, lines: [second.lines[0]!], seen: ["的鐘聲"], y: 400 }, text(1), { page: 2, lines: IMPRINT }]);
    expect(made.texts).toContain("山谷的鐘聲");
    expect(made.item("pdf-unproved")).toBeUndefined();
  });

  it("stays as it is on two pages, or where print lacks a part", async () => {
    for (const other of [{ ...second, page: 0, y: 300 }, { ...second, seen: [] }]) {
      const made = await book(2, [text(0), { page: 1, lines: IMPRINT }, first, other]);
      expect(made.texts).toContain("的鐘聲");
    }
  });
});

describe("a line break within a paragraph of an imprint", () => {
  const broken = "<Content>電子書格式：ePub\u2028版權所有 某某出版社</Content>";
  const made = (x: number) => book(2, [
    { page: 0, lines: [`<Content>${LINE}\u2028鐘聲又響</Content>`], seen: [LINE, "鐘聲又響"] },
    { page: 1, lines: [...IMPRINT, broken], seen: [...IMPRINT, "電子書格式：ePub"] }, { page: 1, lines: [], seen: ["版權所有 某某出版社"], x, y: 280 },
  ]);
  it("begins a paragraph where print has the line at the same edge, and none in the text", async () => {
    const { html } = await made(40);
    expect(html).toMatch(/<p[^>]*>電子書格式：ePub<\/p>\s*<p[^>]*>版權所有 某某出版社<\/p>/);
    expect(html).toMatch(/<br\/>鐘聲又響/);
  });

  it("stays one where it leaves a line blank, and keeps the page's first line alone as that", async () => {
    const lines = ["出版　某某出版社", "印刷　某某印刷廠"];
    const of = (gap: string, rest: string[]) => book(2, [text(0), { page: 1, lines: [`<Content>${lines.join(gap)}</Content>`, ...rest], seen: [...lines, ...rest] }]);
    expect((await of("\u2028\u2028", IMPRINT)).html).toMatch(/某某出版社<br\/><br\/>印刷/);
    const { html, paragraphs } = await of("\u2028", IMPRINT);
    expect(html).toMatch(/某某出版社<\/p>\s*<p[^>]*>印刷/);
    expect(paragraphs.filter(({ page, opensPage }) => page === 1 && opensPage)).toHaveLength(1);
  });

  it("stays one where print sets the line in", async () => {
    expect((await made(100)).html).toMatch(/電子書格式：ePub<br\/>版權所有/);
  });
});
