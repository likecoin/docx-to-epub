import { describe, expect, it } from "vitest";
import { pagesToJudge } from "../../src/idml/candidates.js";
import { IMAGE, SLIGHT, strayItems } from "../../src/idml/pictures.js";
import type { IdmlBook } from "../../src/idml/read.js";

const stray = ([[1, SLIGHT], [2, "圖形或標誌"], [3, IMAGE], [4, "圖形或標誌"], [5, IMAGE]] as const).map(([number, kind]) => ({ number, kind, box: { x0: 0, y0: 0, x1: 100, y1: 100 } }));

describe("the pages that a model is asked about", () => {
  it("are those with an image first, and then those with drawings, as only so many may be sent", () => {
    const pages = Array.from({ length: 5 }, (_, i) => ({ number: i + 1 }));
    expect(pagesToJudge({ files: [], stray, skipped: [{ number: 4 }], paragraphs: [], pictures: new Map(), print: pages, layout: { pages }, match: { offset: 0 } } as unknown as IdmlBook)).toEqual([3, 4, 5, 2, 1]);
  });

  it("are told of by themselves where nobody asked about them", () => {
    expect(strayItems(stray, new Set([2, 5]))).toMatchObject([
      { level: "yellow", code: "pdf-only-picture", pages: [1, 3, 4] },
      { level: "yellow", code: "pictures-unasked", pages: [2, 5], message: "有 2 頁未經 AI 判斷，圖沒有放入 EPUB，請按頁碼核對；如需要，請自行補圖" },
    ]);
    expect(strayItems(stray, new Set()).map(({ code }) => code)).toEqual(["pdf-only-picture"]);
  });
});
