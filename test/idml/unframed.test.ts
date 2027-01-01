import { describe, expect, it } from "vitest";
import { unframed } from "../../src/idml/lapped.js";
import type { Box } from "../../src/idml/types.js";

const box = (x0: number, y0: number, x1: number, y1: number): Box => ({ x0, y0, x1, y1 });
const rounded = ({ x0, y0, x1, y1 }: Box): number[] => [x0, y0, x1, y1].map(Math.round);

describe("a photograph in a frame larger than it", () => {
  const [frame, photo] = [box(100, 100, 300, 300), box(100, 180, 300, 280)];
  const page = box(0, 0, 400, 600);

  it("is cut to its own edge, with neither the ground of the page nor its shadow", () => {
    expect(rounded(unframed(frame, [page, photo], []))).toEqual([100, 180, 300, 280]);
    // Its shadow is an image around it, or a shape to one side.
    expect(rounded(unframed(frame, [page, box(92, 172, 322, 302), photo], [box(101, 181, 310, 292)]))).toEqual([100, 180, 300, 280]);
  });

  it("stays in its frame where a line goes around it or something is drawn beside it", () => {
    for (const drawn of [box(99, 179, 301, 281), box(120, 120, 180, 150)]) expect(unframed(frame, [page, photo], [drawn])).toEqual(frame);
  });

  it("is as its frame shows it where it is the larger, or but a small part of what is there", () => {
    expect(unframed(frame, [page, box(80, 90, 320, 330)], [])).toEqual(frame);
    expect(unframed(frame, [page, box(100, 100, 140, 140)], [])).toEqual(frame);
  });

  it("stays as it is where the edge of the frame cuts through another photograph, which it may show too", () => {
    expect(unframed(frame, [page, photo, box(60, 110, 200, 170)], [])).toEqual(frame);
    // So it may where there are several small ones.
    const small = [110, 150, 190, 230].map((x) => box(x, 80, x + 30, 140));
    expect(unframed(frame, [page, photo, ...small], [])).toEqual(frame);
    expect(unframed(frame, [page, photo, small[0]!], [])).not.toEqual(frame);
  });
});
