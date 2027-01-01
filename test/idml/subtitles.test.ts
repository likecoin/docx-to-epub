import { describe, expect, it } from "vitest";
import { buildIdmlWith } from "../../src/idml/build.js";
import { joinTitles, partTitle } from "../../src/idml/broken-titles.js";
import { titleInfos } from "../../src/idml/headings.js";
import { readIdml, type IdmlBook } from "../../src/idml/read.js";
import { textOf } from "../../src/idml/stories.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import { fakePdf, makeIdml, para, type BookSpec } from "../helpers/make-idml.js";

const LINES = ["晨霧籠罩山谷，牧人趕着羊群走過木橋。", "細雨落在屋簷，孩子數着鐘聲等候天亮。", "林間小路通向湖邊，船夫收起了漁網。", "夜色漸深，燈塔的光掃過平靜的海面。", "春風吹過麥田，農夫在田埂上歇息。"];
const NAMES = ["木橋", "漁網", "麥田", "郵差"];
const UNDER = ["山谷的清晨", "湖邊的黃昏", "農家的一天", "雪地的腳印"];
/** A frame, with the style of titles where it is larger than the text. */
type Frame = [text: string, x: number, y: number, size?: number];

async function make(pages: Frame[][], shapes: [page: number, box: [number, number, number, number]][] = []) {
  const spec: BookSpec = {
    pages: pages.length, stories: {}, items: [],
    styles: [18, 14, 12].map((size) => `<ParagraphStyle Self="ParagraphStyle/標題${size}" Name="標題${size}" PointSize="${size}"/>`).join(""),
    graphic: '<Graphic><Color Self="Color/Grey" Space="CMYK" ColorValue="0 0 0 20"/></Graphic>',
  };
  for (const [page, box] of shapes) spec.items.push({ page, box, drawn: 'FillColor="Color/Grey"' });
  pages.forEach((frames, page) => frames.forEach(([text, x, y, size = 10], i) => {
    const lines = text.split("|");
    spec.stories[`s${page}x${i}`] = lines.map((line) => para(line, { size, style: size > 10 ? `標題${size}` : "body" })).join("");
    spec.items.push({ page, story: `s${page}x${i}`, box: [x, y - size, 380, y + 20 * lines.length - 10] });
  }));
  const pdf = fakePdf(pages.map((frames) => frames.flatMap(([text, x, y]) => text.split("|").map((line, i): [number, number, string] => [x, y + 20 * i, line]))));
  const read = await readIdml({ idml: await makeIdml(spec), pdf });
  return { read, build: async () => buildIdmlWith({ book: read, pdf, meta: { title: "測試書", author: "作者" } } as Parameters<typeof buildIdmlWith>[0], await nodeImageProcessor()) };
}
const titles = (read: IdmlBook) => titleInfos(read).filter(({ headingLevel }) => headingLevel).map(({ text }) => text);
const body = (i: number, y = 160): Frame => [LINES[i % LINES.length]!, 40, y];

describe("a title and the line under it in another look", () => {
  it("are one where that look is only ever under such titles, and are told of", async () => {
    const { read, build } = await make(NAMES.map((name, i) => [[name, 40, 60, 18], [UNDER[i]!, 40, 90, 14], body(i)]));
    expect(titles(read)).toEqual(NAMES.map((name, i) => `${name}　${UNDER[i]}`));
    expect((await build()).report.find(({ code }) => code === "subtitles-joined")).toMatchObject({ level: "yellow", pages: [1, 2, 3, 4] });
  });

  it("may be parted by hand, and are told of no more, joined again or not", async () => {
    const { read, build } = await make(NAMES.map((name, i) => [[name, 40, 60, 18], [UNDER[i]!, 40, 90, 14], body(i)]));
    const [first, second] = [...read.joined][0]!;
    const pagesTold = async () => (await build()).report.find(({ code }) => code === "subtitles-joined")?.pages;
    expect(partTitle(read, first)).toEqual([second]);
    expect(titles(read).slice(0, 2)).toEqual(["木橋", "山谷的清晨"]);
    expect(await pagesTold()).toEqual([2, 3, 4]);
    joinTitles(read, first, second);
    expect(titles(read)[0]).toBe("木橋　山谷的清晨");
    expect(await pagesTold()).toEqual([2, 3, 4]);
  });

  it("are two where the look is of the parts of a chapter, or a column has one name", async () => {
    const parts = await make(NAMES.map((name, i) => [[name, 40, 60, 18], [UNDER[i]!, 40, 90, 14], body(i, 120), [`${UNDER[i]}之後`, 40, 150, 14], body(i + 1, 180)]));
    expect(titles(parts.read)).toContain("木橋");
    const column = await make(NAMES.map((_, i) => [["關鍵詞", 40, 60, 18], [UNDER[i]!, 40, 90, 14], body(i)]));
    expect(titles(column.read)).toContain("山谷的清晨");
    const few = await make(NAMES.slice(0, 2).map((name, i) => [[name, 40, 60, 18], [UNDER[i]!, 40, 90, 14], body(i)]));
    expect(titles(few.read)).toContain("木橋");
  });

  it("are one where they stand beside each other on a line, once in the book too", async () => {
    const { read } = await make([[["木橋", 40, 60, 18], ["山谷的清晨", 200, 62, 14], body(0)], [["漁網", 40, 60, 18], body(1)]]);
    expect(titles(read)).toEqual(["木橋　山谷的清晨", "漁網"]);
  });

  describe("whose halves are beside each other in one size, with a small line under the first", () => {
    /** The first half and the small line are in one frame, the other in its own. */
    const halves = async (pages: { left: string; right: string; under: string; more?: Frame[]; y?: number }[]) => {
      const spec: BookSpec = { pages: pages.length, stories: {}, items: [] };
      const drawn = pages.map(({ left, right, under, more = [], y = 60.2 }, page) => {
        spec.stories[`l${page}`] = para(`${left}            `, { size: 19 }) + para(under, { size: 9 });
        spec.stories[`r${page}`] = para(right, { size: 19 });
        spec.items.push({ page, story: `l${page}`, box: [30, 40, 160, 100] }, { page, story: `r${page}`, box: [180, 40, 380, 70] });
        const all: Frame[] = [...more, body(page, 160), body(page + 1, 220)];
        all.forEach(([text, x, top, size = 10], i) => {
          spec.stories[`t${page}x${i}`] = para(text, { size });
          spec.items.push({ page, story: `t${page}x${i}`, box: [x, top - size, 380, top + 10] });
        });
        return [[31, 60, left], [31, 85, under], [180, y, right], ...all.map(([text, x, top]) => [x, top, text])] as [number, number, string][];
      });
      const pdf = fakePdf(drawn);
      return readIdml({ idml: await makeIdml(spec), pdf });
    };

    it("are one, though the other half is as short as a name, and the small line comes after it", async () => {
      const read = await halves([{ left: "山谷的", right: "清晨與木橋", under: "牧人的小路" }, { left: "湖邊的", right: "林小溪", under: "船夫的舊事" }]);
      expect(titles(read)).toEqual(["山谷的　清晨與木橋", "湖邊的　林小溪"]);
      expect(read.paragraphs.slice(0, 3).map((one) => textOf(one).trim())).toEqual(["山谷的", "清晨與木橋", "牧人的小路"]);
    });

    it("are one where the first is a year, which over the text in another size is no title", async () => {
      const book = async (left: string) => titles(await halves([{ left, right: "清晨的木橋", under: "牧人的小路" }, { left: "湖邊的", right: "林小溪", under: "船夫的舊事" }].map((one, i) => ({ ...one, more: [[String(i + 3), 31, 120, 37]] }))));
      expect((await book("2003年")).map((title) => title.replace(/\s/g, ""))).toContain("2003年清晨的木橋");
      const { read } = await make([[["2003年", 40, 60], ["木橋", 200, 60, 18], body(0)], [["漁網", 40, 60, 18], body(1)]]);
      expect(titles(read)).toEqual(["木橋", "漁網"]);
      // Where text is right under the second, each heads a column; further down, it is of the page.
      const under = async (text: string, y: number) => titles(await halves([{ left: "2003年", right: "清晨的木橋", under: "牧人的小路", more: [[text, 180, y]] }, { left: "湖邊的", right: "林小溪", under: "船夫的舊事" }]));
      const long = `${LINES.join("")}${LINES.join("")}`;
      expect(await under(long, 85)).toContain("清晨的木橋");
      expect(await under("農家的一天", 85)).toContain("清晨的木橋");
      expect(await under(long, 130)).toContain("2003年　清晨的木橋");
    });

    it("are one beside the large number of the chapter, and stay where they are where each heads a column, where a third is as large, or on another line", async () => {
      const page = { left: "山谷的", right: "清晨與木橋", under: "牧人的小路" };
      const read = await halves([page, { left: "湖邊的", right: "林小溪", under: "船夫的舊事" }].map((one, i) => ({ ...one, more: [[String(i + 1), 31, 120, 37]] })));
      expect(titles(read).map((title) => title.replace(/[\d　]/g, ""))).toEqual(expect.arrayContaining(["山谷的清晨與木橋", "湖邊的林小溪"]));
      const orderOf = async (more: Partial<Parameters<typeof halves>[0][number]>) => (await halves([{ ...page, ...more }])).paragraphs.slice(0, 2).map((one) => textOf(one).trim());
      const apart = ["山谷的", "牧人的小路"];
      expect(await orderOf({ more: [["船夫的舊事", 180, 85, 9]] })).toEqual(apart);
      expect(await orderOf({ more: [["船夫的舊事", 180, 85, 8]] })).toEqual(apart);
      expect(await orderOf({ more: [["農家的一天", 40, 130, 19]] })).toEqual(apart);
      expect(await orderOf({ y: 66 })).toEqual(apart);
    });
  });

  it("are one where the printed contents has the two on a line", async () => {
    const list: Frame[] = [["目錄", 40, 40, 14], ["木橋／山谷的清晨|漁網|麥田", 40, 80], ["2|3|4", 300, 80]];
    const { read } = await make([list, [["木橋", 40, 60, 18], ["山谷的清晨", 40, 90, 12], body(0)], [["漁網", 40, 60, 18], body(1)], [["麥田", 40, 60, 18], body(2)]]);
    expect(titles(read)[0]).toBe("木橋　山谷的清晨");
    // Whoever wrote a piece is on its line there too.
    const signed = await make([[["目錄", 40, 40, 14], ["木橋／林小溪|漁網／周大山|麥田／何春風", 40, 80], ["2|3|4", 300, 80]], ...["林小溪", "周大山", "何春風"].map((name, i): Frame[] => [[NAMES[i]!, 40, 60, 18], [name, 40, 90, 12], body(i)])]);
    expect(titles(signed.read).slice(0, 1)).toEqual(["木橋"]);
  });
});

describe("a line under a title that a dash begins", () => {
  const under = async (text: string, size = 12, more: Frame[] = []) => titles((await make([[["木橋", 40, 60, 18], [text, 40, 90, size], ...more, body(0)], [["漁網", 40, 60, 18], body(1)]])).read);

  it("is of the title", async () => {
    expect(await under("——山谷的清晨")).toEqual(["木橋——山谷的清晨", "漁網"]);
  });

  it("is not where it says who or what the words are from, whom the piece is for, or what someone says", async () => {
    expect((await under("——林小溪"))[0]).toBe("木橋");
    expect((await under("——《山谷集》"))[0]).toBe("木橋");
    expect((await under("——獻給山谷的孩子"))[0]).toBe("木橋");
    expect((await under("——你終於來了。"))[0]).toBe("木橋");
    expect((await under("——你終於來了", 10))[0]).toBe("木橋");
    expect((await under("——你終於來了", 12, [["——是的，我來了", 40, 110, 12]]))[0]).toBe("木橋");
  });
});

describe("a box over the title of a chapter", () => {
  const FACTS = "這座橋建於山谷之間，長一百步，由村民合力築成，至今仍可通行。";
  /** The text of a chapter has more words than the box over it. */
  const LONG = LINES.join("|");
  const SAID = LINES.join(" ");
  const BOX: [number, number, number, number] = [30, 30, 390, 110];
  const boxed = (i: number): Frame[] => [[`${i ? `${NAMES[i]}的來歷：` : ""}${FACTS}|橋名和年份${NAMES[i]}`, 40, 60], [NAMES[i]!, 40, 180, 18], [LONG, 40, 220]];
  /** What is on most pages of a book is its design and no box. */
  const REST: Frame[][] = Array.from({ length: 12 }, () => [[LONG, 40, 60]]);
  /** The words of the chapters, in turn. */
  const wordsOf = async (made: Awaited<ReturnType<typeof make>>) => {
    const result = await made.build();
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(result.epub);
    const names = Object.keys(zip.files).filter((name) => /chapter_\d+\.xhtml$/.test(name)).sort();
    const pages = await Promise.all(names.map((name) => zip.file(name)!.async("string")));
    return { result, text: pages.map((page) => page.slice(page.indexOf("<body")).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()) };
  };

  it("comes after the title, all of it in its order, and is told of", async () => {
    const { result, text } = await wordsOf(await make([[["郵差", 40, 60, 18], [LONG, 40, 100]], ...[0, 1, 2].map((i) => boxed(i)), ...REST], [1, 2, 3].map((page) => [page, BOX])));
    expect(text[1]).toBe(`木橋 ${FACTS} 橋名和年份木橋 ${SAID}`);
    expect(result.report.find(({ code }) => code === "box-moved")).toMatchObject({ level: "green", pages: [2, 3, 4] });
    expect(result.contents.map(({ title }) => title)).toEqual(["郵差", "木橋", "漁網", "麥田"]);
  });

  it("comes after who wrote the piece, where that is told under the title", async () => {
    const made = await make([[["郵差", 40, 60, 18], [LONG, 40, 100]], ...[0, 1, 2].map((i) => boxed(i)), ...REST], [1, 2, 3].map((page) => [page, BOX]));
    const { paragraphs } = made.read;
    const at = paragraphs.findIndex((para) => textOf(para) === "木橋");
    paragraphs[at + 1]!.isByline = true;
    const { text } = await wordsOf(made);
    expect(text[1]!.startsWith(`木橋 ${LINES[0]} ${FACTS}`)).toBe(true);
  });

  it("does so for the first chapter of the book too", async () => {
    const { text } = await wordsOf(await make([boxed(0), [["漁網", 40, 60, 18], [LONG, 40, 100]]], [[0, BOX]]));
    expect(text[0]).toBe(`木橋 ${FACTS} 橋名和年份木橋 ${SAID}`);
  });

  it("does so from the page before, where it says the title, which a short word is only in quotes", async () => {
    const over = async (said: string, title = "木橋") => wordsOf(await make([[["漁網", 40, 60, 18], [LONG, 40, 100]], [[`${FACTS}|${said}`, 40, 60]], [[title, 40, 60, 18], [LONG, 40, 100]]], [[1, BOX]]));
    expect((await over("橋名和年份《木橋》")).text.at(-1)).toBe(`木橋 ${FACTS} 橋名和年份《木橋》 ${SAID}`);
    expect((await over("村口木橋的年份", "村口木橋")).text.at(-1)).toBe(`村口木橋 ${FACTS} 村口木橋的年份 ${SAID}`);
    const plain = await over("各地的木橋");
    expect(plain.text.at(-1)).toBe(`木橋 ${SAID}`);
    expect(plain.result.report.find(({ code }) => code === "box-unsure")).toMatchObject({ level: "yellow", pages: [2] });
  });

  it("stays with the chapter before, where the text of that is on the page or goes on in the box, and is told of if it says the title", async () => {
    const above = await wordsOf(await make([[["漁網", 40, 60, 18], [LONG, 40, 100]], [body(2, 20), ...boxed(0)]], [[1, BOX]]));
    expect(above.text.at(-1)).toBe(`木橋 ${SAID}`);
    expect(above.result.report.find(({ code }) => code === "box-unsure")).toMatchObject({ level: "yellow", pages: [2] });
    const plain = await wordsOf(await make([[["漁網", 40, 60, 18], [LONG, 40, 100]], [[`${FACTS}|各地的木材`, 40, 60]], [["麥田", 40, 60, 18], body(0)]], [[1, BOX]]));
    expect(plain.text.at(-1)).toBe(`麥田 ${LINES[0]}`);
  });

  it("is none where it only has the number of the chapter", async () => {
    const { result } = await wordsOf(await make([0, 1, 2].map((i): Frame[] => [["山谷篇", 40, 60], [NAMES[i]!, 40, 180, 18], [LONG, 40, 220]]).concat(REST), [0, 1, 2].map((page) => [page, BOX])));
    expect(result.report.filter(({ code }) => code.startsWith("box-"))).toEqual([]);
  });
});

describe("the number of a chapter in a frame of its own beside the text", () => {
  const NUMBERS = ["Chapter 1", "Chapter 2", "Chapter 3"];
  const opening = (i: number, label = NUMBERS[i]!): Frame[] => [[NAMES[i]!, 40, 60, 18], body(i), [label, 250, 300 + 70 * i, 12]];
  it("comes ahead of the name that the page opens with", async () => {
    const { read } = await make(NUMBERS.map((_, i) => opening(i)));
    expect(read.paragraphs.map(textOf).filter((text) => NUMBERS.includes(text) || NAMES.includes(text))).toEqual(NUMBERS.flatMap((label, i) => [label, NAMES[i]]));
  });

  it("is of a lesson too, and breaks nothing where its number is not known", async () => {
    for (const unit of ["講", "课"]) {
      const { read } = await make(["一", "二", "三"].map((n, i) => opening(i, `第${n}${unit}`)));
      expect(read.paragraphs.map(textOf)).toEqual(expect.arrayContaining(["木橋", "漁網", "麥田"]));
    }
  });

  it("stays where fewer pages have one, or they are not in a row", async () => {
    for (const pages of [[0, 1].map((i) => opening(i)), [opening(0), opening(1, "Chapter 7"), opening(2)]]) {
      const all = (await make(pages)).read.paragraphs.map(textOf);
      expect(all.indexOf("Chapter 1")).toBeGreaterThan(all.indexOf(NAMES[0]!));
    }
  });
});
