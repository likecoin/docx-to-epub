import { describe, expect, it } from "vitest";
import { isPale } from "../../src/idml/capture.js";
import type { Raster } from "../../src/tables/pdf.js";

const [width, height] = [200, 150];
const drawn = (at: (x: number, y: number) => number): Raster => {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let i = 0; i < width * height; i += 1) data.fill(at(i % width, Math.floor(i / width)), i * 4, i * 4 + 3);
  return { data, width, height };
};
const ALL = { x0: 0, y0: 0, x1: width, y1: height };

describe("a pale picture", () => {
  it("is a tint or a faint pattern, be there a speck on it", () => {
    expect(isPale(drawn(() => 230), ALL)).toBe(true);
    expect(isPale(drawn((x, y) => (x < 10 && y < 10 ? 20 : x % 4 ? 255 : 225)), ALL)).toBe(true);
  });

  it("is no chart of a few thin dark lines, nor an empty page", () => {
    const isLine = (x: number, y: number): boolean => x === 20 || (y === 130 && x < 100);
    // The edges of a line are between its colour and that of the paper.
    expect(isPale(drawn((x, y) => (isLine(x, y) ? 20 : isLine(x - 1, y) || isLine(x, y - 1) ? 225 : 255)), ALL)).toBe(false);
    expect(isPale(drawn(() => 255), ALL)).toBe(false);
  });
});
