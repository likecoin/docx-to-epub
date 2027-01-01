import { describe, expect, it } from "vitest";
import type { Candidate, PageCandidates } from "../../src/idml/candidates.js";
import { overruled } from "../../src/idml/overruled.js";
import type { IdmlBook } from "../../src/idml/read.js";
import { fakePdf, paintedRender } from "../helpers/make-idml.js";

const PAGE = { x0: 0, y0: 0, x1: 400, y1: 600 };
const AREA = 400 * 600;
type Box = typeof PAGE;
type Own = Partial<Candidate> & { id: string; box: Box };
const box = (x0: number, y0: number, x1: number, y1: number): Box => ({ x0, y0, x1, y1 });
const page = (number: number, ...own: Own[]): PageCandidates => ({
  number, trim: PAGE,
  candidates: own.map((one) => ({ kind: "picture", repeats: 0, isTaken: false, isCut: false, text: "", paragraphs: [], share: ((one.box.x1 - one.box.x0) * (one.box.y1 - one.box.y0)) / AREA, ...one })),
}) as unknown as PageCandidates;

/** Which of the pages' pictures are kept, where a model has all of them for decoration but those it is `said` to have kept. */
async function keptOn(pages: PageCandidates[], texts: string[], paint: (x: number, y: number) => number[], said: Record<number, string[]> = {}) {
  const pdf = fakePdf(pages.map(() => []));
  pdf.render = paintedRender(paint);
  const paragraphs = texts.map((text) => ({ page: 1, table: null, isPlaced: true, isCaption: false, inlines: [{ kind: "text", text, marks: {} }] }));
  const judged = pages.map((one) => {
    const parts = said[one.number] ?? [];
    return { page: one, reply: { pictures: parts.map((id) => ({ parts: [id], kind: "photo" })), decoration: one.candidates.filter(({ id, kind }) => kind !== "text" && !parts.includes(id)).map(({ id }) => id), unsure: [] } };
  });
  const { kept, judged: after } = await overruled({ paragraphs } as unknown as IdmlBook, pdf, judged, () => false);
  return { ids: kept.map((one) => `${one.page.number}|${one.id}`), replies: after.map(({ reply }) => reply as { pictures: { parts: string[]; caption?: string[]; words?: string[] }[] }) };
}

/** What has many colours, and a ground of one. */
const drawn = (x: number, y: number): number[] => [(x * 7) % 200, (y * 5) % 200, 120];
const plain = (): number[] => [210, 225, 200];
const labels = (...texts: string[]): Own[] => texts.map((text, i) => ({ id: `T${i + 1}`, kind: "text", text, paragraphs: [i], box: box(60 + i * 80, 100 + i * 60, 100 + i * 80, 112 + i * 60) }));

describe("what a model leaves out", () => {
  it("is kept on both pages of a spread where one half is", async () => {
    const half = (cutAt: "x0" | "x1"): Own => ({ id: "P1", box: box(0, 0, 400, 200), isCut: true, cutAt, graphics: ["map"] });
    expect((await keptOn([page(2, half("x1")), page(3, half("x0"))], [], plain, { 2: ["P1"] })).ids).toEqual(["3|P1"]);
    expect((await keptOn([page(2, half("x1")), page(3, { ...half("x0"), graphics: ["other"] })], [], plain, { 2: ["P1"] })).ids).toEqual([]);
  });

  it("is kept on both pages where what is kept of one half is only what is drawn up to the fold, which stands for all of it", async () => {
    const half = (cutAt: "x0" | "x1"): Own => ({ id: "P1", box: box(0, 0, 400, 500), isCut: true, cutAt, graphics: ["map"] });
    const upTo = (x0: number, x1: number): Own => ({ id: "P2", box: box(x0, 80, x1, 420) });
    const made = (right: Own) => keptOn([page(2, half("x1"), upTo(200, 400)), page(3, half("x0"), right)], [], plain, { 3: ["P2"] });
    expect((await made(upTo(0, 200))).ids).toEqual(["2|P1"]);
    // One that stands on the half by itself is another picture.
    expect((await made(upTo(100, 300))).ids).toEqual([]);
  });

  it("is kept with the caption that is nearest to it, but not one too small for a picture", async () => {
    const caption: Own = { id: "T1", kind: "text", text: "圖1　木橋", paragraphs: [0], box: box(100, 305, 200, 317) };
    const near: Own = { id: "P1", box: box(60, 160, 260, 300) };
    const made = await keptOn([page(1, near, { id: "P2", box: box(60, 420, 260, 560) }, caption)], ["圖1　木橋"], drawn);
    expect(made.ids).toEqual(["1|P1"]);
    expect(made.replies[0]!.pictures[0]).toMatchObject({ parts: ["P1"], caption: ["T1"] });
    expect((await keptOn([page(1, { id: "P1", box: box(100, 270, 140, 300) }, caption)], ["圖1　木橋"], drawn)).ids).toEqual([]);
  });

  it("is kept where it is large and has labels, and these are its words", async () => {
    const names = ["山谷", "木橋", "鐘樓"];
    const made = await keptOn([page(1, { id: "P1", box: PAGE }, ...labels(...names))], names, drawn);
    expect(made.ids).toEqual(["1|P1"]);
    expect(made.replies[0]!.pictures[0]!.words).toEqual(["T1", "T2", "T3"]);
    expect((await keptOn([page(1, { id: "P1", box: PAGE }, ...labels("山谷", "木橋"))], names, drawn)).ids).toEqual([]);
    expect((await keptOn([page(1, { id: "P1", box: box(40, 80, 300, 300) }, ...labels(...names))], names, drawn)).ids).toEqual([]);
  });

  it("stays out where it is bare paper, or the ground that another picture stands on", async () => {
    const names = ["山谷", "木橋", "鐘樓"];
    const own = page(1, { id: "P1", box: PAGE }, { id: "P2", box: box(100, 320, 300, 520) }, ...labels(...names));
    expect((await keptOn([own], names, plain, { 1: ["P2"] })).ids).toEqual([]);
    // The white about a tint that does not reach the edges of its page is no picture either.
    expect((await keptOn([own], names, (x, y) => (x < 60 || y < 60 ? [255, 255, 255] : plain()), { 1: ["P2"] })).ids).toEqual([]);
    expect((await keptOn([own], names, drawn, { 1: ["P2"] })).ids).toEqual(["1|P1"]);
  });

  it("is the picture on a ground and not the ground, which the caption is printed on too", async () => {
    const photo = box(60, 160, 260, 300);
    const caption: Own = { id: "T1", kind: "text", text: "圖1　木橋", paragraphs: [0], box: box(100, 305, 200, 317) };
    // The ground is of two tints, and so more than paper.
    const paint = (x: number, y: number): number[] => (x >= photo.x0 && x < photo.x1 && y >= photo.y0 && y < photo.y1 ? drawn(x, y) : y > 370 ? [150, 170, 140] : plain());
    const made = await keptOn([page(1, { id: "P1", box: box(20, 100, 380, 400) }, { id: "P2", box: photo }, caption)], ["圖1　木橋"], paint);
    expect(made.ids).toEqual(["1|P2"]);
    expect(made.replies[0]!.pictures[0]).toMatchObject({ parts: ["P2"], caption: ["T1"] });
  });
});
