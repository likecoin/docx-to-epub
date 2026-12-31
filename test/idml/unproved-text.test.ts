import { describe, expect, it } from "vitest";
import { buildIdmlWith } from "../../src/idml/build.js";
import { readIdml } from "../../src/idml/read.js";
import { textOf } from "../../src/idml/stories.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import { fakePdf, makeIdml, para } from "../helpers/make-idml.js";

const REST = ["晨霧籠罩山谷，牧人趕着羊群走過木橋，遠處傳來了村口的鐘聲和孩子的笑聲。", "細雨落在屋簷，孩子數着鐘聲等候天亮，農夫在田埂上歇息，等候雨水停下。", "林間小路通向湖邊，船夫收起了漁網，把小船繫在岸邊的老榕樹下，然後回家。"];

/** A chapter with some paragraphs, all set in alike, in a book whose PDF has letters or only their outlines. */
async function chapter(lines: string[], hasLetters = false) {
  const all = [...lines, ...REST];
  const pdf = fakePdf([hasLetters ? ["第一章　山谷", ...all].map((line, i): [number, number, string] => [40, 60 + 20 * i, line]) : []]);
  const idml = await makeIdml({
    pages: 1, styles: '<ParagraphStyle Self="ParagraphStyle/內文" Name="內文" FirstLineIndent="20"/><ParagraphStyle Self="ParagraphStyle/標題1" Name="標題1" PointSize="18"/>',
    stories: { text: [para("第一章　山谷", { size: 18, style: "標題1" }), ...all.map((line) => para(line, { style: "內文" })), para("第二章　湖邊", { size: 18, style: "標題1" }), ...REST.map((line) => para(`${line}第二天也一樣。`, { style: "內文" }))].join("") }, items: [{ page: 0, story: "text", box: [40, 40, 240, 500] }],
  });
  const read = await readIdml({ idml, pdf });
  const { report } = await buildIdmlWith({ book: read, pdf, meta: { title: "測試書", author: "作者" } } as Parameters<typeof buildIdmlWith>[0], await nodeImageProcessor());
  return { texts: read.paragraphs.map(textOf), report };
}

describe("a sentence in two paragraphs, where the PDF has no letters", () => {
  const FIRST = "多年以後，村裡的人仍然記得這個故事，故事的主角";
  const codes = ({ report }: Awaited<ReturnType<typeof chapter>>): string[] => report.map(({ code }) => code).filter((code) => code.startsWith("sentence"));

  it("is one where something has to follow the first", async () => {
    for (const [first, second] of [[`${FIRST}就是`, "住在燈塔的老人。"], [`${FIRST}叫`, "山谷。"], ["牧人說，故事的主角叫", "山谷。"], [`${FIRST}來了，`, "帶着漁網和船槳。"]] as const) {
      const made = await chapter([first, second]);
      expect(made.texts).toContain(first + second);
      expect(codes(made)).toEqual(["sentences-joined-unseen"]);
    }
  });

  it("stays in two and is told of by its chapter and words, not by a page, where nothing is sure", async () => {
    const made = await chapter([`${FIRST}出現`, "在村口的木橋旁邊。"]);
    expect(made.texts).toContain(`${FIRST}出現`);
    const found = made.report.find(({ code }) => code === "sentence-unjoined");
    expect(found).toMatchObject({ level: "yellow", detail: "「第一章 山谷」：「⋯⋯仍然記得這個故事，故事的主角出現」／「在村口的木橋旁邊。」" });
    expect(found).not.toHaveProperty("pages");
  });

  it("is none in verse, where the first ends whole, or before a line of a list", async () => {
    for (const lines of [["去年今日，木橋中，", "漁網，桃花相映紅。"], [`${FIRST}來了。`, "帶着漁網和船槳。"], [`${FIRST}有，`, "1. 牧人，漁網。"]]) {
      const made = await chapter(lines);
      expect(made.texts).toEqual(expect.arrayContaining(lines));
      expect(codes(made)).toEqual([]);
    }
  });

  it("is left to what print shows where the PDF has letters", async () => {
    expect(codes(await chapter([`${FIRST}叫`, "山谷。"], true))).toEqual([]);
  });
});

describe("the number of a note that has none", () => {
  const TEXT = ["晨霧籠罩山谷，牧人趕着羊群走過木橋➊。", "細雨落在屋簷➋，孩子數着鐘聲等候天亮。", "林間小路通向湖邊，船夫收起了漁網➌。"];
  const told = async (lines: string[]) => (await chapter(lines, true)).report.filter(({ code }) => code.startsWith("note-"));

  it("stays and is told of once, by its page and what is before it", async () => {
    const [found, ...more] = await told(TEXT);
    expect(more).toEqual([]);
    expect(found).toMatchObject({ level: "yellow", code: "note-mark-alone", pages: [1] });
    expect(found!.detail!.split("\n")[1]).toBe("PDF 第 1 頁：➋，「細雨落在屋簷」之後");
  });

  it("is none where the numbers list what the text says", async () => {
    expect(await told(["牧人帶了➊木橋的圖、➋漁網和➌船槳。"])).toEqual([]);
    expect(await told(["➊　木橋", "➋　漁網", "➌　船槳"])).toEqual([]);
    expect(await told(["晨霧籠罩山谷，牧人走過木橋➋。"])).toEqual([]);
  });
});
