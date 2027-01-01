import { describe, expect, it } from "vitest";
import type { IdmlLabel, Level } from "../../src/idml/headings.js";
import { labelsByGroup, numbersUnder } from "../../src/idml/settled-labels.js";

type Book = Parameters<typeof labelsByGroup>[0];
/** A book with the level of each paragraph. */
const bookOf = (levels: number[], more: Partial<Book> = {}): Book => ({
  infos: levels.map((headingLevel, index) => ({ index, headingLevel: headingLevel as Level, text: "山谷", styleId: "", styleName: "", fontSizePt: 10, bold: false, centered: false, pageBreakBefore: false, inTable: false, hasImage: false })), joined: new Map(), sections: new Set(), signedTitles: new Set(), repeated: [], titleGroups: [], possible: [], ...more,
});
const group = (own: number[], level: Level = 1): Book["titleGroups"][number] => ({ id: own[0]!, level, size: 1, align: null, own });
const say = (roles: Record<number, IdmlLabel["role"]>): IdmlLabel[] => Object.entries(roles).map(([index, role]) => ({ index: Number(index), role }));

describe("labelsByGroup", () => {
  it("leaves a group as it is when a model names a few of it, or just half", () => {
    const book = bookOf([1, 0, 0, 0, 0], { possible: [{ id: 1, own: [1, 2, 3, 4] }] });
    expect(labelsByGroup(book, say({ 1: "h2" }))).toEqual([]);
    expect(labelsByGroup(book, say({ 1: "h2", 2: "h2" }))).toEqual([]);
    expect(labelsByGroup(book, say({ 1: "h2", 2: "h2", 3: "h2" }))).toEqual(say({ 1: "h2", 2: "h2", 3: "h2", 4: "h2" }));
  });

  it("moves titles set alike together or not at all", () => {
    const book = bookOf([1, 1, 1], { titleGroups: [group([0, 1, 2])] });
    expect(labelsByGroup(book, say({ 1: "body" }))).toEqual([]);
    expect(labelsByGroup(book, say({ 0: "h2", 1: "h2", 2: "body" }))).toEqual(say({ 0: "h2", 1: "h2", 2: "h2" }));
  });

  it("gives a model no say in numbers over sections, second halves and what is set as titles, but one in a line of no group", () => {
    const book = bookOf([1, 1, 2, 2, 0], { joined: new Map([[0, 1]]), sections: new Set([2]), repeated: [{ level: 2, own: [3] }] });
    expect(labelsByGroup(book, say({ 1: "h2", 2: "body", 3: "body", 4: "h2" }))).toEqual(say({ 4: "h2" }));
  });
});

describe("a line of no group", () => {
  const book = bookOf([1, 0, 0, 0, 0, 0, 0, 0]);
  book.infos = book.infos.map((info) => ({ ...info, bold: info.index > 4, text: info.index === 4 ? "晨霧籠罩山谷，牧人趕着羊群走過木橋，孩子在後面數着。" : info.text }));

  it("is a title only where most lines set as it is are, unless it is set as the text", () => {
    expect(labelsByGroup(book, say({ 5: "h2" }))).toEqual([]);
    expect(labelsByGroup(book, say({ 5: "h2", 6: "h2" }))).toEqual(say({ 5: "h2", 6: "h2", 7: "h2" }));
    expect(labelsByGroup(book, say({ 1: "h2" }))).toEqual(say({ 1: "h2" }));
  });
});

describe("numbersUnder", () => {
  const book = bookOf([1, 2, 2, 0, 1, 2], { sections: new Set([2, 5]), repeated: [{ level: 2, own: [1] }] });

  it("keeps numbers a level under their title, and what stands between as far under it", () => {
    expect(numbersUnder(book, [])).toEqual([]);
    expect(numbersUnder(book, say({ 0: "h2" }))).toEqual(say({ 0: "h2", 1: "h3", 2: "h3" }));
    expect(numbersUnder(bookOf([1, 2], { sections: new Set([1]) }), say({ 0: "h4" }))).toEqual(say({ 0: "h4", 1: "h4" }));
  });

  it("gives them the title further up where theirs is text, and their own level where there is none", () => {
    const deep = bookOf([1, 2, 3], { sections: new Set([2]) });
    expect(numbersUnder(deep, say({ 1: "body" }))).toEqual(say({ 1: "body", 2: "h2" }));
    expect(numbersUnder(deep, say({ 0: "body", 1: "body" }))).toEqual(say({ 0: "body", 1: "body" }));
  });

  it("leaves what was settled by hand or made text", () => {
    expect(numbersUnder(book, say({ 0: "h2", 1: "body", 2: "body" }), new Set([2]))).toEqual(say({ 0: "h2", 1: "body", 2: "body" }));
    expect(numbersUnder(book, say({ 0: "h2", 2: "h4" }), new Set([2]))).toEqual(say({ 0: "h2", 1: "h3", 2: "h4" }));
    expect(numbersUnder(bookOf([1, 0], { sections: new Set([1]) }), say({ 0: "h2" }), new Set([1]))).toEqual(say({ 0: "h2" }));
  });
});
