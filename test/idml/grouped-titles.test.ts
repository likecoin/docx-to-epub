import { describe, expect, it } from "vitest";
import { settleGroupedTitles } from "../../src/idml/grouped-titles.js";
import { possibleTitles } from "../../src/idml/possible.js";
import type { BookPara } from "../../src/idml/read.js";
import type { ParaInfo } from "../../src/types.js";

type Line = [text: string, set?: Partial<BookPara> & { isStrong?: boolean }, level?: number];
const TEXT = "溪水流過山谷，燈籠在橋上亮了一整晚，天亮前沒有人經過，只有船夫在岸邊收網，等着第一班渡輪靠岸。";
const NAMES = ["提燈的人", "船夫收網", "他們為何過橋？", "石塔的影子", "渡口的清晨", "漁網與繩結", "山路的盡頭", "井水與月光", "舊屋的門", "風從谷口來"];
const small = (text: string, isStrong = true): Line => [text, { styleName: "小題", isStrong }];
const chapter = (n: number): Line => [`第${"一二三四五六七"[n]}章`, { styleName: "小題", size: 16 }, 2];

/** The levels given, by the words of the lines, and how many groups are only offered. */
function settled(lines: Line[], plain: ReadonlySet<number> = new Set()) {
  const paragraphs = lines.map(([text, { isStrong = false, ...set } = {}]) => ({ inlines: [{ kind: "text", text, marks: { bold: isStrong } }], styleName: "內文", size: 10, bold: false, page: 0, align: null, table: null, look: { mark: null }, ...set }) as unknown as BookPara);
  const infos = lines.map(([text, , level = 0], index) => ({ index, text, fontSizePt: paragraphs[index]!.size, bold: paragraphs[index]!.bold, headingLevel: level }) as ParaInfo);
  const offered = possibleTitles(infos, paragraphs, () => false, plain);
  const { made, left } = settleGroupedTitles(infos, paragraphs, offered, plain);
  return { offered: offered.map(({ own }) => own.length), left: left.length, made: made.map(({ level, own }) => [level, own.map((at) => lines[at]![0])]), levels: infos.filter(({ headingLevel }) => headingLevel > 2).length };
}
/** Two lines in each of five chapters, each over text. */
const five = (each: (line: Line, i: number) => Line[] = (line) => [line, [TEXT]]): Line[] => NAMES.flatMap((name, i) => [...(i % 2 ? [] : [chapter(i / 2), [TEXT] as Line]), ...each(small(name), i)]);

describe("lines that may be titles, with all there is to tell it", () => {
  it("are titles under those of their chapters, and no longer offered", () => {
    expect(settled(five())).toEqual({ offered: [10], left: 0, made: [[3, NAMES]], levels: 10 });
  });

  it("have those that are not bold, listed after one, a level under it", () => {
    const made = settled(five((line, i) => [line, [TEXT], ...(i === 3 ? [small("a. 燈籠的光", false), [TEXT] as Line, small("b. 橋的影", false), [TEXT] as Line] : [])]));
    expect(made.made).toEqual([[3, NAMES], [4, ["a. 燈籠的光", "b. 橋的影"]]]);
  });

  it("are only offered where one of them was found to be no title before", () => {
    const lines = five();
    expect(settled(lines, new Set([lines.findIndex(([text]) => text === NAMES[4])]))).toMatchObject({ made: [], levels: 0 });
  });

  it.each<[string, Line[]]>([
    ["one of them has no text under it", five((line, i) => (i === 9 ? [line, ["短句", { styleName: "圖說" }]] : [line, [TEXT]]))],
    ["they are few", five().slice(0, -2)],
    ["they are in few chapters", [chapter(0), [TEXT], ...[...NAMES, "谷口", "橋頭"].flatMap((name, i): Line[] => [...(i % 3 === 0 && i ? [chapter(i / 3)] : []), small(name), [TEXT]])]],
    ["two say the same", five((line, i) => [i === 9 ? small(NAMES[0]!) : line, [TEXT]])],
    ["they are no bolder than the text", five((line) => [small(line[0], false), [TEXT]])],
    ["one that is not bold is not listed", five((line, i) => [line, [TEXT], ...(i === 3 ? [small("燈籠的光", false), [TEXT] as Line] : [])])],
    ["no title that is sure has their style", five().map(([text, set, level]): Line => (level ? [text, { ...set, styleName: "章名" }, level] : [text, { ...set, bold: set?.isStrong ?? false }]))],
  ])("stay text, and are only offered, where %s", (_, lines) => {
    const { offered, left, made, levels } = settled(lines);
    expect(offered.length).toBeGreaterThan(0);
    expect({ left, made, levels }).toEqual({ left: offered.length, made: [], levels: 0 });
  });
});
