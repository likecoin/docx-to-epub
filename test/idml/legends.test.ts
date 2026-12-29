import { describe, expect, it } from "vitest";
import { legendsIn } from "../../src/idml/legends.js";
import type { BookPara } from "../../src/idml/read.js";

const lines = (...own: [page: number, text: string][]): BookPara[] => own.map(([page, text]) => ({ page, table: null, inlines: [{ kind: "text", text, marks: {} }] }) as unknown as BookPara);

describe("the keys of maps", () => {
  it("are lines of names that come back page after page, with another name or not", () => {
    expect([...legendsIn(lines([1, "山谷　木橋"], [2, "木橋　山谷"], [3, "山谷　木橋"], [4, "山谷　木橋　鐘樓"], [5, "牧人趕着羊群。"]))]).toEqual([0, 1, 2, 3]);
  });

  it("are none where the names are on few pages, or a line is a caption or a sentence", () => {
    expect(legendsIn(lines([1, "山谷　木橋"], [2, "山谷　木橋"])).size).toBe(0);
    expect(legendsIn(lines(...[1, 2, 3].map((page): [number, string] => [page, "圖1　木橋"]))).size).toBe(0);
    expect(legendsIn(lines(...[1, 2, 3].map((page): [number, string] => [page, "木橋　某某攝"]))).size).toBe(0);
    expect(legendsIn(lines(...[1, 2, 3].map((page): [number, string] => [page, "木橋"]))).size).toBe(0);
  });
});
