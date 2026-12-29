import { describe, expect, it } from "vitest";
import { settleDividers } from "../../src/idml/dividers.js";
import type { BookPara } from "../../src/idml/read.js";
import type { ParaInfo } from "../../src/types.js";

type Line = [text: string, size?: number, level?: number, more?: Partial<BookPara>];
const TEXT: Line = ["溪水流過山谷，燈籠在橋上亮了一整晚，天亮前沒有人經過。"];
const chapter = (text: string, level = 1): Line[] => [[text, 14, level], TEXT];

/** The levels of the short lines of a book of these pages, and those that only may be parts. */
function settled(pages: Line[][], contents: number[] = [], more: { joined?: [number, number][]; no?: number[] } = {}) {
  const all = pages.flatMap((lines, page) => lines.map((line) => ({ page, line })));
  const paragraphs = all.map(({ page, line: [text, size = 10, , more] }) => ({ inlines: [{ kind: "text", text, marks: {} }], styleName: "題", size, bold: true, page, align: null, table: null, ...more }) as unknown as BookPara);
  const infos = all.map(({ line: [text, size = 10, level = 0] }, index) => ({ index, text, fontSizePt: size, headingLevel: level }) as ParaInfo);
  const maybe = settleDividers(infos, paragraphs, { contents: new Set(contents), joined: new Map(more.joined), no: new Set(more.no), body: 10 });
  return { levels: infos.flatMap(({ text, headingLevel }) => (text === TEXT[0] ? [] : [[text, headingLevel]])), maybe: [...maybe].map((at) => infos[at]!.text) };
}

describe("the names of parts alone on their pages", () => {
  it("are titles over the chapters after them, but not over a preface or an afterword", () => {
    expect(settled([chapter("序"), [["山 谷 篇", 26]], chapter("木橋"), [["橋上", 12, 2], TEXT], [["渡 口 篇", 26]], chapter("燈塔"), chapter("後記"), chapter("鳴謝")])).toEqual({
      levels: [["序", 1], ["山 谷 篇", 1], ["木橋", 2], ["橋上", 3], ["渡 口 篇", 1], ["燈塔", 2], ["後記", 1], ["鳴謝", 1]], maybe: [],
    });
  });
  it("may be years or months, set at any side", () => {
    const year = (text: string): Line[] => [[text, 20, 0, { align: "align-right" }]];
    expect(settled([year("2023年8月"), chapter("木橋"), year("2024年"), chapter("燈塔")]).levels).toEqual([["2023年8月", 1], ["木橋", 2], ["2024年", 1], ["燈塔", 2]]);
  });
  it("are no name on the title page, before the printed contents, though set as they are", () => {
    expect(settled([[["陳大文", 26]], [["目錄"], ["木橋 5"]], chapter("木橋"), [["山谷篇", 26]], chapter("燈塔")], [1, 2]).levels).toEqual([["陳大文", 0], ["目錄", 0], ["木橋 5", 0], ["木橋", 1], ["山谷篇", 0], ["燈塔", 1]]);
  });
  it("are no name of the book before a preface, nor what is on a picture", () => {
    expect(settled([[["山谷志的故事", 26]], chapter("序"), [["山谷篇", 26]], chapter("木橋"), [["渡口篇", 26]], chapter("燈塔")]).levels.slice(0, 2)).toEqual([["山谷志的故事", 0], ["序", 1]]);
    expect(settled([chapter("序"), [["山谷一帶全圖", 26]], chapter("木橋"), [["渡口一帶全圖", 26]], chapter("燈塔")], [], { no: [2, 5] })).toEqual({ levels: [["序", 1], ["山谷一帶全圖", 0], ["木橋", 1], ["渡口一帶全圖", 0], ["燈塔", 1]], maybe: [] });
  });
  it("end where a higher title or another part of the list begins, and take a title on two lines as one", () => {
    expect(settled([chapter("第一章"), [["山谷篇", 26, 2]], chapter("木橋", 3), [["渡口篇", 26]], chapter("燈塔", 3), chapter("第二章"), chapter("第三章")]).levels.slice(3)).toEqual([["渡口篇", 2], ["燈塔", 3], ["第二章", 1], ["第三章", 1]]);
    const book = [[["山谷篇", 26]], chapter("木橋"), [["渡口篇", 26]], chapter("燈塔"), [["第三部", 30, 1], ["石塔", 30, 1]], chapter("鐘聲", 2), [["後記", 14, 1], ["燈下的話", 14, 1], TEXT], chapter("作者簡介")] as Line[][];
    expect(settled(book, [], { joined: [[6, 7], [10, 11]] }).levels).toEqual([["山谷篇", 1], ["木橋", 2], ["渡口篇", 1], ["燈塔", 2], ["第三部", 1], ["石塔", 1], ["鐘聲", 2], ["後記", 1], ["燈下的話", 1], ["作者簡介", 1]]);
  });
  it("have their chapters down alike where the list has some of them flat", () => {
    expect(settled([[["山谷篇", 26, 1]], chapter("木橋"), [["渡口篇", 26]], chapter("燈塔")]).levels).toEqual([["山谷篇", 1], ["木橋", 2], ["渡口篇", 1], ["燈塔", 2]]);
  });
  it("are only told of where most are names, numbers of chapters or what someone says", () => {
    for (const names of [["陳大文", "李小明", "鳩摩羅什大師"], ["Chapter 1", "Chapter 2", "Chapter 3"], ["你為何還不回家？", "「燈還亮着」", "誰在敲鐘？"]]) {
      const { levels, maybe } = settled([chapter("序"), ...names.flatMap((name, i) => [[[name, 20] as Line], chapter(["木橋", "燈塔", "石塔"][i]!)])]);
      expect(levels.filter(([, level]) => level)).toEqual([["序", 1], ["木橋", 1], ["燈塔", 1], ["石塔", 1]]);
      expect(maybe).toEqual(names);
    }
  });
  it("leave none under them at a fifth level", () => {
    expect(settled([[["山谷篇", 26]], chapter("木橋"), [["橋上", 12, 4], TEXT], [["渡口篇", 26]], chapter("燈塔")]).levels).toEqual([["山谷篇", 1], ["木橋", 2], ["橋上", 0], ["渡口篇", 1], ["燈塔", 2]]);
  });
  it("are only told of where there is one, or where they may be names of people", () => {
    expect(settled([chapter("序"), [["2024年", 20]], chapter("木橋")])).toEqual({ levels: [["序", 1], ["2024年", 0], ["木橋", 1]], maybe: ["2024年"] });
    expect(settled([chapter("序"), [["陳大文", 20]], chapter("木橋"), [["李小明", 20]], chapter("燈塔")])).toMatchObject({ levels: [["序", 1], ["陳大文", 0], ["木橋", 1], ["李小明", 0], ["燈塔", 1]], maybe: ["陳大文", "李小明"] });
  });
  it("have the level of those set alike that the printed contents has, whose chapters are down already", () => {
    expect(settled([[["山谷篇", 26, 1]], chapter("木橋", 2), [["渡口篇", 26]], chapter("燈塔", 2)]).levels).toEqual([["山谷篇", 1], ["木橋", 2], ["渡口篇", 1], ["燈塔", 2]]);
  });
  it("are none with text on the page, as small as the text, that end a sentence, or before no chapter", () => {
    const pair = (one: (text: string) => Line[]) => settled([chapter("序"), one("山谷篇"), chapter("木橋"), one("渡口篇"), chapter("燈塔")]);
    for (const one of [(text: string): Line[] => [[text, 26], TEXT], (text: string): Line[] => [[text, 10]], (text: string): Line[] => [[`${text}，`, 26]]]) {
      expect(pair(one)).toMatchObject({ maybe: [] });
      expect(pair(one).levels.filter(([, level]) => level)).toEqual([["序", 1], ["木橋", 1], ["燈塔", 1]]);
    }
    expect(settled([chapter("序"), [["山谷篇", 26]], [TEXT], [["渡口篇", 26]], [TEXT]])).toEqual({ levels: [["序", 1], ["山谷篇", 0], ["渡口篇", 0]], maybe: [] });
  });
});
