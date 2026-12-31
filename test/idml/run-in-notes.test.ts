import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { buildIdmlWith } from "../../src/idml/build.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import { readIdml } from "../../src/idml/read.js";
import { textOf } from "../../src/idml/stories.js";
import { fakePdf, makeIdml, para, run } from "../helpers/make-idml.js";

const LINES = ["晨霧籠罩山谷，牧人趕着羊群走過木橋，遠處傳來鐘聲。", "細雨落在屋簷，孩子數着鐘聲等候天亮，直到雨停。", "林間小路通向湖邊，船夫收起了漁網，慢慢划船回家。", "夜色漸深，燈塔的光掃過平靜的海面，海鷗已經睡了。", "春風吹過麥田，農夫在田埂上歇息，看着遠處的山。", "秋天的果園滿是香氣，孩子提着籃子跑過石板小路。", "冬夜的火爐旁邊，祖母說着多年以前渡口的故事。", "清早的市集人來人往，漁夫把鮮魚排在木板上面。"];
const RAISED = 'Position="Superscript"';
/** A paragraph with some marks in it, each after so many letters more. */
const marked = (at: number, numbers: (number | string)[]): string => numbers.reduce<string>((sum, n, i) => `${sum}<Content>${LINES[at]!.slice(i * 3, i * 3 + 3)}</Content>${run(String(n), RAISED)}${run("")}`, "") + `<Content>${LINES[at]!.slice(numbers.length * 3)}</Content>`;
const plain = (at: number, numbers: (number | string)[]): string => numbers.map((n, i) => LINES[at]!.slice(i * 3, i * 3 + 3) + n).join("") + LINES[at]!.slice(numbers.length * 3);
/** Notes one after another in one paragraph, each number raised. */
const notes = (all: [number | string, string][], isRaised = true): string => all.map(([n, text]) => `</CharacterStyleRange><CharacterStyleRange PointSize="8" FontStyle="Bold" ${isRaised ? RAISED : ""}><Content>${n}</Content></CharacterStyleRange><CharacterStyleRange PointSize="8"><Content> ${text}</Content>`).join("");

/** Spreads whose text goes from the left page to the right, where the notes of both are in a frame over it. */
async function spreads(all: { left: string[]; right: string[]; print: [string[], string[]]; note: string; said: string }[]) {
  const stories: Record<string, string> = {};
  const items: Parameters<typeof makeIdml>[0]["items"] = [];
  all.forEach(({ left, right, note }, i) => {
    stories[`t${i}`] = [...left, ...right].map((one) => para(one)).join("");
    stories[`n${i}`] = para(note, { size: 8, style: "note" });
    items.push({ page: 2 * i, story: `t${i}`, box: [40, 300, 360, 560], id: `a${i}`, next: `b${i}` }, { page: 2 * i + 1, story: `t${i}`, box: [40, 200, 360, 560], id: `b${i}`, previous: `a${i}` }, { page: 2 * i + 1, story: `n${i}`, box: [40, 40, 360, 120] });
  });
  const pdf = fakePdf(all.map(({ print: [left, right], said }) => [...left.map((line, y): [number, number, string] => [40, 320 + 30 * y, line]), [440, 60, said] as [number, number, string], ...right.map((line, y): [number, number, string] => [440, 220 + 30 * y, line])]), { isSpread: true });
  const read = await readIdml({ idml: await makeIdml({ pages: 2 * all.length, isFacing: true, stories, items, styles: '<ParagraphStyle Self="ParagraphStyle/note" Name="note"/>' }), pdf });
  const build = async () => buildIdmlWith({ book: read, pdf, meta: { title: "測試書", author: "作者" } } as Parameters<typeof buildIdmlWith>[0], await nodeImageProcessor());
  const html = async (): Promise<string> => {
    const zip = await JSZip.loadAsync((await build()).epub);
    return (await Promise.all(Object.keys(zip.files).filter((one) => /chapter_\d+\.xhtml$/.test(one)).sort().map((one) => zip.file(one)!.async("string")))).join("").replace(/<[^>]*>/g, "");
  };
  return { build, html, read, texts: read.paragraphs.map(textOf), notes: read.paragraphs.flatMap(({ inlines }) => inlines.flatMap((one) => (one.kind === "note" ? [read.notes.get(one.id)!.map(textOf).join("|")] : []))), codes: read.report.map(({ code, level }) => `${level} ${code}`) };
}
const spread = (left: (number | string)[], right: (number | string)[], own: [number | string, string][], isRaised = true, from = 0) => ({
  left: [marked(from, left), LINES[from + 1]!], right: [marked(from + 2, right), LINES[from + 3]!], print: [[plain(from, left), LINES[from + 1]!], [plain(from + 2, right), LINES[from + 3]!]] as [string[], string[]],
  note: notes(own, isRaised), said: own.map(([n, text]) => `${n} ${text}`).join(""),
});
const TWO: [number, string][] = [[1, "Bridge，村口的木橋。"], [2, "有「漁夫之塔」之稱的燈塔。"]];

describe("notes one after another in a paragraph over the text of the right page", () => {
  it("are each of their own mark", async () => {
    const { build, notes: own, texts, codes } = await spreads([spread([1], [2], TWO)]);
    expect(own).toEqual(["Bridge，村口的木橋。", "有「漁夫之塔」之稱的燈塔。"]);
    expect(texts.join("")).not.toContain("村口的木橋");
    expect(codes).toContain("green typed-notes-linked");
    expect((await build()).report.filter(({ code }) => code === "conservation-failed" || code === "notes-moved")).toEqual([]);
  });

  it("are told of in red where words of them are lost", async () => {
    const { read } = await spreads([spread([1], [2], TWO)]);
    const words = read.partedNotes!.flat();
    expect(words).toHaveLength(2);
    const [, note] = [...read.notes.values()];
    note![0]!.inlines = note![0]!.inlines.slice(0, -1);
    const { build } = { build: async () => buildIdmlWith({ book: read, pdf: fakePdf([[], []]), meta: { title: "測試書", author: "作者" } } as Parameters<typeof buildIdmlWith>[0], await nodeImageProcessor()) };
    expect((await build()).report.find(({ code }) => code === "conservation-failed")).toMatchObject({ level: "red" });
  });

  it("are so where there are seven, or the next spread goes on", async () => {
    const seven = Array.from({ length: 7 }, (_, i): [number, string] => [i + 1, `山谷的第${"一二三四五六七"[i]}座橋。`]);
    const made = await spreads([spread([1, 2, 3, 4], [5, 6, 7], seven), spread([8], [9], [[8, "湖邊的燈塔。"], [9, "渡口的小船。"]], true, 4)]);
    expect(made.notes).toEqual([...seven.map(([, text]) => text), "湖邊的燈塔。", "渡口的小船。"]);
  });

  it("are of the marks on their own sheet, where the one before begins from 1 too", async () => {
    const made = await spreads([spread([1], [2], TWO), spread([1, 2], [3], [[1, "山谷。"], [2, "湖邊。"], [3, "渡口。"]], true, 4)]);
    expect(made.notes).toEqual([...TWO.map(([, text]) => text), "山谷。", "湖邊。", "渡口。"]);
    expect(made.codes.filter((code) => code.startsWith("yellow") && code.includes("note"))).toEqual([]);
  });

  it("do not part the text, and are told of, where the text has no mark of them", async () => {
    const { html, codes, notes: own } = await spreads([spread([], [], TWO)]);
    expect(own).toEqual([]);
    const said = await html();
    expect(said.indexOf("村口的木橋")).toBeGreaterThan(said.indexOf(LINES[3]!.slice(0, 8)));
    expect(codes).toContain("yellow typed-notes-loose");
  });

  it("are not parted at a power, a number that is not raised, or one the text has no mark of", async () => {
    const [area] = (await spreads([spread([1], [2], [[1, "木橋長 30 m"], [2, "，寬一步。"]])])).notes;
    expect(area).toBe("木橋長 30 m2 ，寬一步。".replace("m2 ", "m2 "));
    expect((await spreads([spread([1], [3], TWO)])).notes[0]).toContain("漁夫之塔");
    const flat = `${notes([[1, "木橋建於村口。"]])}</CharacterStyleRange><CharacterStyleRange PointSize="8"><Content>2 月落成。</Content>`;
    const { notes: [whole] } = await spreads([{ ...spread([1], [2], TWO), note: flat, said: "1 木橋建於村口。2 月落成。" }]);
    expect(whole).toBe("木橋建於村口。2 月落成。");
  });
});
