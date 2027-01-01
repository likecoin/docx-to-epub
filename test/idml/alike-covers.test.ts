import { describe, expect, it } from "vitest";
import { coverLikeness, isOnCover } from "../../src/idml/alike-covers.js";
import type { Raster } from "../../src/tables/pdf.js";

/** A cover of 240 by 340 with a hill, a sun and some lines of a title, coloured by `ink`. */
function cover(ink: (light: number) => [number, number, number], more: (x: number, y: number) => boolean = () => false): Raster {
  const [width, height] = [240, 340];
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const isTitle = y > 40 && y < 80 && x > 30 && x < 200 && x % 24 < 14;
    const light = more(x, y) || isTitle ? 20 : y > 220 + 40 * Math.sin(x / 40) ? 70 : Math.hypot(x - 180, y - 140) < 30 ? 250 : 170;
    data.set(ink(light), (y * width + x) * 4);
  }
  return { data, width, height };
}
const grey = (light: number): [number, number, number] => [light, light, light];
const coloured = (light: number): [number, number, number] => [light, light * 0.85, light * 0.6];
const isLine = (x: number, y: number): boolean => y > 290 && y < 302 && x > 30 && x < 150 && x % 12 < 7;

describe("a page that is the cover once more", () => {
  it("is known by its design, whatever the colours", () => {
    const same = coverLikeness(cover(grey), cover(coloured))!;
    expect(same.alike).toBeGreaterThan(0.95);
    expect(same.extra).toBeLessThan(0.2);
  });
  it("is not another design, nor a sign on one ground", () => {
    const other = cover(coloured);
    other.data.reverse();
    expect(coverLikeness(cover(grey), other)!.alike).toBeLessThan(0.5);
    const sign = cover(() => [230, 230, 230]);
    expect(coverLikeness(sign, cover(coloured))).toBeNull();
  });
  it("shows a line that the cover has not", () => {
    const box = { x0: 30, y0: 288, x1: 152, y1: 304 };
    const [page, plain, lettered] = [cover(grey, isLine), cover(coloured), cover(coloured, isLine)];
    expect(isOnCover(page, 1, box, lettered, coverLikeness(page, lettered)!.part)).toBe(true);
    expect(isOnCover(page, 1, box, plain, coverLikeness(page, plain)!.part)).toBe(false);
  });
});
