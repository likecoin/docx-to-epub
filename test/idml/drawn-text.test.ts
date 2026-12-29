import { describe, expect, it } from "vitest";
import { drawnDashes } from "../../src/idml/dash-lengths.js";
import { readIdml } from "../../src/idml/read.js";
import { textOf } from "../../src/idml/stories.js";
import { fakePdf, makeIdml, para, type ItemSpec } from "../helpers/make-idml.js";

const LONG = "晨霧籠罩山谷，牧人趕着羊群走過木橋。";
const FRAME: ItemSpec["box"] = [40, 60, 360, 540];

type Line = [x: number, y: number, text: string];
/** A page whose letters are drawn as blocks but for those of `blank`, and its lone dashes as lines so many letters long. */
function drawnPdf(lines: Line[], { blank = [], dash = 1, ground = 255 }: { blank?: string[]; dash?: number; ground?: number } = {}) {
  const pdf = fakePdf([lines]);
  const { render } = pdf;
  pdf.render = async (number, scale) => {
    const raster = await render.call(pdf, number, scale);
    raster.data.fill(ground);
    const fill = (x0: number, y0: number, x1: number, y1: number): void => {
      for (let y = Math.round(y0 * scale); y < y1 * scale; y += 1) for (let x = Math.round(x0 * scale); x < x1 * scale; x += 1) raster.data.set([0, 0, 0], (y * raster.width + x) * 4);
    };
    for (const [x, y, text] of lines) if (!blank.includes(text)) [...text].forEach((letter, i) => {
      if (letter === " ") return;
      if (letter === "—") fill(x + i * 10 + 5 - dash * 5 + 0.5, y - 4, x + i * 10 + 5 + dash * 5 - 0.5, y - 3.5);
      else fill(x + i * 10 + 1, y - 8, x + i * 10 + 9, y);
    });
    return raster;
  };
  return pdf;
}

const read = async (texts: string[], options: Parameters<typeof drawnPdf>[1], print = texts) => {
  const pdf = drawnPdf([...print.map((text, i): Line => [40, 80 + i * 20, text]), [40, 400, LONG]], options);
  const idml = await makeIdml({ pages: 1, stories: { body: [...texts, LONG].map((text) => para(text)).join("") }, items: [{ page: 0, box: FRAME, story: "body" }] });
  const book = await readIdml({ idml, pdf });
  return { texts: book.paragraphs.map((one) => textOf(one)), codes: book.report.map(({ code }) => code), leftOut: book.leftOut };
};

describe("a dash among words", () => {
  const [plain, spaced] = ["牧人走過木橋—孩子圍坐聽故事", "牧人走過木橋 — 孩子圍坐聽故事"];

  it("is measured where it is drawn, whatever room is beside it", async () => {
    // Print has room there that the text has no space for.
    expect((await read([plain], { dash: 1 }, [spaced])).texts[0]).toBe(plain);
    expect((await read([plain], { dash: 2 }, [spaced])).texts[0]).toBe(plain.replace("—", "——"));
  });

  it("is as the file has it where no line is told from others", async () => {
    expect((await read([plain], { blank: [spaced] }, [spaced])).texts[0]).toBe(plain);
    const [beside] = [["其中之一—一位漁夫走過"]];
    expect(await drawnDashes(drawnPdf([[40, 80, beside[0]!]], { dash: 2 }), 1)).toEqual([]);
  });

  it("is as long as all others for the same use where it cannot be measured, and is told of", async () => {
    const known = ["牧人走過木橋—孩子圍坐", "羊群走上山坡—鐘聲傳來", "黃昏時分村口—老人說話"];
    const print = known.map((one) => one.replace("—", " — "));
    const lost = "屋簷滴答作響—夜裡細雨";
    const wide = await read([...known, lost], { dash: 2 }, print);
    expect(wide.texts[3]).toBe(lost.replace("—", "——"));
    expect(wide.codes).toContain("dashes-unsure");
    // Too few, or one for another use, tell nothing.
    expect((await read([...known.slice(1), lost], { dash: 2 }, print.slice(1))).texts[2]).toBe(lost);
    expect((await read([...known, "編輯 — 牧人"], { dash: 2 }, print)).texts[3]).toBe("編輯 — 牧人");
    expect((await read(["書號978—988—7063—8"], {}, [])).codes).not.toContain("dashes-unsure");
    expect((await read(known, { dash: 2 }, print)).codes).not.toContain("dashes-unsure");
  });

  it("goes on past the room that its font gives it at the end of a line", async () => {
    expect(await drawnDashes(drawnPdf([[40, 80, "牧人走過木橋—"]], { dash: 2 }), 1)).toMatchObject([{ before: "牧人走過木橋", after: "", length: expect.closeTo(1.9, 0) as number }]);
  });

  it("is found by the letters next to it where a font gives others as what they are not", async () => {
    expect((await read(["攝影—陳大文"], { dash: 2 }, ["攝影 — 陳大抇"])).texts[0]).toBe("攝影——陳大文");
    expect((await read(["攝影—陳大文"], { dash: 2 }, ["撮影 — 陣大抇"])).texts[0]).toBe("攝影—陳大文");
  });

  it("is told by the page alone where few letters are beside it", async () => {
    expect((await read(["「我陪—」"], { dash: 2 }, ["「我陪 — 」"])).texts[0]).toBe("「我陪——」");
    expect((await read(["「我陪—」"], { dash: 1 }, ["「我陪 — 」"])).texts[0]).toBe("「我陪—」");
  });
});

describe("a line that print has as codes alone", () => {
  it("is left out and told of, on paper or on a ground", async () => {
    for (const ground of [255, 220]) {
      const made = await read([LONG, "木橋"], { blank: ["木橋"], ground });
      expect(made.texts).toEqual([LONG, LONG]);
      expect(made.codes).toContain("lines-blank");
      expect(made.leftOut).toContainEqual({ reason: "no-glyph", text: "木橋", page: "1" });
    }
  });

  it("stays where it is drawn, where the page is not drawn at all, or where there are many", async () => {
    expect((await read([LONG, "木橋"], {})).texts).toEqual([LONG, "木橋", LONG]);
    expect((await read([LONG, "木橋"], { blank: [LONG, "木橋"] })).texts).toEqual([LONG, "木橋", LONG]);
    const names = ["木橋", "榕樹", "山谷", "鐘聲"];
    const lines = Array<string>(5).fill(LONG);
    const many = await read([...lines, ...names], { blank: names });
    expect(many.texts).toHaveLength(10);
    expect(many.codes).toContain("lines-blank-kept");
  });
});
