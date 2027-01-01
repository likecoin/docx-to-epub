import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { Footnotes } from "../../src/build/footnotes.js";
import { buildIdmlWith } from "../../src/idml/build.js";
import { readIdml } from "../../src/idml/read.js";
import { textOf } from "../../src/idml/stories.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import { fakePdf, makeIdml, para, type BookSpec } from "../helpers/make-idml.js";

const LINES = ["晨霧籠罩山谷，牧人趕着羊群走過木橋。", "細雨落在屋簷，孩子數着鐘聲等候天亮。", "林間小路通向湖邊，船夫收起了漁網。", "夜色漸深，燈塔的光掃過平靜的海面。", "春風吹過麥田，農夫在田埂上歇息。", "雪停之後，郵差踏着腳印走進村口。"];
const meta = { title: "測試書", author: "作者" } as Parameters<typeof buildIdmlWith>[0]["meta"];
/** A number over the line that is but a little smaller than the text. */
const SLIGHT = 'PointSize="8.5" BaselineShift="4"';
const set = (text: string, attributes = 'PointSize="10"'): string => `</CharacterStyleRange><CharacterStyleRange ${attributes}><Content>${text}</Content>`;
const marked = (at: number, n: number | string, before = LINES[at]!.slice(0, 6), attributes = SLIGHT): string =>
  `<Content>${before}</Content>${set(String(n), attributes)}${set(LINES[at]!.slice(6))}`;

interface Text {
  /** The paragraphs on each page that it goes on over. */
  on: [page: number, y: number, lines: string[]][];
  size?: number;
  x?: number;
  width?: number;
}
const bare = (text: string): string => text.replace(/<[^>]*>/g, "");

async function book(pages: number, texts: Text[]) {
  const spec: BookSpec = { pages, stories: {}, items: [] };
  const print: [number, number, string][][] = Array.from({ length: pages }, () => []);
  texts.forEach(({ on, size = 10, x = 40, width = 320 }, i) => {
    spec.stories[`t${i}`] = on.flatMap(([, , lines]) => lines.map((line) => para(line, { size }))).join("");
    on.forEach(([page, y, lines], at) => {
      spec.items.push({ page, story: `t${i}`, box: [x, y - 10, x + width, y + 20 * lines.length], id: `f${i}x${at}`, ...(at && { previous: `f${i}x${at - 1}` }), ...(at < on.length - 1 && { next: `f${i}x${at + 1}` }) });
      lines.forEach((line, row) => print[page]!.push([x, y + 20 * row, bare(line)]));
    });
  });
  const pdf = fakePdf(print);
  const read = await readIdml({ idml: await makeIdml(spec), pdf });
  const built = await buildIdmlWith({ book: read, pdf, meta }, await nodeImageProcessor());
  const zip = await JSZip.loadAsync(built.epub);
  const html = (await Promise.all(Object.keys(zip.files).filter((one) => /chapter_\d+\.xhtml$/.test(one)).sort().map((one) => zip.file(one)!.async("string")))).join("");
  const item = (code: string) => built.report.find((one) => one.code === code);
  return { html, item, texts: read.paragraphs.map(textOf), notes: [...read.notes.values()].map((own) => own.map(textOf).join("|")), links: (html.match(/epub:type="noteref"/g) ?? []).length };
}
const proved = ({ item }: Awaited<ReturnType<typeof book>>): void => {
  for (const code of ["conservation-failed", "note-mismatch"]) expect(item(code)).toBeUndefined();
};

describe("notes at the foot of the page whose marks are but a little smaller than the text", () => {
  it("are linked where each has its own note", async () => {
    const made = await book(1, [{ on: [[0, 40, [marked(0, 1), marked(1, 2)]]] }, { on: [[0, 500, ["1 橋在村口。", "2 鐘在塔上。"]]], size: 7 }]);
    expect(made.links).toBe(2);
    expect(made.notes).toEqual(expect.arrayContaining(["橋在村口。", "鐘在塔上。"]));
    expect(made.texts.join("")).not.toContain("橋在村口");
    proved(made);
  });

  it.each(["10", "木橋長 30 m", "木橋約 2", "共有 100", "共有１０"])("are not of a power, as of %s", async (before) => {
    const made = await book(1, [{ on: [[0, 40, [marked(0, 2, before), LINES[1]!]]] }, { on: [[0, 500, ["2 鐘在塔上。"]]], size: 7 }]);
    expect(made.links).toBe(0);
  });

  it("are linked where a raised comma parts two marks, and after a year", async () => {
    const two = `<Content>${LINES[0]!.slice(0, 6)}</Content>${["1", ",", "2"].map((one) => set(one, 'PointSize="6" BaselineShift="4"')).join("")}${set(LINES[0]!.slice(6))}`;
    expect((await book(1, [{ on: [[0, 40, [two, LINES[1]!]]] }, { on: [[0, 500, ["1 橋在村口。", "2 鐘在塔上。"]]], size: 7 }])).links).toBe(2);
    expect((await book(1, [{ on: [[0, 40, [marked(0, 1, "木橋建於 1998"), LINES[1]!]]] }, { on: [[0, 500, ["1 橋在村口。"]]], size: 7 }])).links).toBe(1);
  });

  it("are of the smaller of two marks with one number, as the other may be of a source", async () => {
    const made = await book(1, [{ on: [[0, 40, [marked(0, 1, undefined, 'PointSize="6" BaselineShift="3"'), marked(1, 1)]]] }, { on: [[0, 500, ["1 橋在村口。"]]], size: 7 }]);
    expect(made.html).toMatch(new RegExp(`${LINES[0]!.slice(0, 6)}\\s*(?:<[^>]*>)*<a epub:type="noteref"`));
    expect(made.links).toBe(1);
  });

  it("are linked where nothing parts their raised numbers from the words", async () => {
    const note = `${set("1", 'PointSize="5" BaselineShift="3"')}${set("橋在村口。", 'PointSize="7"')}`;
    const made = await book(1, [{ on: [[0, 40, [marked(0, 1), LINES[1]!]]] }, { on: [[0, 500, [note]]], size: 7 }]);
    expect(made.links).toBe(1);
    proved(made);
  });

  it("are linked where the mark is a wide digit", async () => {
    const made = await book(1, [{ on: [[0, 40, [marked(0, "１", undefined, 'PointSize="6" BaselineShift="3"'), LINES[1]!]]] }, { on: [[0, 500, ["1 橋在村口。"]]], size: 7 }]);
    expect(made.links).toBe(1);
    proved(made);
  });

  it("are linked where the notes are nearly as large as the text, if their numbers are raised", async () => {
    const note = (n: number, text: string): string => `${set(`${n} `, 'PointSize="6" BaselineShift="3"')}${set(text, 'PointSize="9"')}`;
    const own = (notes: string[]) => book(1, [{ on: [[0, 40, [marked(0, 1), LINES[1]!]]] }, { on: [[0, 500, notes]], size: 9 }]);
    expect((await own([note(1, "橋在村口。")])).links).toBe(1);
    expect((await own(["1 橋在村口。"])).links).toBe(0);
  });

  it("are told of by page where the text has no mark of them, or a mark has no note", async () => {
    const made = await book(2, [{ on: [[0, 40, [LINES[0]!, LINES[1]!]], [1, 40, [LINES[2]!]]] }, { on: [[0, 500, ["1 橋在村口。", "2 鐘在塔上。"]]], size: 7 }, { on: [[1, 500, ["3 船在湖邊。"]]], size: 7 }]);
    expect(made.links).toBe(0);
    expect(made.item("typed-notes-unlinked")).toMatchObject({ level: "yellow", message: expect.stringContaining("3 段"), pages: [1, 2] });
    const alone = await book(1, [{ on: [[0, 40, [marked(0, 1), marked(1, 2), marked(2, 7)]]] }, { on: [[0, 500, ["1 橋在村口。", "2 鐘在塔上。"]]], size: 7 }]);
    expect(alone.links).toBe(2);
    expect(alone.item("note-marks-unlinked")).toMatchObject({ level: "yellow", pages: [1] });
  });

  it.each<[string, number, number]>([["nearly as large as the text", 9.1, 0], ["as large as the text", 10, 0], ["four pages after its mark", 7, 4]])("stays in the text and is told of with its mark where it is %s", async (_, size, page) => {
    const made = await book(5, [{ on: [0, 1, 2, 3, 4].map((at) => [at, 40, at ? [LINES[at]!] : [marked(0, 1), LINES[5]!]]) }, { on: [[page, 500, ["1 橋在村口。"]]], size }]);
    expect(made.links).toBe(0);
    expect(made.texts).toContain("1 橋在村口。");
    expect(made.item("typed-notes-unlinked")).toMatchObject({ level: "yellow", pages: [page + 1] });
    expect(made.item("note-marks-unlinked")).toMatchObject({ level: "yellow", pages: [1] });
    proved(made);
  });

  it("is not told of where its number is of no mark, or only opens what a small frame says", async () => {
    for (const line of ["2 橋在村口。", "1個人走過木橋"]) {
      const made = await book(1, [{ on: [[0, 40, [marked(0, 1), LINES[1]!]]] }, { on: [[0, 500, [line]]], size: 9.1 }]);
      expect(made.item("typed-notes-unlinked")).toBeUndefined();
    }
  });

  it("are not told of in a list of sources with pages of its own", async () => {
    const made = await book(3, [{ on: [[0, 40, [LINES[0]!, LINES[1]!]]] }, { on: [[1, 40, ["1. 橋在村口。", "2. 鐘在塔上。"]], [2, 40, ["3. 船在湖邊。", "4. 羊在山上。"]]], size: 7 }]);
    expect(made.item("typed-notes-unlinked")).toBeUndefined();
  });
});

describe("notes in frames that are linked from page to page", () => {
  const text = (last: number | null = 4): Text => ({ on: [[0, 40, [marked(0, 1), LINES[1]!]], [1, 40, [marked(2, 2), marked(3, 3)]], [2, 40, [last ? marked(4, last) : LINES[4]!, LINES[5]!]]] });
  const foot: Text = { on: [[0, 500, ["1 橋在村口。"]], [1, 480, ["2 鐘在塔上。", "3 船在湖邊。"]], [2, 480, ["再看一遍。", "4 羊在山上。"]]], size: 7 };

  it("are linked and out of the text, with what goes on over the page", async () => {
    const made = await book(3, [text(), foot]);
    expect(made.links).toBe(4);
    expect(made.notes).toEqual(expect.arrayContaining(["橋在村口。", "鐘在塔上。", "船在湖邊。|再看一遍。", "羊在山上。"]));
    expect(made.texts).toHaveLength(6);
    proved(made);
  });

  it("are their own where one that begins again on the next page has no mark", async () => {
    const more = { ...foot, on: [...foot.on.slice(0, 2), [2, 480, ["4 羊在山上。"]], [3, 480, ["1 雪在路上。"]]] as Text["on"] };
    const made = await book(4, [{ ...text(), on: [...text().on, [3, 40, [LINES[0]!]]] }, more]);
    expect(made.links).toBe(4);
    expect(made.notes).toContain("羊在山上。");
    expect(made.item("typed-notes-loose")).toMatchObject({ pages: [4] });
  });

  it("are not parted at a raised number of their own", async () => {
    const own = `<Content>1 橋在村口。</Content>${set("2", 'PointSize="5" Position="Superscript"')}${set("見下文。", 'PointSize="7"')}`;
    const made = await book(3, [{ ...text(), on: [[0, 40, [marked(0, 1), LINES[1]!]], [1, 40, [marked(2, 2), marked(3, 3)]], [2, 40, [marked(4, 4)]]] }, { ...foot, on: [[0, 500, [own]], ...foot.on.slice(1)] }]);
    expect(made.notes).toContain("橋在村口。2見下文。");
    expect(made.links).toBe(4);
  });

  it("keep one without a mark, and tell of it", async () => {
    const more = { ...foot, on: [...foot.on.slice(0, 2), [2, 480, ["4 羊在山上。", "5 雪在路上。"]]] as Text["on"] };
    const made = await book(3, [text(), more]);
    expect(made.links).toBe(4);
    expect(made.html).toContain("雪在路上。");
    expect(made.item("typed-notes-loose")).toMatchObject({ level: "yellow", pages: [3] });
    proved(made);
  });
});

describe("the mark of a note in a frame of its own beside a title", () => {
  it("counts for notes that are linked from page to page", async () => {
    const made = await book(2, [{ on: [[0, 40, [LINES[3]!]]] }, { on: [[0, 100, ["引言"]]], size: 13 }, { on: [[0, 92, ["1"]]], size: 7, x: 62, width: 4 }, { on: [[0, 160, [marked(0, 2), LINES[1]!]], [1, 40, [marked(2, 3), LINES[4]!]]] }, { on: [[0, 480, ["1 橋在村口。", "2 鐘在塔上。"]], [1, 500, ["3 船在湖邊。"]]], size: 7 }]);
    expect(made.links).toBe(3);
  });

  const at = (x: number, y: number) => book(1, [{ on: [[0, 40, [LINES[3]!]]] }, { on: [[0, 100, ["引言"]]], size: 13 }, { on: [[0, y, ["1"]]], size: 7, x, width: 4 }, { on: [[0, 160, [marked(0, 2), LINES[1]!]]] }, { on: [[0, 500, ["1 橋在村口。", "2 鐘在塔上。"]]], size: 7 }]);

  it("is of that title", async () => {
    const made = await at(62, 92);
    expect(made.texts).toContain("引言");
    expect(made.texts).not.toContain("1");
    expect(made.html).toMatch(/引言\s*(?:<[^>]*>)*<a epub:type="noteref"/);
    expect(made.links).toBe(2);
    proved(made);
  });

  it.each([["away from any", 300, 92], ["on the line of the title", 62, 100]])("is of none where it stands %s", async (_, x, y) => {
    const made = await at(x, y);
    expect(made.links).toBe(1);
    expect(made.texts).toContain("1");
  });
});

describe("a note of a sign instead of a number", () => {
  it("is told of", async () => {
    const own = (line: string) => book(1, [{ on: [[0, 40, [line, LINES[1]!]]] }, { on: [[0, 500, ["注：橋在村口。"]]], size: 7 }]);
    expect((await own("牧人走過木橋＊，又走過木橋＊，遠處傳來鐘聲。")).item("typed-notes-unlinked")).toMatchObject({ level: "yellow", pages: [1] });
    expect((await own(LINES[0]!)).item("typed-notes-unlinked")).toBeUndefined();
  });
});

describe("the number over the line that a note opens with", () => {
  const over = 'PointSize="7" Position="Superscript"';
  it.each([["7", "日本的鐘聲。"], ["13", "日本的鐘聲。"], ["10", "1988 年的鐘聲。"], ["3", "個人的鐘聲。"]])("is %s though the words go on with %s", async (n, words) => {
    const made = await book(1, [{ on: [[0, 40, [marked(0, n), LINES[1]!]]] }, { on: [[0, 500, [`${set(n, over)}${set(words, 'PointSize="7"')}`]]], size: 7 }]);
    expect(made.links).toBe(1);
    expect(made.notes).toContain(words);
    expect(made.item("note-marks-unlinked")).toBeUndefined();
    proved(made);
  });

  it.each(["．", "、", "："])("takes %s along", async (sign) => {
    const made = await book(1, [{ on: [[0, 40, [marked(0, 1), LINES[1]!]]] }, { on: [[0, 500, [`${set("1", over)}${set(`${sign}橋在村口。`, 'PointSize="7"')}`]]], size: 7 }]);
    expect(made.notes).toContain("橋在村口。");
    proved(made);
  });

  it("is none before a letter at once, as of an element", async () => {
    const made = await book(1, [{ on: [[0, 40, [LINES[0]!]]] }, { on: [[0, 500, [`${set("14", over)}${set("C 是碳。", 'PointSize="7"')}`]]], size: 7 }]);
    expect(made.texts).toContain("14C 是碳。");
  });
});

describe("a note of a sign", () => {
  const star = `${LINES[0]!.slice(0, 6)}＊${LINES[0]!.slice(6)}`;
  const NAMED = `注：${LINES[0]!.slice(4, 6)}，在村口。`;
  it.each([NAMED, "＊橋在村口。"])("is linked where the sign stands but once, as of %s", async (note) => {
    const made = await book(3, [{ on: [[0, 40, [star]], [1, 40, [LINES[1]!]], [2, 40, [LINES[2]!]]] }, { on: [[2, 500, [note]]], size: 7 }]);
    expect(made.links).toBe(1);
    expect(made.html).toMatch(/title="＊">＊<\/a>/);
    expect(made.notes).toContain(note.replace("＊", ""));
    expect(made.item("typed-notes-unlinked")).toBeUndefined();
    proved(made);
  });

  it("leaves the numbers of the others as they are", async () => {
    const made = await book(2, [{ on: [[0, 40, [marked(1, 1), star]], [1, 40, [marked(3, 2)]]] }, { on: [[0, 500, ["1 鐘在塔上。"]]], size: 7 }, { on: [[0, 560, [NAMED]]], size: 7 }, { on: [[1, 500, ["2 船在湖邊。"]]], size: 7 }]);
    expect([...made.html.matchAll(/role="doc-noteref" title="([^"]+)"/g)].map(([, shown]) => shown)).toEqual(["1", "＊", "2"]);
    expect(made.item("notes-counted")).toBeUndefined();
    proved(made);
  });

  it.each([
    ["the sign stands twice", [star, `${LINES[1]!}＊`], [NAMED]],
    ["the sign stands a second time before a number", [star, `${LINES[1]!}：＊3`], [NAMED]],
    ["nothing ties it to the sign", [star], ["注：單位為千元。"]],
    ["it has another sign", [star], ["※橋在村口。"]],
    ["its frame has more", [star], [NAMED, "鐘在塔上。"]],
  ])("is told of where %s", async (_, lines, notes) => {
    const made = await book(1, [{ on: [[0, 40, lines]] }, { on: [[0, 500, notes]], size: 7 }]);
    expect(made.links).toBe(0);
    expect(made.item("typed-notes-unlinked")).toMatchObject({ level: "yellow", pages: [1] });
    proved(made);
  });
});

describe("numbers of sources", () => {
  const LIST = ["1. 山中書目。", "2. 湖邊書目。", "3. 塔上書目。"];
  const small = (n: number, at: number): string => marked(at, `(${n})`, undefined, 'PointSize="6" BaselineShift="4"');
  it("stay raised where they are only small and over the line", async () => {
    const made = await book(2, [{ on: [[0, 40, [small(1, 0), small(2, 1)]], [1, 40, ["參考資料：", ...LIST]]] }]);
    expect(made.item("note-marks-unlinked")).toBeUndefined();
    expect(made.html).toMatch(/<sup>\(1\)<\/sup>/);
  });

  it("are told of where the list is of a later chapter", async () => {
    const made = await book(3, [{ on: [[0, 40, [small(1, 0), small(2, 1)]]] }, { on: [[1, 40, ["第二章　湖邊"]]], size: 18 }, { on: [[1, 120, [LINES[2]!]], [2, 40, ["參考資料：", ...LIST]]] }]);
    expect(made.item("note-marks-unlinked")).toMatchObject({ pages: [1] });
  });

  const source = (n: number, at: number): string => marked(at, `(${n})`, undefined, 'PointSize="10" Position="Superscript"');
  const told = (title: string) => book(2, [{ on: [[0, 40, [source(1, 0), source(2, 1)]], [1, 40, [title, "1. 山中書目。", "2. 湖邊書目。", "3. 塔上書目。"]]] }]);
  it("are not told of where the chapter ends with a list of them", async () => {
    expect((await told("參考資料：")).item("note-marks-unlinked")).toBeUndefined();
    expect((await told("山中書目甲")).item("note-marks-unlinked")).toMatchObject({ level: "yellow" });
  });
});

describe("notes that are counted through the book", () => {
  it("leave out those of a sign", () => {
    const notes = new Footnotes(new Map(), new Map([["b", "＊"]]));
    const shown = ["a", "b", "c", "b", "d"].map((id) => /title="([^"]+)"/.exec(notes.ref(id))![1]);
    expect(shown).toEqual(["1", "＊", "2", "＊", "3"]);
  });
});

describe("notes of signs in frames on page after page", () => {
  const at = (line: number, sign: string): string => `${LINES[line]!.slice(0, 6)}${sign}${LINES[line]!.slice(6)}`;
  const notes = (page: number, lines: string[]): Text => ({ on: [[page, 480, lines]], size: 7 });
  const shown = ({ html }: Awaited<ReturnType<typeof book>>): string[] => [...html.matchAll(/role="doc-noteref" title="([^"]+)"/g)].map(([, one]) => one!);
  const REST = [notes(2, ["②鐘在塔上。"]), notes(3, ["③船在湖邊。"]), notes(4, ["④麥在田裡。"])];
  const LATER: Text["on"] = [[2, 40, [at(2, "②")]], [3, 40, [at(3, "③")]], [4, 40, [at(4, "④")]]];

  it("are linked, those of stars beside those of numbers in circles", async () => {
    const made = await book(5, [{ on: [[0, 40, [at(0, "＊"), at(1, "①")]], ...LATER] }, notes(0, ["＊橋在村口。", "①霧在山上。"]), ...REST]);
    expect(shown(made)).toHaveLength(5);
    expect(made.notes).toEqual(expect.arrayContaining(["橋在村口。", "霧在山上。", "鐘在塔上。", "船在湖邊。", "麥在田裡。"]));
    expect(made.texts.some((text) => /^[＊①-④]/.test(text))).toBe(false);
    expect(made.item("typed-notes-unlinked")).toBeUndefined();
    proved(made);
  });

  it("are linked from the page before or after, and by their order where a sign comes again", async () => {
    const made = await book(5, [{ on: [[0, 40, [at(0, "＊")]], [1, 40, [at(1, "＊")]], ...LATER] }, notes(1, ["＊橋在村口。", "＊霧在山上。"]), ...REST.slice(0, 2), notes(3, ["④麥在田裡。"])]);
    expect(shown(made)).toHaveLength(5);
    expect(made.html.indexOf("橋在村口")).toBeLessThan(made.html.indexOf("霧在山上"));
    proved(made);
  });

  it("are each linked on their own pages, though a mark without a note and a note without a mark make as many of both", async () => {
    const count = 12;
    const stars = Array.from({ length: count }, (_, page): Text["on"][number] => [page, 40, [`第${page}天。${page === count - 1 ? LINES[5] : at(page % 6, "＊")}`, page ? LINES[5]! : at(5, "＊")]]);
    const made = await book(count, [{ on: stars }, ...stars.map(([page]) => notes(page, [`＊註文${page}號。`]))]);
    expect(made.links).toBe(count - 2);
    for (let page = 1; page < count - 1; page += 1) {
      const id = new RegExp(`第 ${page} 天。.{0,60}?<a[^>]*href="#([^"]+)"`).exec(made.html)?.[1];
      expect(made.html.split(`id="${id}"`)[1]!.slice(0, 300)).toContain(`註文 ${page} 號`);
    }
    expect(made.item("typed-notes-loose")).toMatchObject({ level: "yellow", pages: [1, count] });
  });

  it("are told of where a sign stands more often than its note, or the note is there twice", async () => {
    const twice = await book(5, [{ on: [[0, 40, [at(0, "①"), at(1, "①")]], ...LATER] }, notes(0, ["①霧在山上。"]), ...REST, notes(1, ["⑤雪在村口。"])]);
    expect(twice.links).toBe(0);
    const again = await book(6, [{ on: [[0, 40, [at(0, "①")]], ...LATER, [5, 40, [at(5, "⑤")]]] }, notes(0, ["①霧在山上。"]), ...REST, notes(5, ["⑤雪在村口。", "④麥在田裡。"])]);
    expect(again.links).toBe(5);
    expect(again.item("typed-notes-loose")).toMatchObject({ level: "yellow", pages: [6] });
    proved(again);
  });

  it("are linked after a word that ends as a figure is called", async () => {
    const made = await book(5, [{ on: [[0, 40, ["牧人在山谷發表①，遠處傳來鐘聲。"]], ...LATER] }, notes(0, ["①霧在山上。"]), ...REST]);
    expect(made.links).toBe(4);
    proved(made);
  });

  it("take along what goes on over the page", async () => {
    const made = await book(5, [{ on: [[0, 40, [at(0, "①")]], ...LATER] }, { on: [[0, 480, ["①霧在山上。"]], [1, 480, ["霧又散了。"]]], size: 7 }, ...REST]);
    expect(made.notes).toContain("霧在山上。|霧又散了。");
    proved(made);
  });

  it("do not take the mark that a titled list has", async () => {
    const made = await book(6, [{ on: [[0, 40, [at(0, "①"), at(1, "②"), at(5, "③")]], [1, 40, ["註釋", "①橋在村口。", "②雨在屋簷。", "③雪在窗前。"]], ...LATER.map(([page, y, lines]): Text["on"][number] => [page + 1, y, lines])] }, notes(1, ["①霧在山上。"]), ...REST.map(({ on: [[page, y, lines]] = [], size }): Text => ({ on: [[page! + 1, y!, lines!]], size: size! }))]);
    expect(made.texts.join("")).toContain("牧人趕着羊群走過木橋");
    proved(made);
  });

  it("stay linked where one stands out of turn, alone with its mark", async () => {
    const made = await book(5, [{ on: [[0, 40, [at(0, "②"), at(1, "③"), at(5, "①")]], ...LATER] }, notes(0, ["①橋在村口。", "②霧在山上。", "③雪在窗前。"]), ...REST]);
    expect(made.links).toBe(6);
    proved(made);
  });

  it("do not take in a note under them that has a number", async () => {
    const made = await book(5, [{ on: [[0, 40, [at(0, "＊")]], ...LATER] }, notes(0, ["＊橋在村口。", "3 霧在山上。"]), ...REST]);
    expect(made.notes).toContain("橋在村口。");
    expect(made.notes.join("")).not.toContain("霧在山上");
    proved(made);
  });

  it("are not taken from a list in the text, a figure or a few frames", async () => {
    const list = await book(5, [{ on: [[0, 40, [`${LINES[0]}：①霧；②鐘；③船。`, LINES[1]!]], [2, 40, [`如圖②，${LINES[2]}`]], [3, 40, [LINES[3]!]], [4, 40, [LINES[4]!]]] }, ...REST]);
    expect(list.links).toBe(0);
    expect(list.texts.join("")).toContain("①霧；②鐘；③船");
    const few = await book(5, [{ on: [[0, 40, [LINES[0]!]], ...LATER] }, ...REST.slice(0, 2)]);
    expect(few.links).toBe(0);
  });
});
