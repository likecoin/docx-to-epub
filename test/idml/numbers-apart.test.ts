import { describe, expect, it } from "vitest";
import { buildIdmlWith } from "../../src/idml/build.js";
import { titleInfos } from "../../src/idml/headings.js";
import { readIdml } from "../../src/idml/read.js";
import { textOf } from "../../src/idml/stories.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import { fakePdf, makeIdml, para, type BookSpec } from "../helpers/make-idml.js";
import { LINES } from "../helpers/make-book.js";

/** A frame with its lines, which print has there too, unless it has them as `print` says. */
type Frame = { text: string; x: number; y: number; size?: number; print?: [number, number, string][] };
async function make(pages: Frame[][]) {
  const spec: BookSpec = { pages: pages.length, stories: {}, items: [] };
  pages.forEach((frames, page) => frames.forEach(({ text, x, y, size = 10 }, i) => {
    const lines = text.split("|");
    spec.stories[`s${page}x${i}`] = lines.map((line) => para(line, { size })).join("");
    spec.items.push({ page, story: `s${page}x${i}`, box: [x, y - 10, 380, y + 20 * lines.length] });
  }));
  const pdf = fakePdf(pages.map((frames) => frames.flatMap(({ text, x, y, print }) => print ?? text.split("|").map((line, i): [number, number, string] => [x, y + 20 * i, line]))));
  const read = await readIdml({ idml: await makeIdml(spec), pdf });
  return { read, texts: read.paragraphs.map(textOf), build: async () => buildIdmlWith({ book: read, pdf, meta: { title: "測試書", author: "作者" } } as Parameters<typeof buildIdmlWith>[0], await nodeImageProcessor()) };
}
const text = (i: number): Frame => ({ text: `${LINES[i % 4]}|${LINES[(i + 1) % 4]}`, x: 40, y: 200 });
/** A title with a gap in it, and its number in a frame over that, or at another place. */
const hollow = (name: string, n: string, at: [number, number] = [56, 60]): Frame[] => [
  { text: `第\u3000章\u3000${name}`, x: 40, y: 60, size: 14, print: [[40, 60, "第"], [75, 60, "章"], [100, 60, name]] },
  { text: n, x: at[0], y: at[1], size: 12 },
];
const NAMES = ["木橋", "漁網", "麥田"];
const book = (at?: [number, number]): Frame[][] => NAMES.map((name, i) => [...hollow(name, `${i + 10}`, at), text(i)]);

describe("the number of a chapter in a frame of its own", () => {
  it("goes into the gap of its title where print has it there, and nothing is told of as lost or unproved", async () => {
    const { read, texts, build } = await make(book());
    expect(texts.filter((one) => one.startsWith("第"))).toEqual(["第10章\u3000木橋", "第11章\u3000漁網", "第12章\u3000麥田"]);
    expect(texts.some((one) => /^\d+$/.test(one))).toBe(false);
    const codes = [...read.report, ...(await build()).report].map(({ code }) => code);
    for (const code of ["conservation-failed", "pdf-unproved", "sections-unsure"]) expect(codes).not.toContain(code);
  });

  it("stays where it is when print has it elsewhere, and is told of", async () => {
    const { read, texts } = await make(book([300, 60]));
    expect(texts.filter((one) => one.startsWith("第"))).toEqual(NAMES.map((name) => `第\u3000章\u3000${name}`));
    expect(texts).toEqual(expect.arrayContaining(["10", "11", "12"]));
    expect(read.report.map(({ code }) => code)).toContain("sections-unsure");
  });

  it("opens its page where the file has the number first, and is of no more words than the number", async () => {
    const first = await make(NAMES.map((name, i) => [...hollow(name, `${i + 10}`).reverse(), text(i)]));
    expect(first.read.paragraphs.filter((one) => textOf(one).startsWith("第")).map(({ opensPage }) => opensPage)).toEqual([true, true, true]);
    const { texts } = await make(["一", "二", "三"].map((n, i) => [...hollow(NAMES[i]!, `第十${n}章`), text(i)]));
    expect(texts.some((one) => one.startsWith("第第"))).toBe(false);
  });

  it("is told of as the same words where whoever wrote it is after a tab in the title", async () => {
    const pages = NAMES.map((name, i) => {
      const [title, number] = hollow(name, `${i + 10}`);
      return [{ ...title!, text: `${title!.text}\t文／林溪`, print: [...title!.print!, [250, 60, "文／林溪"] as [number, number, string]] }, number!, text(i)];
    });
    const { texts, build } = await make(pages);
    expect(texts.some((one) => one.startsWith("第10章"))).toBe(true);
    expect((await build()).report.map(({ code }) => code)).not.toContain("conservation-failed");
  });

  it("is of the same words as the file where the title has a dash that is written another way", async () => {
    const { texts, build } = await make(NAMES.map((name, i) => [...hollow(`${name}──河流`, `${i + 10}`), text(i)]));
    expect(texts.some((one) => one.startsWith("第10章"))).toBe(true);
    expect((await build()).report.map(({ code }) => code)).not.toContain("conservation-failed");
  });

  it("stays where it is when two stand there", async () => {
    const { texts } = await make(NAMES.map((name, i) => [...hollow(name, `${i + 10}`), { text: ["7", "3", "8"][i]!, x: 64, y: 60, size: 12 }, text(i)]));
    expect(texts.some((one) => /^第\d/.test(one))).toBe(false);
  });
});

describe("a list with the numbers of its pages ahead of titles that the book numbers in digits", () => {
  const titled = (name: string, i: number, size = 14): Frame[] => [{ text: name, x: 40, y: 60, size }, text(i)];
  const ENTRIES = ["4 第一章 木橋", "5 第二章 漁網", "6 間奏 燈塔", "7 第三章 麥田的啟示", "8 第四章 郵差"];
  /** The last two entries stand apart from the chapters by this much. */
  const list = (gap: number): Frame[] => [
    { text: `2 推薦序|第一部\u3000上坡路|${ENTRIES.join("|")}`, x: 40, y: 60 },
    { text: "9 渡口的守則|10 後記", x: 40, y: 60 + 20 * 6 + gap },
  ];
  const pages = (gap: number): Frame[][] => [
    list(gap), titled("《山谷》推薦序", 0), [{ text: "第1部\u3000上坡路", x: 40, y: 200, size: 24 }],
    titled("第1章\u3000木橋", 1), titled("第2章\u3000漁網", 2), titled("間奏\u3000燈塔", 3), titled("第3章\u3000麥田的啓示", 0), titled("第4章\u3000郵差", 1),
    titled("渡口的守則", 2), titled("後記", 3),
  ];
  const CHAPTERS = ["第一章\u3000木橋", "第二章\u3000漁網", "間奏\u3000燈塔", "第三章\u3000麥田的啓示", "第四章\u3000郵差"];

  it("is known, left out, and gives the levels and the names of the contents", async () => {
    const { read, build } = await make(pages(50));
    expect(read.contents.size).toBe(9);
    expect(titleInfos(read).filter(({ headingLevel }) => headingLevel).map(({ text }) => text)).toContain("第1章\u3000木橋");
    const { contents, report } = await build();
    expect(contents.map(({ level, title }) => `${level} ${title}`)).toEqual(["1 推薦序", "1 第一部\u3000上坡路", ...CHAPTERS.map((name) => `2 ${name}`), "1 渡口的守則", "1 後記"]);
    const codes = report.map(({ code }) => code);
    expect(codes).not.toContain("contents-unmatched");
    // One letter of a name is written another way.
    expect(report.find(({ code }) => code === "contents-differs")?.detail).toContain("麥田的啓示");
  });

  it("is known though the number of a chapter is on a line of its own", async () => {
    const list: Frame[] = [{ text: "2 第一章 木橋|3 第二章 漁網|4 第三章 麥田", x: 40, y: 60 }];
    const { read } = await make([list, ...NAMES.map((name, i): Frame[] => [{ text: `第|${"一二三"[i]}|章|${name}`, x: 40, y: 60, size: 14 }, text(i)])]);
    expect(read.contents.size).toBe(3);
  });

  it("has the afterwords to two books that it names without a page", async () => {
    const two = ["《山谷》後記", "《河流》後記"];
    const own = pages(50);
    own[0]![1]!.text = `9 渡口的守則|${two.join("|")}`;
    own.splice(-1, 1, ...two.map((name, i) => titled(name, i, 10)));
    const { read } = await make(own);
    expect(read.infos.filter(({ text, headingLevel }) => headingLevel === 1 && two.includes(text)).map(({ text }) => text)).toEqual(two);
  });

  it("has what follows the last chapter in the part where the list does not set it apart", async () => {
    const { contents } = await (await make(pages(20))).build();
    expect(contents.find(({ title }) => title === "渡口的守則")?.level).toBe(2);
  });
});

describe("whoever wrote a piece, on the line of its title", () => {
  const WRITER = "林溪（詩人、譯者）";
  const book = (gap: string, listed = "3 山谷的鐘聲     林溪"): Frame[][] => [
    [{ text: `2 木橋|${listed}|4 漁網|5 麥田`, x: 40, y: 60 }], ...["木橋", `山谷的鐘聲${gap}${WRITER}`, "漁網", "麥田"].map((name, i): Frame[] => [{ text: name, x: 40, y: 60, size: 12 }, text(i)]),
  ];

  it("is parted from it where a wide gap is between them and the list has just the two", async () => {
    const { read, texts } = await make(book("          "));
    expect(texts).toEqual(expect.arrayContaining(["山谷的鐘聲", WRITER]));
    expect(read.infos.find(({ text }) => text === "山谷的鐘聲")?.headingLevel).toBe(1);
    expect(read.infos.find(({ text }) => text === WRITER)?.headingLevel).toBe(0);
  });

  it("stays with it where the gap is no wider than a space, or the list does not have them so", async () => {
    for (const made of [await make(book(" ")), await make(book("          ", "3 鐘聲"))]) expect(made.texts).not.toContain(WRITER);
  });

  it("is no title under each of several that one line of page numbers is for", async () => {
    const names = [["木橋", "林溪"], ["漁網", "陳山"], ["麥田", "黃河"]];
    const { read } = await make([
      [{ text: names.map((one) => one.join("     ")).join("|"), x: 40, y: 60 }, { text: "2 3 4", x: 300, y: 60 }],
      ...names.map(([name, writer], i): Frame[] => [{ text: name!, x: 40, y: 60, size: 12 }, { text: `${writer}（詩人）`, x: 40, y: 90, size: 12 }, text(i)]),
    ]);
    expect(read.contents.size).toBe(4);
    expect(read.infos.filter(({ text, headingLevel }) => headingLevel && /詩人/.test(text))).toEqual([]);
  });

  it("is no title on a line of its own under that, as the list names them after it", async () => {
    const pages = book("").map((own, i): Frame[] => (i === 2 ? [{ text: "山谷的鐘聲", x: 40, y: 60, size: 12 }, { text: WRITER, x: 40, y: 90, size: 12 }, text(1)] : own));
    const { read } = await make(pages);
    expect(read.infos.find(({ text }) => text === WRITER)?.headingLevel).toBe(0);
  });
});
