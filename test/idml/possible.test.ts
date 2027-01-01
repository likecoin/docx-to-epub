import { describe, expect, it } from "vitest";
import { possibleTitles } from "../../src/idml/possible.js";
import type { BookPara } from "../../src/idml/read.js";
import type { ParaInfo } from "../../src/types.js";

type Line = [text: string, set?: Partial<BookPara>, level?: number];
const TEXT = "溪水流過山谷，燈籠在橋上亮了一整晚，天亮前沒有人經過。";
const listed = (lines: Line[], isOut = (_: number): boolean => false, level = 1): string[][] => {
  const all: Line[] = [["第一章", { size: 16 }, level], ...lines, [TEXT], [TEXT]];
  const paragraphs = all.map(([text, set]) => ({ inlines: [{ kind: "text", text, marks: {} }], styleName: "內文", size: 10, bold: false, page: 0, align: null, table: null, look: { mark: null }, ...set }) as unknown as BookPara);
  const infos = all.map(([text], index) => ({ index, text, fontSizePt: paragraphs[index]!.size, bold: paragraphs[index]!.bold, headingLevel: all[index]![2] ?? 0 }) as ParaInfo);
  return possibleTitles(infos, paragraphs, isOut).map(({ own }) => own.map((at) => all[at]![0]));
};

describe("lines that may be titles", () => {
  it("are bold alone, larger, or called like a small part", () => {
    expect(listed([[TEXT], ["過橋的人", { bold: true }], [TEXT], ["燈籠", { size: 10.9 }], [TEXT], ["番外：山谷"], [TEXT]])).toEqual([["過橋的人"], ["燈籠"], ["番外：山谷"]]);
  });
  it("are any of the book where nothing is known to be a title", () => {
    expect(listed([[TEXT], ["第二章", { size: 16 }], [TEXT]], undefined, 0)).toEqual([["第一章", "第二章"]]);
  });
  it("are one group where they are set alike", () => {
    expect(listed([["過橋", { bold: true }], [TEXT], ["提燈", { bold: true }]])).toEqual([["過橋", "提燈"]]);
  });
  it("are none of the text, of bold passages, of sentences, dates, sources and lists", () => {
    for (const line of [["過橋的人"], ["他過了橋。", { bold: true }], ["二〇二二年四月", { bold: true }], ["——山谷志", { size: 12 }], ["• 燈籠", { bold: true }], ["溪".repeat(21), { bold: true }], ["附錄了燈籠"]] as Line[]) expect(listed([[TEXT], line])).toEqual([]);
    expect(listed([["過橋", { bold: true }], ["提燈", { bold: true }]])).toEqual([]);
  });
  it("are in a font of their own, alone on their lines, three times or more", () => {
    const kai = (text: string): Line => [text, { inlines: [{ kind: "text", text, marks: { font: "kai" } }] } as unknown as Partial<BookPara>];
    const names = ["過橋的人", "提燈", "船夫收網"];
    expect(listed(names.flatMap((name) => [kai(name), [TEXT] as Line]))).toEqual([names]);
    expect(listed(names.slice(1).flatMap((name) => [kai(name), [TEXT] as Line]))).toEqual([]);
    // As are the lines of a poem, and passages quoted in that font.
    expect(listed([...names, ...names].map(kai))).toEqual([]);
    expect(listed(names.flatMap((name) => [kai(name), [TEXT] as Line, kai(TEXT), [TEXT] as Line]))).toEqual([]);
  });
  it("are one group in a font of their own, though some are bold too", () => {
    const kai = (text: string, bold: boolean): Line => [text, { inlines: [{ kind: "text", text, marks: { font: "kai", bold } }] } as unknown as Partial<BookPara>];
    const names = ["過橋的人", "提燈", "船夫收網"];
    expect(listed(names.flatMap((name, i) => [kai(name, i === 1), [TEXT] as Line]))).toEqual([names]);
  });
  it("are in bold letters, be it not the style that is bold, three times or more", () => {
    const bold = (text: string): Line => [text, { styleName: "小題", inlines: [{ kind: "text", text, marks: { bold: true } }] } as unknown as Partial<BookPara>];
    const names = ["過橋的人", "提燈", "船夫收網"];
    expect(listed(names.flatMap((name) => [bold(name), [TEXT] as Line]))).toEqual([names]);
    expect(listed(names.slice(1).flatMap((name) => [bold(name), [TEXT] as Line]))).toEqual([]);
  });
  it("are none that say again the title of a chapter", () => {
    expect(listed([["1. 要點燈", { size: 16 }, 1], [TEXT], ["隨想", { size: 16 }, 1], [TEXT], ["1. 要點燈", { bold: true }]])).toEqual([]);
    expect(listed([["討論問題", { size: 12 }, 2], [TEXT], ["第二章", { size: 16 }, 1], [TEXT], ["討論問題", { bold: true }]])).toEqual([["討論問題"]]);
    expect(listed([["第一章", { bold: true }], [TEXT], ["提燈", { bold: true }]])).toEqual([["提燈"]]);
    expect(listed([["後記", { size: 14 }, 2], [TEXT], ["第二章", { size: 16 }, 1], [TEXT], ["後記", { bold: true }]])).toEqual([["後記"]]);
  });
  it("are as large as the text, in a style that titles have too, over text in another", () => {
    const dressed = (text: string): Line => [text, { styleName: "小題" }];
    const known = ["一、渡口", "二、石塔", "三、漁網"].flatMap((text): Line[] => [[text, { styleName: "小題", size: 12 }, 2], [TEXT]]);
    const names = ["i. 提燈的人", "ii. 船夫收網", "iii. 他們為何過橋？"];
    const under = (texts: string[]): Line[] => texts.flatMap((text) => [dressed(text), [TEXT] as Line]);
    expect(listed([...known, ...under(names)])).toEqual([names]);
    // Nor two of them, sentences, or where fewer titles are set so.
    expect(listed([...known, ...under(names.slice(1))])).toEqual([]);
    expect(listed([...known, ...under(["他過了橋。", "她提着燈。", "船夫收網。"])])).toEqual([]);
    expect(listed([...known.slice(2), ...under(names)])).toEqual([]);
  });
  it("are long ones in larger letters, by their words or by the style that titles have too", () => {
    const english = "The Lantern by the River and the Long Winter That Came After It";
    const chinese = "溪水流過山谷燈籠在橋上亮了一整晚而天亮之前從來沒有任何人經過這一條又長又靜的小路直到船夫收起最後一張漁網才回家";
    const larger: Partial<BookPara> = { size: 16 };
    expect(listed([[TEXT], [english, larger], [TEXT], [chinese, larger], [TEXT]])).toEqual([[english]]);
    expect(listed([["第二章", { ...larger, styleName: "章名" }, 1], [TEXT], [chinese, { ...larger, styleName: "章名" }], [TEXT]])).toEqual([[chinese]]);
    // As large as the text, or ending as a sentence does, it is of the text.
    for (const line of [[english, { bold: true }], [`${english}.`, larger], [english.repeat(2), larger]] as Line[]) expect(listed([[TEXT], line, [TEXT]])).toEqual([]);
  });
  it("are none in a box, or before the first title", () => {
    expect(listed([["過橋", { bold: true }]], () => true)).toEqual([]);
  });
});
