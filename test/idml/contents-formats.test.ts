import { describe, expect, it } from "vitest";
import { buildIdmlWith } from "../../src/idml/build.js";
import { titleInfos } from "../../src/idml/headings.js";
import { readIdml, type IdmlBook } from "../../src/idml/read.js";
import { textOf } from "../../src/idml/stories.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import { fakePdf, makeIdml, para, type BookSpec } from "../helpers/make-idml.js";

const LINES = ["晨霧籠罩山谷，牧人趕着羊群走過木橋。", "細雨落在屋簷，孩子數着鐘聲等候天亮。", "林間小路通向湖邊，船夫收起了漁網。", "夜色漸深，燈塔的光掃過平靜的海面。", "春風吹過麥田，農夫在田埂上歇息。", "雪停之後，郵差踏着腳印走進村口。"];

/** Lines of one frame are parted by |, each a paragraph. */
type Frame = [text: string, x: number, y: number, size?: number];
/** `masters` are what the masters say, `extra` what print has on a page that the file does not, and `printed` its pages where they are others. */
async function make(pages: Frame[][], { masters = [], extra = {}, printed = pages }: { masters?: [string, number][]; extra?: Record<number, Frame[]>; printed?: Frame[][] } = {}) {
  const spec: BookSpec = { pages: pages.length, stories: {}, items: [], masterStories: masters.map((_, i) => `m${i}`) };
  masters.forEach(([text, size], i) => (spec.stories[`m${i}`] = para(text, { size })));
  pages.forEach((frames, page) =>
    frames.forEach(([text, x, y, size = 10], i) => {
      const lines = text.split("|");
      spec.stories[`s${page}x${i}`] = lines.map((line) => para(line, { size })).join("");
      spec.items.push({ page, story: `s${page}x${i}`, box: [x, y - 10, 380, y + 20 * lines.length] });
    }),
  );
  const pdf = fakePdf(printed.map((frames, page) => [...frames, ...(extra[page] ?? [])].flatMap(([text, x, y]) => text.split("|").map((line, i): [number, number, string] => [x, y + 20 * i, line]))));
  const read = await readIdml({ idml: await makeIdml(spec), pdf });
  return { read, build: async () => buildIdmlWith({ book: read, pdf, meta: { title: "測試書", author: "作者" } } as Parameters<typeof buildIdmlWith>[0], await nodeImageProcessor()) };
}
const titles = (read: IdmlBook) => titleInfos(read).filter(({ headingLevel }) => headingLevel).map(({ text, headingLevel }) => `${headingLevel} ${text}`);
const listed = (read: IdmlBook) => [...read.contents].map((index) => textOf(read.paragraphs[index]!));
const codes = (read: IdmlBook) => read.report.map(({ code }) => code);
const page = (title: string, line: number, size = 16): Frame[] => [[title, 40, 60, size], [LINES[line]!, 40, 120]];
const NAMES = ["木橋", "漁網", "麥田", "郵差"];
const FOUR = NAMES.map((name, i) => page(name, i));

describe("the formats of a printed list of contents", () => {
  it("may have the numbers of several lines in one paragraph", async () => {
    const { read } = await make([[["木橋|漁網|麥田|郵差", 40, 60], ["2 3 4 5", 300, 60]], ...FOUR]);
    expect(titles(read)).toEqual(NAMES.map((name) => `1 ${name}`));
    expect(listed(read)).toContain("2 3 4 5");
  });

  it("may have the numbers of its pages ahead of the titles", async () => {
    const { read } = await make([[["2 木橋|3 漁網|4 麥田|5 郵差", 40, 60]], ...FOUR]);
    expect(titles(read)).toEqual(NAMES.map((name) => `1 ${name}`));
    expect(listed(read)).toHaveLength(4);
  });

  it("is not taken for one where the numbers ahead are of no page that says so", async () => {
    const { read } = await make([[["1 木橋|2 漁網|3 麥田|4 郵差", 40, 60]], [[LINES[4]!, 40, 60]], ...FOUR]);
    expect(listed(read)).toEqual([]);
  });

  it("may have the numbers of its pages in Chinese", async () => {
    const { read } = await make([[["木橋|漁網|麥田|郵差", 40, 60], ["二|三|四|五", 300, 60]], ...FOUR]);
    expect(titles(read)).toEqual(NAMES.map((name) => `1 ${name}`));
    const { read: led } = await make([[["二　木橋|三　漁網|四　麥田|五　郵差", 40, 60]], ...FOUR]);
    expect(listed(led)).toHaveLength(4);
    const late = Array.from({ length: 8 }, (): Frame[] => [[LINES[4]!, 40, 60]]);
    const { read: round } = await make([[["木橋|漁網|麥田|郵差", 40, 60], ["一○|一一|一二|一三", 300, 60]], ...late, ...FOUR]);
    expect(titles(round)).toEqual(NAMES.map((name) => `1 ${name}`));
  });

  it("finds a title that stands under a box on what it is about, whose own titles are none", async () => {
    const boxed = (title: string, line: number): Frame[] => [["《燈塔》", 40, 40, 12], ["甲|乙|丙|丁|戊|己", 40, 60, 8], [title, 40, 260, 14], [LINES[line]!, 40, 300]];
    const { read } = await make([[["木橋|漁網|麥田|郵差", 40, 60], ["2|3|4|5", 300, 60]], ...NAMES.map(boxed)]);
    expect(titles(read)).toEqual(NAMES.map((name) => `1 ${name}`));
  });

  it("tells of the page after it that looks like more of it but is not proved", async () => {
    const more: Frame[] = [["山谷|湖邊|村口", 40, 60], ["2|3|4", 300, 60]];
    const { read } = await make([[["木橋|漁網|麥田|郵差", 40, 60], ["3|4|5|6", 300, 60]], more, ...FOUR]);
    expect(read.report.find(({ code }) => code === "contents-unsure")?.pages).toEqual([2]);
    expect(listed(read)).not.toContain("山谷");
  });

  it("has a part whose name is over several lines, there and in the book, as one title", async () => {
    const list: Frame[] = [["一、|晨霧時代：|山谷的由來", 40, 60, 12], ["木橋|漁網", 40, 140], ["3|4", 300, 140], ["二、|夜色時代：|海面的燈塔", 40, 240, 12], ["麥田|郵差", 40, 320], ["6|7", 300, 320]];
    const { read, build } = await make([list, [["一　晨霧時代：|山谷的由來", 40, 200, 20]], FOUR[0]!, FOUR[1]!, [["二　夜色時代：|海面的燈塔", 40, 200, 20]], FOUR[2]!, FOUR[3]!]);
    expect(titles(read)).toEqual(["1 一　晨霧時代：山谷的由來", "2 木橋", "2 漁網", "1 二　夜色時代：海面的燈塔", "2 麥田", "2 郵差"]);
    expect((await build()).contents.map(({ title }) => title)).toContain("一　晨霧時代：山谷的由來");
  });

  it("proves a preface whose own title stands under what it is called", async () => {
    const preface: Frame[] = [["推薦序：|山谷的多元視野", 40, 60, 16], ["林溪", 40, 140, 11], [LINES[4]!, 40, 180]];
    const { read } = await make([[["推薦序－林溪|木橋|漁網|麥田|郵差", 40, 60], ["2|3|4|5|6", 300, 60]], preface, ...FOUR]);
    expect(titles(read)[0]).toBe("1 推薦序：山谷的多元視野");
  });
});

describe("a list with the numbers of its pages ahead of its titles, in parts", () => {
  const POEMS = ["木橋", "漁網", "麥田", "郵差", "燈塔", "渡口"];
  const poem = (name: string, i: number): Frame[] => [[name, 40, 60, 14], [`${LINES[i % 6]}|${LINES[(i + 1) % 6]}`, 40, 120, 10.5]];
  const divider = (name: string): Frame[] => [[name, 40, 200, 12]];
  const LIST: Frame[] = [["輯一　晨霧|4 木橋|5 漁網|輯二　夜色|7 麥田|8 郵差|輯三　細雨|10 燈塔|11 渡口|後　記", 40, 60]];
  const [a, b, c, d, e, f] = POEMS.map(poem);
  const BOOK: Frame[][] = [LIST, [], divider("輯一　晨霧"), a!, b!, divider("輯二　夜色"), c!, d!, divider("輯三　細雨"), e!, f!, poem("後記", 2)];
  const NAV = ["1 輯一　晨霧", "2 木橋", "2 漁網", "1 輯二　夜色", "2 麥田", "2 郵差", "1 輯三　細雨", "2 燈塔", "2 渡口", "1 後記"];
  const navOf = async (made: Awaited<ReturnType<typeof make>>): Promise<string[]> => (await made.build()).contents.map(({ level, title }) => `${level} ${title}`);

  it("has none of these numbers in the contents, and all parts, whose names are hardly larger than the text, and what follows them", async () => {
    expect(await navOf(await make(BOOK))).toEqual(NAV);
  });

  it("has what is set as the names of the parts are on their level, listed without a number between two pieces or not listed", async () => {
    const list = LIST.map(([text, x, y]): Frame => [text.replace("後　記", "後　記|14 石階"), x, y]);
    const pages: Frame[][] = [list, [["推薦序", 40, 60, 12], [LINES[3]!, 40, 120, 10.5]], ...BOOK.slice(2, 11), [["後記", 40, 60, 12], [LINES[2]!, 40, 120, 10.5]], [[LINES[4]!, 40, 60, 10.5]], poem("石階", 1)];
    expect(await navOf(await make(pages))).toEqual(["1 推薦序", ...NAV, "2 石階"]);
  });

  it("finds a title that print could not place, at the end of the page before", async () => {
    const moved = BOOK.map((own, i) => (i === 8 ? [...own, ["燈塔", 40, 260, 14] as Frame] : i === 9 ? own.slice(1) : own));
    const pdf = BOOK.map((own, i) => (i === 9 ? own.slice(1) : own));
    const made = await make(moved, { printed: pdf });
    expect(await navOf(made)).toEqual(NAV);
  });

  it("has none of them ahead of a title that begins with a number", async () => {
    const list = LIST.map(([text, x, y]): Frame => [text.replace("5 漁網", "5 1984年的夏天"), x, y]);
    const pages = [list, ...BOOK.slice(1)].map((own, i) => (i === 4 ? poem("1984年的夏天", 1) : own));
    expect(await navOf(await make(pages))).toEqual(NAV.map((name) => name.replace("漁網", "1984 年的夏天")));
  });

  it("reports an entry whose title is not there, though the one beside it is on the page before", async () => {
    const pages = [[["木橋|漁網|麥田|郵差", 40, 60], ["2|3|4|5", 300, 60]] as Frame[], ...FOUR];
    pages[3] = [[LINES[2]!, 40, 60]];
    const { read } = await make(pages, { printed: pages.map((own, i) => (i === 2 ? own.slice(1) : own)) });
    expect(codes(read)).toContain("contents-missed");
  });

  it("keeps the numbers that are of chapters", async () => {
    const list: Frame[] = [["1. 木橋|2. 漁網|3. 麥田|4. 郵差", 40, 60], ["3|4|5|6", 300, 60]];
    expect(await navOf(await make([list, [], ...FOUR]))).toEqual(NAMES.map((name, i) => `1 ${i + 1}.　${name}`));
  });

  it("does not take a line of the text for the name of a part", async () => {
    const said = BOOK.map((own, i) => (i === 5 ? [["輯二　夜色", 40, 60, 10.5], [LINES[0]!, 40, 100, 10.5]] as Frame[] : own));
    expect(await navOf(await make(said))).not.toContain("1 輯二　夜色");
  });
});

describe("the names of parts on master pages", () => {
  const LIST: Frame[] = [["第一部|晨霧", 40, 40, 12], ["木橋|漁網", 40, 100], ["3|4", 300, 100], ["第二部|夜色", 40, 200, 12], ["麥田|郵差", 40, 260], ["6|7", 300, 260]];
  const MASTERS: [string, number][] = [["第一部", 40], ["晨霧", 40], ["第二部", 40], ["夜色", 40]];
  const BOOK = [LIST, [], FOUR[0]!, FOUR[1]!, [], FOUR[2]!, FOUR[3]!];

  it("are titles over their pieces, in the words and order of the list, whichever line print has first", async () => {
    const { read, build } = await make(BOOK, { masters: MASTERS, extra: { 1: [["晨霧", 40, 200], ["第一部", 80, 200]], 4: [["第二部", 80, 200], ["夜色", 40, 200]] } });
    expect(titles(read)).toEqual(["1 第一部　晨霧", "2 木橋", "2 漁網", "1 第二部　夜色", "2 麥田", "2 郵差"]);
    expect(read.leftOut.filter(({ reason }) => reason === "master")).toEqual([]);
    const { report } = await build();
    expect(report.filter(({ level }) => level === "red").map(({ code }) => code)).toEqual(["cover-missing"]);
  });

  it("may share a word on a master of each, with nothing else taken out of the report", async () => {
    const list: Frame[] = [["PART|ONE", 40, 40, 12], ["木橋|漁網", 40, 100], ["3|4", 300, 100], ["PART|TWO", 40, 200, 12], ["麥田|郵差", 40, 260], ["6|7", 300, 260]];
    const { read } = await make([list, ...BOOK.slice(1)], { masters: [["PART", 40], ["ONE", 40], ["PART", 40], ["TWO", 40], ["湖邊", 40]], extra: { 1: [["PARTONE", 40, 200]], 4: [["PARTTWO", 40, 200]] } });
    expect(titles(read).filter((title) => title.includes("PART"))).toHaveLength(2);
    expect(read.leftOut.filter(({ reason }) => reason === "master").map(({ text }) => text)).toEqual(["湖邊"]);
  });

  it("are heads where several pages say so, or where there is text too", async () => {
    const said: Frame[] = [["第一部晨霧", 40, 200]];
    const twice = await make([...BOOK, []], { masters: MASTERS, extra: { 1: said, 7: said } });
    expect(titles(twice.read)).not.toContain("1 第一部　晨霧");
    const over = await make([LIST, [[LINES[5]!, 40, 300]], ...BOOK.slice(2)], { masters: MASTERS, extra: { 1: said } });
    expect(titles(over.read)).not.toContain("1 第一部　晨霧");
  });
});

describe("a slash at the end of titles", () => {
  const build = async (names: string[]) => (await (await make([[[names.join("|"), 40, 60], ["2|3|4|5", 300, 60]], ...names.map((name, i) => page(name, i))])).build()).contents.map(({ title }) => title);
  it("is left out of the contents where several have it, and is there where one does", async () => {
    expect(await build(["木橋/", "漁網/", "麥田/", "郵差"])).toEqual(["木橋", "漁網", "麥田", "郵差"]);
    expect((await build(["木橋/", "漁網", "山谷／麥田", "郵差"]))[2]).toBe("山谷／麥田");
  });
});

describe("what follows the last piece of a part on the list", () => {
  /** The list has its pieces 20 apart, and `last` after them so far down. */
  const levelOf = async (names: string[], y: number, last = "雪地"): Promise<string | undefined> => {
    const list: Frame[] = [["附錄", 40, 40, 12], [names.join("|"), 40, 80], ["3|4|5", 300, 80], [last, 40, y], ["6", 300, y]];
    const { read } = await make([list, [["附錄", 40, 200, 20]], ...names.map((name, i) => page(name.replace(/^\d\. /, ""), i)), page(last.replace(/^\d\. /, ""), 3)]);
    return titles(read).at(-1);
  };
  const NUMBERED = ["1. 木橋", "2. 漁網", "3. 麥田"];

  it("is of no part where it alone has no number and stands well apart", async () => {
    expect(await levelOf(NUMBERED, 160)).toBe("1 雪地");
  });

  it("is of the part where only one of the two is so", async () => {
    expect(await levelOf(NUMBERED, 140)).toBe("2 雪地");
    expect(await levelOf(["木橋", "漁網", "麥田"], 160)).toBe("2 雪地");
    expect(await levelOf(NUMBERED, 160, "4. 雪地")).toMatch(/^2 /);
  });
});

describe("a head with a title and the one under it", () => {
  it("is left out though one page alone has it, and stays where one half is no title", async () => {
    const book = async (head: string) => (await make([[["木橋", 40, 200, 16], ["林中的漁網", 40, 230, 14], [LINES[0]!, 40, 270]], [[head, 200, 30, 8], [LINES[1]!, 40, 200]], ...[2, 3, 4].map((i): Frame[] => [[LINES[i]!, 40, 200]])])).read;
    expect((await book("木橋｜林中的漁網")).leftOut).toContainEqual(expect.objectContaining({ reason: "running-head", text: "木橋｜林中的漁網" }));
    expect((await book("木橋｜湖邊的舊事")).leftOut).toEqual([]);
  });
});
