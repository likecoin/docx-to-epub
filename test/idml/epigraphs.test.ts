import { describe, expect, it } from "vitest";
import { epigraphCss, epigraphsUnder, setEpigraphs } from "../../src/idml/epigraphs.js";
import type { BookPara } from "../../src/idml/read.js";
import type { Setting } from "../../src/idml/setting.js";
import { isBold } from "../../src/idml/styles.js";
import { textOf } from "../../src/idml/stories.js";

const BODY = "山谷裡的人每天清早起來點燈，把山路照亮了才回家去。";
/** The epigraphs in lines of which those that begin with # are titles those with | in a box and those with = set as the text is. */
function found(...lines: string[]): string[][] {
  const order = lines.map((text) => ({ page: 1, inlines: [{ kind: "text", text: text.replace(/^[#|=]/, ""), marks: {} }] }) as unknown as BookPara);
  const has = (sign: string) => (para: BookPara): boolean => lines[order.indexOf(para)]!.startsWith(sign);
  return epigraphsUnder(order, { title: has("#"), boxed: has("|"), plain: () => true, apart: (para) => !has("=")(para) }).map((own) => own.map(textOf));
}

describe("an epigraph under the title of a chapter", () => {
  it("goes with its source, and with that in another language", () => {
    const lines = ["「燈火照著山谷，", "歸人認得小路。」", "－守塔的詩人 林溪", "(Lin Xi)"];
    expect(found("#第一章", ...lines, BODY)).toEqual([lines]);
    expect(found("#第一章", ...lines, "#第一節", BODY)).toEqual([lines]);
  });
  it("is one of two, each with its own", () => {
    const [one, two] = [["河水流過田野。", "——《渡口集》\n（The Ferry）"], ["木橋還在。", "——周岸，2026 年"]];
    expect(found("#第一章", ...one, ...two, BODY)).toEqual([one, two]);
  });
  it("is one line with where it is from after it, under a box too", () => {
    expect(found("#第一章", "|資料", "「山路要有燈。」（谷 5:18）", BODY)).toEqual([["「山路要有燈。」（谷 5:18）"]]);
  });
  it("is not the text, nor what someone says after a dash", () => {
    expect(found("#第一章", BODY, BODY)).toEqual([]);
    expect(found("#第一章", "他說：", "——你回來了。", BODY)).toEqual([]);
    expect(found("#第一章", "河水流過田野。", "=——在七章裡，林溪也說過", BODY)).toEqual([]);
    expect(found("#第一章", BODY.repeat(12), "——林溪", BODY)).toEqual([]);
    expect(found(BODY, "河水流過田野。", "——林溪")).toEqual([]);
  });
  it("ends with a note of where it is from, where space parts it from another", () => {
    const of = (text: string, own: object = {}, ...more: object[]): BookPara => ({ page: 1, blanks: 0, ...own, inlines: [{ kind: "text", text, marks: {} }, ...more] }) as unknown as BookPara;
    const order = [of("第一章"), of("木橋還在。", {}, { kind: "note" }), of("河水流過田野。", { blanks: 1 }), of("——林溪"), of(BODY)];
    const own = epigraphsUnder(order, { title: (para) => para === order[0], boxed: () => false, plain: () => true, apart: (para) => para !== order[4] });
    expect(own).toEqual([[order[1]], [order[2], order[3]]]);
  });
  it("goes on over the next page, but no further", () => {
    const of = (text: string, page: number): BookPara => ({ page, blanks: 0, inlines: [{ kind: "text", text, marks: {} }] }) as unknown as BookPara;
    const under = (page: number): number => {
      const order = [of("第一章", 1), of("河水流過田野。", 1), of("——林溪", page), of(BODY, page)];
      return epigraphsUnder(order, { title: (para) => para === order[0], boxed: () => false, plain: () => true, apart: (para) => para !== order[3] }).length;
    };
    expect([under(1), under(2), under(3)]).toEqual([1, 1, 0]);
  });
  it("has its space to the next from what holds each", () => {
    const [a, b, c, d] = ["甲", "乙", "丙", "丁"].map((text) => ({ inlines: [{ kind: "text", text, marks: {} }] }) as unknown as BookPara) as [BookPara, BookPara, BookPara, BookPara];
    const settings = new Map([a, b, c, d].map((para, i) => [para, { classes: [["align-center"], ["align-right", "m-bottom-2em"], ["m-top-3em"], ["align-right", "m-bottom-2em"]][i]! } as Setting]));
    setEpigraphs([[a, b], [c, d]], [a, b, c, d], settings);
    expect([...settings.values()].map(({ classes }) => classes.join(" "))).toEqual(["align-center", "align-right", "indent-0", "align-right m-bottom-2em"]);
  });
  it("brings its rule only where there is one", () => {
    expect(epigraphCss("<p>山谷</p>")).toBe("");
    expect(epigraphCss('<div class="epigraph nextpage">')).toContain("break-inside: avoid");
  });
});

describe("the weight of 仿宋", () => {
  const bold = (font: string, style: string): boolean => isBold(new Map([["AppliedFont", font], ["FontStyle", style]]));
  it("is that of text at W6, where another family is bold", () => {
    expect([bold("DFFangSongHK", "W6"), bold("DFLiSongHK", "W6"), bold("DFFangSongHK", "W7")]).toEqual([false, true, true]);
  });
});
