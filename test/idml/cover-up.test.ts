import { describe, expect, it } from "vitest";
import { coverUp } from "../../src/idml/capture.js";

/** A white page of 40 by 40 with black where `isInk` tells. */
const paper = (isInk: (x: number, y: number) => boolean): { data: Uint8ClampedArray; width: number; height: number } => {
  const data = new Uint8ClampedArray(40 * 40 * 4).fill(255);
  for (let y = 0; y < 40; y += 1) for (let x = 0; x < 40; x += 1) if (isInk(x, y)) data.fill(0, (y * 40 + x) * 4, (y * 40 + x) * 4 + 3);
  return { data, width: 40, height: 40 };
};
const inkIn = ({ data }: { data: Uint8ClampedArray }): number => Array.from({ length: 1600 }, (_, i) => data[i * 4]!).filter((value) => value === 0).length;

describe("a mark of the book on a page that is kept as a picture", () => {
  const isDigit = (x: number, y: number): boolean => x >= 14 && x < 17 && y >= 14 && y < 20;
  it("is covered with the paper around it", () => {
    const page = paper(isDigit);
    coverUp(page, { x0: 10, y0: 10, x1: 22, y1: 24 });
    expect(inkIn(page)).toBe(0);
  });
  it("goes from beside a drawing, which stays as it is", () => {
    const isDrawn = (x: number, y: number): boolean => x >= 20 && y >= 8 && y < 32;
    const page = paper((x, y) => isDigit(x, y) || isDrawn(x, y));
    coverUp(page, { x0: 10, y0: 6, x1: 24, y1: 24 });
    expect(inkIn(page)).toBe(inkIn(paper(isDrawn)));
  });
  it("leaves a drawing alone that a line runs into", () => {
    const isDrawn = (x: number, y: number): boolean => x >= 21 && y >= 20;
    const page = paper((x, y) => x === 20 || isDrawn(x, y));
    coverUp(page, { x0: 19, y0: 0, x1: 21, y1: 39 }, 4);
    expect(Array.from({ length: 19 }, (_, y) => page.data[((y + 1) * 40 + 20) * 4])).toEqual(Array(19).fill(255));
    expect(page.data[(30 * 40 + 25) * 4]).toBe(0);
  });
});
