import { describe, expect, it } from "vitest";
import { norm } from "../../src/conservation/blocks.js";
import { lettersOf } from "../../src/text/letters.js";
import { withoutRadicals } from "../../src/text/radicals.js";
import { readIdml } from "../../src/idml/read.js";
import { textOf } from "../../src/idml/stories.js";
import { fakePdf, makeIdml, para } from "../helpers/make-idml.js";

describe("radicals in place of characters", () => {
  // 日 and 龍 of the Kangxi block, 長 of the other.
  const [SUN, DRAGON, LONG] = ["\u2f47", "\u2fd3", "\u2ed1"];

  it("become the characters they look the same as, letter for letter", () => {
    expect(withoutRadicals(`九${DRAGON}灣的${SUN}出很${LONG}`)).toBe("九龍灣的日出很長");
    // 竹 as it stands on top of a character looks like none.
    expect(withoutRadicals("\u2eae部")).toBe("\u2eae部");
    expect(withoutRadicals("Ａ１①㈠")).toBe("Ａ１①㈠");
    expect(lettersOf(`${LONG}橋`)).toBe("長橋");
    // The check of the text of an EPUB against its source counts both as one.
    expect(norm(`${LONG}橋`)).toBe(norm("長橋"));
  });

  it("do so in the text of a book, which is found in print whichever that has", async () => {
    const idml = await makeIdml({ pages: 1, stories: { s: para(`${DRAGON}舟在${SUN}出時划過平靜的湖面。`) }, items: [{ page: 0, box: [40, 40, 360, 100], story: "s" }] });
    const read = await readIdml({ idml, pdf: fakePdf([[[40, 60, "龍舟在日出時划過平靜的湖面。"]]]) });
    expect(read.paragraphs.map(textOf)).toEqual(["龍舟在日出時划過平靜的湖面。"]);
    expect(read.paragraphs[0]!.place).toEqual({ page: 0, at: 0 });
  });
});
