import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { buildIdmlWith } from "../../src/idml/build.js";
import { joinTitles, lineAfterTitle, partTitle } from "../../src/idml/broken-titles.js";
import { isQuotation, titleInfos } from "../../src/idml/headings.js";
import { dropQuotations } from "../../src/idml/plain-titles.js";
import { readIdml, type IdmlBook } from "../../src/idml/read.js";
import { labelsByGroup, numbersUnder } from "../../src/idml/settled-labels.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import { fakePdf, makeIdml, para } from "../helpers/make-idml.js";

const TEXT = "晨霧籠罩山谷，牧人趕着羊群走過木橋，孩子在後面數着遠處傳來的悠長鐘聲。";
/** A line of a page: "#" before the name of a chapter, "-" before a small line, "=" before a large number; "" is text. */
const SIZES: Record<string, number> = { "#": 19, "-": 9, "=": 37 };
async function make(pages: string[][]): Promise<{ read: IdmlBook; pdf: ReturnType<typeof fakePdf> }> {
  const sizeOf = (line: string): number => SIZES[line[0] ?? ""] ?? 10;
  const plain = (line: string): string => (line[0]! in SIZES ? line.slice(1) : line || TEXT);
  const pdf = fakePdf(pages.map((lines) => lines.map((line, i): [number, number, string] => [40, 60 + i * 40, line ? plain(line) : TEXT])));
  const read = await readIdml({ idml: await makeIdml({ pages: pages.length, stories: Object.fromEntries(pages.map((lines, i) => [`s${i}`, lines.map((line) => (line ? para(plain(line), { size: sizeOf(line) }) : para(TEXT, { size: 10 }))).join("")])), items: pages.map((_, page) => ({ page, story: `s${page}`, box: [40, 40, 400, 580] as [number, number, number, number] })) }), pdf });
  return { read, pdf };
}
const titles = (book: IdmlBook): string[] => titleInfos(book).filter(({ headingLevel }) => headingLevel).map(({ headingLevel, text }) => `${headingLevel} ${text}`);
const PAGES = [["#山谷的清晨", "-牧人的小路", "=1", "", ""], ["#木橋的午後", "-船夫的舊事", "=2", "", ""], ["#燈塔的夜晚", "-漁網上的星", "=3", "", ""], ["#渡口的細雨", "-遠處的鐘聲", "=4", "", ""]];

describe("the numbers under the names of chapters", () => {
  it("are one title with them and the small line between, and come first in the contents", async () => {
    const { read, pdf } = await make(PAGES);
    expect(titles(read)).toEqual(["1 1　山谷的清晨　牧人的小路", "1 2　木橋的午後　船夫的舊事", "1 3　燈塔的夜晚　漁網上的星", "1 4　渡口的細雨　遠處的鐘聲"]);
    const { epub, contents, report } = await buildIdmlWith({ book: read, pdf, meta: { title: "書", author: "甲" } as never }, await nodeImageProcessor());
    expect(contents[0]!.title).toBe("1　山谷的清晨　牧人的小路");
    const zip = await JSZip.loadAsync(epub);
    const html = (await Promise.all(Object.values(zip.files).filter(({ name }) => name.endsWith(".xhtml")).map((file) => file.async("string")))).join("");
    expect(html).toMatch(/<h1[^>]*>山谷的清晨<br\/><span class="title-part-0em50">牧人的小路<\/span><br\/><span class="title-part-1em50">1<\/span><\/h1>/);
    expect(report.map(({ code }) => code)).toContain("subtitles-joined");
  });

  it("are below the name where someone parts them, and no answer of a model makes them titles again", async () => {
    const { read } = await make(PAGES);
    const [[first, line], number] = [[...read.joined][0]!, [...read.joined][1]![1]];
    expect(labelsByGroup(read, [{ index: line, role: "h1" }, { index: number, role: "h1" }])).toEqual([]);
    expect(partTitle(read, first)).toEqual([line, number]);
    expect(titles(read).slice(0, 4)).toEqual(["1 山谷的清晨", "1 牧人的小路", "2 1", "1 2　木橋的午後　船夫的舊事"]);
    expect(numbersUnder(read, [{ index: first, role: "h2" }])).toContainEqual({ index: number, role: "h3" });
    // They go together again, a line at a time.
    for (const at of [line, number]) {
      expect(lineAfterTitle(read, first)).toBe(at);
      joinTitles(read, first, at);
    }
    expect([titles(read)[0], read.sections.size]).toEqual(["1 1　山谷的清晨　牧人的小路", 0]);
    // Parted once more, each is what it was the first time.
    expect(partTitle(read, first, new Set([line, number]))).toEqual([line, number]);
    expect([titles(read).slice(0, 3), [...read.sections]]).toEqual([["1 山谷的清晨", "1 牧人的小路", "2 1"], [number]]);
  });

  it("have a line of their own once they are joined again, though nothing wider than the name is on its page", async () => {
    const { read } = await make(PAGES.flatMap(([name, , number]) => [[name!, number!], ["", "", ""]]));
    const [first, number] = [...read.joined][0]!;
    expect(partTitle(read, first)).toEqual([number]);
    joinTitles(read, first, number);
    expect(read.gaps.has(number)).toBe(false);
  });

  it("leave whoever wrote a chapter, an epigraph and a line of few chapters alone", async () => {
    const under = async (lines: string[]): Promise<string[]> => titles((await make(PAGES.map(([name, , ...rest], i) => [name!, ...(lines[i] ? [`-${lines[i]}`] : []), ...rest]))).read);
    const bare = ["1 1　山谷的清晨", "1 2　木橋的午後", "1 3　燈塔的夜晚", "1 4　渡口的細雨"];
    expect(await under(["林溪（作家）", "陳谷（詩人）", "王渡（牧人）", "李橋（船夫）"])).toEqual(bare);
    expect(await under(["風起了。", "雨停了。", "天亮了。", "夜深了。"])).toEqual(bare);
    expect(await under(["牧人的小路"])).toEqual(bare);
  });

  it("put what has none between two in a row within the chapter before it", async () => {
    const pages = [...PAGES.slice(0, 2), ["#牧羊人的歌", "-收在舊作", "", ""], ...PAGES.slice(2), ["#最後的話", ""]];
    const { read } = await make([["#寫在前面", ""], ...pages]);
    expect(titles(read).map((title) => title.split("　")[0])).toEqual(["1 寫在前面", "1 1", "1 2", "2 牧羊人的歌", "1 3", "1 4", "1 最後的話"]);
    const song = read.infos.find(({ text }) => text === "牧羊人的歌")!.index;
    expect(labelsByGroup(read, [{ index: song, role: "h1" }])).toEqual([]);
  });

  it("are of sections where a chapter has several, or they miss one", async () => {
    const several = PAGES.map(([name, , , ...rest]) => [name!, "=1", ...rest, "=2", ""]);
    expect((await make(several)).read.counted!.titles.size).toBe(0);
    expect((await make(PAGES.filter((_, i) => i !== 1))).read.counted!.titles.size).toBe(0);
  });
});

describe("a quotation", () => {
  it("is one that goes on over its line or says who said it, not a title with a word in quotes", () => {
    expect(["「風起了。」—— 林溪", "“The wind rises.” – Lin", "「風是一條"].map(isQuotation)).toEqual([true, true, true]);
    expect(["「風」的意義", "「牧人」——山谷的故事", "「你要走嗎？」", "山谷「風」"].map(isQuotation)).toEqual([false, false, false, false]);
  });

  it("is a title where its quotes close on the next line", async () => {
    const { read } = await make([["#「在渡口等船的", "#那個早上」", "", ""], ["#木橋的午後", "", ""]]);
    expect(titles(read)[0]).toBe("1 「在渡口等船的　那個早上」");
  });

  it("is told of where the name of its style calls it a title", () => {
    const infos = [["正文", "「風起了。」—— 林溪"], ["標題1", "「雨停了。」—— 林溪"]].map(([styleName, text], index) => ({ index, styleName, text, headingLevel: 2 })) as never[];
    expect([...dropQuotations(infos, new Set(), new Map(), new Map())]).toEqual([1]);
  });

  it("is neither a title nor a line that may be one", async () => {
    const { read } = await make([["#山谷的清晨", "#「風起了。」—— 林溪", "", ""], ["#木橋的午後", "#「風是一條", "", ""]]);
    expect(titles(read)).toEqual(["1 山谷的清晨", "1 木橋的午後"]);
    expect(read.possible).toEqual([]);
    const at = read.infos.find(({ text }) => text.includes("林溪"))!.index;
    expect(labelsByGroup(read, [{ index: at, role: "h2" }])).toEqual([]);
  });
});
