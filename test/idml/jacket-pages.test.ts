import { describe, expect, it } from "vitest";
import { jacketPages } from "../../src/idml/jacket-pages.js";
import type { StoryPara } from "../../src/idml/types.js";

type Line = [text: string, style?: string, size?: number];
type Told = { paragraphs: StoryPara[]; pages: number[] };
const story = (pages: number[], ...lines: (string | Line)[]): Told => ({
  pages, paragraphs: lines.map((line) => { const [text, styleName = "small", size = 8] = typeof line === "string" ? [line] : line; return { inlines: [{ kind: "text", text, marks: {} }], styleName, size, story: `s${pages[0]}` } as unknown as StoryPara; }),
});
const TITLE = ["山谷的鐘聲", "甲乙 著"];
const IMPRINT = ["書名：山谷的鐘聲", "作者：甲乙", "出版：山谷出版社", "版次：二〇二六年初版", "ISBN 978-988-00000-0-2", "版權所有 翻印必究"];
const LEAD = "多年以後，牧人仍然記得那天清早的鐘聲。";
const text = (pages: number[]): Told => story(pages, [LEAD.repeat(9), "body", 10]);
const PRAISE = "一本關於牧人和鐘聲的書，值得每一位讀者細看。";

/** Two pages outside print on either side of six: a title page, a list of contents, three of text and an imprint. */
const found = ({ front = [], back = [], book = [story([2], ...TITLE), story([3], "目錄", "山谷 3", "木橋 5", "漁火 9"), text([4, 5, 6]), story([7], ...IMPRINT)] }: { front?: Told[]; back?: Told[]; book?: Told[] }): number[] =>
  [...jacketPages([...front, ...book, ...back], 10, (page) => page > 1 && page < 8, ({ pages }) => pages.length >= 3)];

describe("pages of a jacket that are as large as the others", () => {
  it("are those before the title page and after an imprint that ends the book", () => {
    expect(found({ front: [story([0], PRAISE), story([1], "ISBN 978-988-00000-0-2")], back: [story([9], PRAISE)] })).toEqual([0, 1, 8, 9]);
  });

  it("may name a chapter that print has, and have a line as large as the text", () => {
    const book = [story([2], ...TITLE), story([3], "目錄", "山谷的早晨 4"), story([4], "山谷的早晨"), text([4, 5, 6]), story([7], ...IMPRINT)];
    expect(found({ book, front: [story([0], "山谷的早晨", ["在山谷中哼唱，留下鐘聲。", "", 10])] })).toEqual([0, 1, 8, 9]);
  });

  it("are none in a book whose print has no title page, no imprint or all of its pages", () => {
    const [title, list, body, imprint] = [story([2], ...TITLE), story([3], "目錄", "山谷 3"), text([4, 5, 6]), story([7], ...IMPRINT)];
    expect(found({ book: [list, body, imprint] })).toEqual([]);
    expect(found({ book: [title, list, body] })).toEqual([]);
    expect(jacketPages([title, list, body, imprint], 10, () => true, () => true).size).toBe(0);
  });

  it("are none at the end where the imprint is at the front, be it an afterword or an appendix that print lacks", () => {
    const book = [story([2], ...TITLE), story([3], ...IMPRINT), text([4, 5, 6, 7])];
    for (const line of ["後記", "附錄一 山谷年表", PRAISE]) expect(found({ book, back: [story([8], line, PRAISE)] })).toEqual([0, 1]);
  });

  it.each<[string, Told]>([
    ["has a title of a part of the book", story([8], "後記", PRAISE)],
    ["has a list of sources", story([8], "參考書目", PRAISE)],
    ["has a table of years", story([8], "年表（1842–1997）", PRAISE)],
    ["has more in the title of its sources", story([8], "參考書目及延伸閱讀", PRAISE)],
    ["has a word before the name of it", story([8], "大事年表", PRAISE)],
    ["has a title that the contents lists", story([8], "漁火", PRAISE)],
    ["is set as the text is", story([8], [LEAD, "body", 10])],
    ["is set as large as the text, with no style of its own", story([8], [LEAD.repeat(3), "", 10])],
    ["goes on from the text", story([6, 8], PRAISE)],
  ])("are none at the end where one %s", (_, own) => {
    expect(found({ back: [own, story([9], PRAISE)] })).toEqual([0, 1]);
  });
});
