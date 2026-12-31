import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import { buildIdmlWith, prepareIdmlWith, type IdmlBuildInput, type IdmlBuildResult } from "../../src/idml/build.js";
import { toldByRounds, type IdmlProgress } from "../../src/idml/progress.js";
import { readIdml, type IdmlBook } from "../../src/idml/read.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import type { PdfSource } from "../../src/tables/pdf.js";
import { chapter, FRAME, LINES, TITLE } from "../helpers/make-book.js";
import { fakePdf, makeIdml, paintedRender } from "../helpers/make-idml.js";

const PAGES = [chapter("第一章　晨霧", ...LINES), chapter("第二章　榕樹", ...LINES), chapter("第三章　鐘聲", ...LINES)];
const PICTURES = 3;
const meta = { title: "測試書", author: "作者" } as Parameters<typeof buildIdmlWith>[0]["meta"];
const processor = await nodeImageProcessor();

/** A PDF with a picture on each page, which tells of the pages it draws, and does `before` ahead of each. */
function pdfOf(before: (count: number) => void | Promise<void> = () => {}): { pdf: PdfSource; drawn: number[] } {
  const drawn: number[] = [];
  const paint = paintedRender((x, y) => [(x * 3) % 256, (y * 5) % 256, 90]);
  const pdf: PdfSource = {
    ...fakePdf(PAGES.map(({ print }) => print)),
    render: async (number, scale) => {
      await before(drawn.length + 1);
      drawn.push(number);
      return paint(number, scale);
    },
  };
  return { pdf, drawn };
}
const read = async (more: Partial<Parameters<typeof readIdml>[0]> = {}): Promise<IdmlBook> => readIdml({
  idml: await makeIdml({
    pages: PAGES.length, styles: TITLE, stories: Object.fromEntries(PAGES.map(({ story }, i) => [`s${i}`, story])),
    items: PAGES.flatMap((_, page) => [{ page, box: FRAME, story: `s${page}` }, { page, box: [100, 300, 300, 450] as [number, number, number, number], file: "a.jpg", id: `p${page}` }]),
  }),
  pdf: pdfOf().pdf, ...more,
});

/** All of an EPUB but when it was made. */
async function partsOf({ epub, report, counts }: IdmlBuildResult): Promise<unknown> {
  const zip = await JSZip.loadAsync(epub);
  const parts = await Promise.all(Object.keys(zip.files).sort().map(async (path) => [path, (await zip.file(path)?.async("binarystring"))?.replace(/<meta property="dcterms:modified">[^<]*</, "").replace(/urn:uuid:[\da-f-]+/g, "")]));
  return { parts, report, counts };
}
const failure = (task: Promise<unknown>): Promise<unknown> => task.then(() => null, (error: unknown) => error);

describe("the progress of a book", () => {
  it("is told by stage when it is read, with those done of all where they can be counted", async () => {
    const told: IdmlProgress[] = [];
    const pages: number[] = [];
    await read({ onProgress: (one) => told.push(one), onPage: (page) => pages.push(page) });
    expect([...new Set(told.map(({ stage }) => stage))]).toEqual(["read-file", "read-texts", "read-signs", "read-pictures", "read-pages", "read-titles"]);
    for (const stage of ["read-texts", "read-pictures"]) expect(told.filter((one) => one.stage === stage)).toEqual([0, 1, 2, 3].map((done) => ({ stage, done, total: 3 })));
    expect(told[0]).toEqual({ stage: "read-file" });
    const over = told.filter(({ stage }) => stage === "read-pages");
    expect([over[0], over.at(-1)]).toEqual([0, 3].map((done) => ({ stage: "read-pages", done, total: 3 })));
    expect(pages).toEqual([1, 2, 3]);
  });

  it("goes on by page over the rounds of a stage, never back, nor too often", async () => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    try {
      const told: number[] = [];
      const own = pdfOf(() => { now += 90; }).pdf;
      const { pdf, next } = toldByRounds({ ...own, numPages: 100 }, 2, (done) => told.push(done));
      const draw = async (pages: number[]): Promise<void> => { for (const page of pages) await pdf.render(page, 1); };
      const pages = Array.from({ length: 100 }, (_, i) => i + 1);
      now = 1000;
      await Promise.all(pages.map((page) => pdf.page(((page - 1) % PAGES.length) + 1)));
      await pdf.page(PAGES.length);
      expect(told).toEqual([]);
      now = 0;
      await draw(pages);
      await draw([5, 6, 7]);
      next();
      const first = told.length;
      expect(told.at(-1)).toBe(50);
      // Of 9 seconds, a fifth of one at the least between two.
      expect(first).toBeGreaterThan(20);
      expect(first).toBeLessThanOrEqual(46);
      await draw(pages.slice(60));
      expect(told[first]).toBeGreaterThanOrEqual(80);
      next();
      expect(told.at(-1)).toBe(100);
      expect(told).toEqual([...new Set(told)].sort((a, b) => a - b));
    } finally { clock.mockRestore(); }
  });

  it("is told by stage when the EPUB is made, and at once for what was cut out before", async () => {
    const book = await read();
    const { pdf, drawn } = pdfOf();
    const ahead: IdmlProgress[] = [];
    await prepareIdmlWith({ book, pdf, onProgress: (one) => ahead.push(one) }, processor);
    expect(ahead).toEqual([...[0, 1, 2, 3].map((done) => ({ stage: "cut-pictures", done, total: PICTURES })), { stage: "cut-diagrams" }]);
    const count = drawn.length;
    expect(count).toBeGreaterThan(0);

    const told: IdmlProgress[] = [];
    await buildIdmlWith({ book, pdf, meta, onProgress: (one) => told.push(one) }, processor);
    expect([...new Set(told.map(({ stage }) => stage))]).toEqual(["cut-pictures", "cut-diagrams", "cut-tables", "cut-openers", "cut-plates", "write", "check"]);
    expect(told.filter(({ stage }) => stage === "cut-pictures").at(-1)).toEqual({ stage: "cut-pictures", done: PICTURES, total: PICTURES });
    // The pictures are not drawn again, whatever else is looked at.
    const alone = pdfOf();
    await buildIdmlWith({ book: await read(), pdf: alone.pdf, meta }, processor);
    expect(drawn.length).toBe(alone.drawn.length);
  });

  it("changes nothing of the EPUB or its report", async () => {
    const plain = await partsOf(await buildIdmlWith({ book: await read(), pdf: pdfOf().pdf, meta }, processor));
    const { signal } = new AbortController();
    const book = await read({ signal, onProgress: () => {} });
    await prepareIdmlWith({ book, pdf: pdfOf().pdf, signal, onProgress: () => {} }, processor);
    expect(await partsOf(await buildIdmlWith({ book, pdf: pdfOf().pdf, meta, signal, onProgress: () => {} }, processor))).toEqual(plain);
  });

  it("waits for no timer, which is slow in a tab not on show", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      const book = await read({ onProgress: () => {} });
      await prepareIdmlWith({ book, pdf: pdfOf().pdf }, processor);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
});

describe("work that is stopped", () => {
  it("ends with the reason, before the next page", async () => {
    const controller = new AbortController();
    const pages: number[] = [];
    const error = await failure(read({ signal: controller.signal, onPage: (page) => { pages.push(page); if (page === 2) controller.abort(); } }));
    expect(error).toMatchObject({ name: "AbortError" });
    expect(pages).toEqual([1, 2]);
    const reason = new Error("Closed");
    expect(await failure(read({ signal: AbortSignal.abort(reason) }))).toBe(reason);
  });

  it("keeps the pictures cut out by then", async () => {
    const book = await read();
    const controller = new AbortController();
    const first = pdfOf((count) => { if (count === 3) controller.abort(); });
    const done: (number | undefined)[] = [];
    expect(await failure(prepareIdmlWith({ book, pdf: first.pdf, signal: controller.signal, onProgress: (one) => done.push(one.done) }, processor))).toMatchObject({ name: "AbortError" });
    expect(done.at(-1)).toBeLessThanOrEqual(PICTURES);
    const second = pdfOf();
    await prepareIdmlWith({ book, pdf: second.pdf }, processor);
    expect(new Set(second.drawn).has(1)).toBe(false);
    expect(second.drawn.length).toBeLessThan(PICTURES);
  });

  it("does not stop the making of the EPUB that took it over, nor does a PDF that fails there", async () => {
    const plain = await partsOf(await buildIdmlWith({ book: await read(), pdf: pdfOf().pdf, meta }, processor));
    for (const isClosed of [false, true]) {
      const book = await read();
      const controller = new AbortController();
      let go = (): void => {};
      const isHeld = new Promise<void>((resolve) => { go = resolve; });
      let isAt = (): void => {};
      const isDrawing = new Promise<void>((resolve) => { isAt = resolve; });
      const behind = pdfOf(async (count) => {
        if (count < 2) return;
        isAt();
        await isHeld;
        if (isClosed) throw new Error("The PDF is closed");
        controller.signal.throwIfAborted();
      });
      const ahead = failure(prepareIdmlWith({ book, pdf: behind.pdf, signal: controller.signal }, processor));
      await isDrawing;
      const building = buildIdmlWith({ book, pdf: pdfOf().pdf, meta }, processor);
      // Time for it to come to wait for the picture at hand.
      await new Promise((resolve) => { setTimeout(resolve, 100); });
      if (!isClosed) controller.abort();
      go();
      expect(await ahead).toBeInstanceOf(Error);
      expect(await partsOf(await building)).toEqual(plain);
    }
  });

  it("leaves the work behind going when the making of the EPUB is stopped", async () => {
    const book = await read();
    const controller = new AbortController();
    const ahead = prepareIdmlWith({ book, pdf: pdfOf().pdf }, processor);
    const building = failure(buildIdmlWith({ book, pdf: pdfOf(() => { controller.abort(); }).pdf, meta, signal: controller.signal, onProgress: ({ done }) => { if (done === 1) controller.abort(); } }, processor));
    await ahead;
    expect(await building).toMatchObject({ name: "AbortError" });
  });

  it("ends before the next picture though all of them come from the work behind", async () => {
    const book = await read();
    const behind = pdfOf();
    const ahead = prepareIdmlWith({ book, pdf: behind.pdf }, processor);
    const controller = new AbortController();
    const told: IdmlProgress[] = [];
    const building = failure(buildIdmlWith({ book, pdf: pdfOf().pdf, meta, signal: controller.signal, onProgress: (one) => { told.push(one); if (one.done === 1) controller.abort(); } }, processor));
    expect(await building).toMatchObject({ name: "AbortError" });
    await ahead;
    // Nor is anything told after that, which would mix with what is told of the next time.
    expect(told).toEqual([0, 1].map((done) => ({ stage: "cut-pictures", done, total: PICTURES })));
  });

  it("does not stop the next making of the EPUB, though that waits for the same picture as the ones that are stopped", async () => {
    const plain = await partsOf(await buildIdmlWith({ book: await read(), pdf: pdfOf().pdf, meta }, processor));
    const book = await read();
    const controller = new AbortController();
    const { signal } = controller;
    let go = (): void => {};
    const isHeld = new Promise<void>((resolve) => { go = resolve; });
    let isAt = (): void => {};
    const isDrawing = new Promise<void>((resolve) => { isAt = resolve; });
    const behind = pdfOf(async () => {
      isAt();
      await isHeld;
      signal.throwIfAborted();
    });
    const stopped = [failure(prepareIdmlWith({ book, pdf: behind.pdf, signal }, processor))];
    await isDrawing;
    const wait = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 100); });
    stopped.push(failure(buildIdmlWith({ book, pdf: pdfOf().pdf, meta, signal }, processor)));
    await wait();
    const next = buildIdmlWith({ book, pdf: pdfOf().pdf, meta }, processor);
    await wait();
    controller.abort();
    go();
    for (const one of await Promise.all(stopped)) expect(one).toMatchObject({ name: "AbortError" });
    expect(await partsOf(await next)).toEqual(plain);
  });

  it("gives nothing when it is stopped at the last stage", async () => {
    /** Stops once the stage has begun, after what looks at that. */
    const stopAt = (last: string): Pick<IdmlBuildInput, "signal" | "onProgress"> => {
      const controller = new AbortController();
      const { signal } = controller;
      let isLast = false;
      const look = signal.throwIfAborted.bind(signal);
      signal.throwIfAborted = (): void => {
        look();
        if (isLast) controller.abort();
      };
      return { signal, onProgress: ({ stage }) => { isLast = stage === last; } };
    };
    const book = await read();
    expect(await failure(buildIdmlWith({ book, pdf: pdfOf().pdf, meta, ...stopAt("check") }, processor))).toMatchObject({ name: "AbortError" });
    expect(await failure(read(stopAt("read-titles")))).toMatchObject({ name: "AbortError" });
  });

  it("is told of when it fails for good", async () => {
    const book = await read();
    const broken = new Error("Not drawn");
    const { pdf } = pdfOf(() => { throw broken; });
    expect(await failure(buildIdmlWith({ book, pdf, meta }, processor))).toBe(broken);
  });
});
