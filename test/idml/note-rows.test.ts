import { describe, expect, it } from "vitest";
import { pairInOrder } from "../../src/idml/note-rows.js";

describe("notes and marks of signs", () => {
  it("leave out the one pair that is out of order, and both of two that cross each other alone", () => {
    const notes = ["5", "2", "3", "4"].map((sign, i) => ({ sign, page: i + 2 }));
    const marks = ["2", "3", "5", "4"].map((sign, i) => ({ sign, page: [2, 3, 1, 4][i]! }));
    const pairsOf = (...of: number[]): string[] => [...pairInOrder(notes, of.map((i) => marks[i]!), 1).keys()].map(({ sign }) => sign);
    expect(pairsOf(0, 1, 3, 2)).toEqual(["2", "3", "4"]);
    expect(pairsOf(0, 2)).toEqual([]);
  });
});
