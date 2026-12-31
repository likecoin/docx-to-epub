import { describe, expect, it } from "vitest";
import { buildIdmlWith } from "../../src/idml/build.js";
import { pageCandidates, pagesToJudge, type PageCandidates } from "../../src/idml/candidates.js";
import { settle } from "../../src/idml/judge.js";
import { readIdml } from "../../src/idml/read.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import { fakePdf, makeIdml, PAGE, paintedRender, para, type ItemSpec } from "../helpers/make-idml.js";

const LINES = ["晨霧籠罩山谷，牧人趕着羊群走過木橋。", "村口的老榕樹下，孩子圍坐聽故事。", "黃昏時分，遠處傳來悠長的鐘聲。"];
const SAID = "渡口的船夫每天清早划船過河，把村裏的孩子送到對岸的學校，風雨不改。";
type Quad = [number, number, number, number];
const flipped = ([x0, y0, x1, y1]: Quad): Quad => [x0, PAGE.height - y1, x1, PAGE.height - y0];

/** The second of three pages has these texts in frames of their own, over these shapes. */
async function make({ texts, drawings, images = [] }: { texts: [text: string, x: number, y: number][]; drawings: Quad[]; images?: Quad[] }) {
  const frame = (page: number): ItemSpec => ({ page, story: `s${page}`, box: [40, 40, 360, 100] });
  const idml = await makeIdml({
    pages: 3, stories: { ...Object.fromEntries(LINES.map((line, i) => [`s${i}`, para(line)])), ...Object.fromEntries(texts.map(([text], i) => [`t${i}`, para(text)])) },
    items: [0, 1, 2].map(frame).concat(texts.map(([text, x, y], i) => ({ page: 1, story: `t${i}`, box: [x, y - 12, x + Math.min(text.length, 40) * 10, y + 6] }))),
  });
  const pdf = fakePdf(LINES.map((line, i) => [[40, 60, line] as [number, number, string], ...(i === 1 ? texts.map(([text, x, y]): [number, number, string, number] => [x, y, text, Math.min(text.length, 28)]) : [])]), { images: { 2: images.map((box) => ({ box, size: [900, 900] })) } });
  const pictures = pdf.pictures!;
  pdf.pictures = async (number) => ({ ...(await pictures(number))!, ...(number === 2 && { drawings: drawings.map(flipped) }) });
  pdf.render = paintedRender((x, y) => [(x * 7) % 200, (y * 5) % 200, 90]);
  pdf.renderWithout = pdf.render;
  const book = await readIdml({ idml, pdf });
  return { book, pdf, page: await pageCandidates(book, pdf, 2) };
}
const shapes = ({ candidates }: PageCandidates) => candidates.filter(({ kind }) => kind !== "text");
const GROUND: Quad = [40, 200, 380, 330];
const PILLS: Quad[] = [[60, 240, 110, 256], [120, 240, 170, 256]];
const FACTS: [string, number, number][] = [["渡口記", 60, 225], ["2012年", 62, 252], ["98分鐘", 122, 252], [SAID, 60, 290]];

describe("a ground that sentences are printed on", () => {
  it("is not offered as a picture, though it has labels on shapes of their own as well", async () => {
    const { page } = await make({ texts: FACTS, drawings: [GROUND, ...PILLS] });
    expect(shapes(page)).toMatchObject([{ kind: "drawing", isBacking: true, isTaken: true }]);
  });

  it("is apart from a picture that only touches it", async () => {
    const { page } = await make({ texts: FACTS, drawings: [GROUND, ...PILLS], images: [[0, 60, 90, 202]] });
    expect(shapes(page).map(({ kind, isBacking = false }) => [kind, isBacking])).toEqual([["picture", false], ["drawing", true]]);
  });

  it("goes into no picture, whatever a model says", async () => {
    const { page } = await make({ texts: FACTS, drawings: [GROUND, ...PILLS], images: [[60, 420, 340, 560]] });
    const [box, photo] = [shapes(page).find(({ isBacking }) => isBacking)!, shapes(page).find(({ isBacking }) => !isBacking)!];
    const { judged, refused } = settle(page, { pictures: [{ parts: [box.id, photo.id], kind: "photo" }], decoration: [], unsure: [] });
    expect(judged.map(({ parts }) => parts)).toEqual([[photo.id]]);
    expect(refused).toEqual([]);
    expect(settle(page, { pictures: [{ parts: [box.id], kind: "diagram" }], decoration: [photo.id], unsure: [] }).judged).toEqual([]);
  });

  it("is told of where the book has no box for it, with its text kept", async () => {
    const { book, pdf, page } = await make({ texts: [[SAID, 60, 290]], drawings: [GROUND], images: [[60, 420, 340, 560]] });
    expect(pagesToJudge(book)).toContain(2);
    const reply = { pictures: [], decoration: shapes(page).filter(({ isBacking }) => !isBacking).map(({ id }) => id), unsure: [] };
    const { report, counts } = await buildIdmlWith({ book, pdf, meta: { title: "測試書", author: "作者", lang: "zh-Hant" }, judged: [{ page, reply }] }, await nodeImageProcessor());
    expect(report.find(({ code }) => code === "text-ground-left")).toMatchObject({ level: "yellow", pages: [2] });
    expect(counts.pictures).toBe(0);
  });

  it("is told of too where no page had anything to ask of a model", async () => {
    const { book, pdf } = await make({ texts: [[SAID, 60, 290]], drawings: [GROUND, [40, 200, 160, 240], [260, 200, 380, 240]] });
    expect(pagesToJudge(book)).toEqual([2]);
    const { report } = await buildIdmlWith({ book, pdf, meta: { title: "測試書", author: "作者", lang: "zh-Hant" } }, await nodeImageProcessor());
    expect(report.find(({ code }) => code === "text-ground-left")).toMatchObject({ level: "yellow", pages: [2] });
  });
});

describe("a drawing with words is still offered", () => {
  it.each<[string, Parameters<typeof make>[0]]>([
    ["as a chart of short labels in a frame", { texts: [["種子", 60, 225], ["發芽", 160, 225], ["開花", 260, 225]], drawings: [GROUND, [55, 212, 90, 232], [155, 212, 190, 232], [255, 212, 290, 232]] }],
    ["as steps in shapes of their own, though each has a sentence", { texts: [[SAID, 60, 225], [SAID, 60, 285]], drawings: [[40, 205, 380, 240], [200, 240, 206, 262], [40, 262, 380, 300]] }],
    ["as a map with a few words on it", { texts: [["渡口", 80, 230], ["學校", 240, 300], [SAID.slice(0, 20), 60, 320]], drawings: [GROUND] }],
    ["with a drawing beside the sentence", { texts: [[SAID, 60, 225]], drawings: [GROUND, [220, 250, 260, 315], [255, 260, 300, 310]] }],
    ["with a photograph within", { texts: FACTS, drawings: [GROUND], images: [[280, 205, 370, 270]] }],
  ])("%s", async (_, spec) => {
    const { page } = await make(spec);
    expect(shapes(page).length).toBeGreaterThan(0);
    expect(shapes(page).filter(({ isBacking }) => isBacking)).toEqual([]);
  });
});
