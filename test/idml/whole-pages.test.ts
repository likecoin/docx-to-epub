import { describe, expect, it } from "vitest";
import { readIdml } from "../../src/idml/read.js";
import { PAGE, fakePdf, makeIdml, para, paintedRender, type ItemSpec } from "../helpers/make-idml.js";

const LONG = "晨霧籠罩山谷，牧人趕着羊群走過木橋。";
const WHOLE = { x0: 0, y0: 0, x1: PAGE.width, y1: PAGE.height };

/** The box of a picture on a page of its own, print having a ground of some shade about it. */
async function boxOfPicture(box: ItemSpec["box"], shade: number, words: [number, number, string][] = [], outlined?: string): Promise<unknown> {
  const pdf = fakePdf([[[40, 80, LONG]], words], { images: { 2: [{ box: [0, 0, PAGE.width, PAGE.height], size: [800, 1200] }] } });
  pdf.render = paintedRender(() => [shade, shade, shade]);
  pdf.renderWithout = pdf.render;
  const idml = await makeIdml({ pages: 2, stories: { body: para(LONG), ...(outlined && { title: para(outlined) }) }, items: [{ page: 0, box: [40, 60, 360, 540], story: "body" }, { page: 1, box, file: "a.jpg", id: "own" }, ...(outlined ? [{ page: 1, box: [40, 60, 360, 120] as ItemSpec["box"], story: "title" }] : [])] });
  return (await readIdml({ idml, pdf })).pictures.get("own")?.box;
}

describe("the only picture of a page with no words", () => {
  const HALF: ItemSpec["box"] = [0, 300, 400, 600];

  it("is as its frame where the file has words there that print has as outlines", async () => {
    expect(await boxOfPicture(HALF, 230, [], "山谷篇")).toMatchObject({ y0: 300 });
  });

  it("is all of the page where a ground goes on around its frame", async () => {
    expect(await boxOfPicture(HALF, 230)).toEqual(WHOLE);
  });

  it("is as its frame on bare paper, where it is small, or beside words", async () => {
    expect(await boxOfPicture(HALF, 255)).toMatchObject({ y0: 300 });
    expect(await boxOfPicture([150, 250, 250, 350], 230)).not.toEqual(WHOLE);
    expect(await boxOfPicture(HALF, 230, [[40, 80, "村口的老榕樹下"]])).not.toEqual(WHOLE);
  });
});

describe("a picture that only the PDF has", () => {
  it("is not told of where it shows beyond the edge of its page alone", async () => {
    const told = async (from: number): Promise<boolean> => {
      const pdf = fakePdf([[[40, 80, LONG]]], { images: { 1: [{ box: [330, 300, 420, 450], size: [800, 1200] }] }, bleed: 20 });
      const { render } = pdf;
      // Its box goes into the page, but it is cut, so that it is drawn only from there on.
      pdf.render = async (number, scale) => {
        const raster = await render.call(pdf, number, scale);
        for (let i = 0; i < raster.data.length; i += 4) if ((i / 4) % raster.width < from * scale) raster.data.fill(255, i, i + 4);
        return raster;
      };
      pdf.renderWithout = pdf.render;
      const idml = await makeIdml({ pages: 1, stories: { body: para(LONG) }, items: [{ page: 0, box: [40, 60, 360, 540], story: "body" }] });
      return (await readIdml({ idml, pdf })).stray.length > 0;
    };
    expect(await told(422)).toBe(false);
    expect(await told(370)).toBe(true);
  });
});
