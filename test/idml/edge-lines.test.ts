import { describe, expect, it } from "vitest";
import { coverUp, isSeenOver } from "../../src/idml/capture.js";
import { roomAround } from "../../src/idml/openers.js";

const [WIDTH, HEIGHT] = [60, 80];
/** A page of one colour, with what `ink` says is drawn on it. */
const pageOf = (ink: (x: number, y: number) => boolean, ground = 255) => {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(ground);
  for (let y = 0; y < HEIGHT; y += 1) for (let x = 0; x < WIDTH; x += 1) if (ink(x, y)) data.fill(0, (y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3);
  return { width: WIDTH, height: HEIGHT, data };
};
const line = { x0: 29, y0: 0, x1: 31, y1: HEIGHT };

describe("a line of the page over a picture", () => {
  it("is seen where it shows, and is covered but for what is drawn across it", () => {
    const page = pageOf((x, y) => x === 30 || (y >= 40 && y < 50 && x > 10));
    expect(isSeenOver(page, line)).toBe(true);
    coverUp(page, line, 4);
    expect(page.data[(10 * WIDTH + 30) * 4]).toBe(255);
    expect(page.data[(45 * WIDTH + 30) * 4]).toBe(0);
  });

  it("is not seen under a ground, where a stroke goes through its place", () => {
    expect(isSeenOver(pageOf((x, y) => Math.abs(x - y) < 2, 180), line)).toBe(false);
    expect(isSeenOver(pageOf(() => false), line)).toBe(false);
  });
});

describe("a title page cut from white paper", () => {
  const trim = { x0: 0, y0: 0, x1: 400, y1: 600 };
  it("has about 3% of it free on each side", () => {
    const { x0, y0, x1, y1 } = roomAround({ x0: 100, y0: 100, x1: 294, y1: 488 }, trim);
    expect([(100 - x0) / (x1 - x0), (x1 - 294) / (x1 - x0), (100 - y0) / (y1 - y0), (y1 - 488) / (y1 - y0)].map((one) => one.toFixed(2))).toEqual(["0.03", "0.03", "0.03", "0.03"]);
  });
  it("ends at the edge of its page", () => expect(roomAround({ x0: 1, y0: 100, x1: 399, y1: 300 }, trim)).toMatchObject({ x0: 0, x1: 400 }));
});
