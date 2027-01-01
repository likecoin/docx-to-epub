import { describe, expect, it } from "vitest";
import { LINES, chapter, make, type Print } from "../helpers/make-book.js";
import { para, type ItemSpec } from "../helpers/make-idml.js";
import { textOf } from "../../src/idml/stories.js";

const LAST = chapter("第二章　鐘聲", LINES[2], LINES[3]);
/** Lines drawn on the page, told of from its foot as a PDF does. */
const drawn = (boxes: number[][]): number[][] => boxes.map(([x0, y0, x1, y1]) => [x0!, 600 - y1!, x1!, 600 - y0!]);
const BOXES = [[60, 200, 120, 240], [170, 200, 230, 240], [280, 200, 340, 240]];
const SHAFTS = [[124, 220, 166, 220], [234, 220, 276, 220]];
const HEADS = [[162, 217, 166, 223], [272, 217, 276, 223]];
type Name = [text: string, x: number, y: number];
const NAMES: Name[] = [["觀察", 75, 224], ["解釋", 185, 224], ["應用", 295, 224]];

/** What is found on a page with names in boxes, each in a frame of its own, between two lines of the text: what each chart says, and where it is. */
async function charts({ arrows = "→→", rules = [...BOXES, ...SHAFTS], more = [] as Print, names = NAMES, after = "" } = {}): Promise<{ words: string[]; box: number[] }[]> {
  const first = chapter("第一章　山谷", LINES[0]);
  first.story += (arrows && para(arrows)) + para(LINES[1]) + (after && para(after));
  first.print.push([40, 300, LINES[1]], ...names.map(([name, x, y]): Print[number] => [x, y, name]), ...more);
  const { read } = await make([first, LAST], {
    stories: Object.fromEntries(names.map(([name], i) => [`n${i}`, para(name, { size: 9 })])),
    items: names.map(([, x, y], i) => ({ page: 0, box: [x - 10, y - 12, x + 40, y + 4] as ItemSpec["box"], story: `n${i}` })),
    rules: { 1: drawn(rules) },
  });
  return read.diagrams.map(({ words, box: { x0, y0, x1, y1 } }) => ({ words: words.map((index) => textOf(read.paragraphs[index]!)).sort(), box: [x0, y0, x1, y1] }));
}

describe("boxes with arrows from one to the next", () => {
  it("are one picture, with the names in them and the arrows typed in the text", async () => {
    expect(await charts()).toEqual([{ words: ["→", "→", "應用", "觀察", "解釋"], box: [60, 200, 340, 240] }]);
  });

  it("are so where the arrows are drawn with heads of their own", async () => {
    expect((await charts({ arrows: "", rules: [...BOXES, ...SHAFTS, ...HEADS] })).map(({ words }) => words)).toEqual([["應用", "觀察", "解釋"]]);
  });

  it("take in what is written right under them, and no further", async () => {
    const [one] = await charts({ names: [...NAMES, ["重來", 185, 250]] });
    expect(one!.words).toContain("重來");
    expect(one!.box[3]).toBeGreaterThan(250);
    expect((await charts({ names: [...NAMES, ["重來", 185, 270]] }))[0]!.words).not.toContain("重來");
  });

  it("leave an arrow in the text below alone", async () => {
    const [one] = await charts({ after: "↓" });
    expect(one!.words).toEqual(["→", "→", "應用", "觀察", "解釋"]);
  });

  it("are none where nothing leads from one to the next, or words of the text stand among them", async () => {
    expect(await charts({ arrows: "", rules: BOXES })).toEqual([]);
    expect(await charts({ more: [[125, 212, "這是另一句話。"]] })).toEqual([]);
  });
});
