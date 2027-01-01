import { areaOf, around, clipped, grown, overlap } from "./layout.js";
import { isSame, type Judged } from "./judge.js";
import type { Box } from "./types.js";

/** A photograph this much of which lies over or under another is not whole without it. */
const LAPPED = 0.1;
/** An image that has this much of itself within a picture is of it. */
const WITHIN = 0.8;

/** What a picture shows of photographs, without the paper or the frame around them. */
export function photographIn(box: Box, images: Box[]): Box {
  const own = images.filter((one) => overlap(one, box) >= WITHIN * areaOf(one));
  return own.length ? own.reduce(around) : box;
}

/** A photograph that print lays on a ground is cut this far within its edge, in points, where the two run into each other. */
const EDGE = 0.3;
/** One that takes less than this of its frame is but a part of what is there. */
const IN_FRAME = 0.3;
/** Other photographs together show so much of themselves in the frame, and the shadow of one beside it less. */
const ANOTHER = 0.1;
/** What lies under so much of it may be its shadow. */
const SHADOW = 0.8;

/** A photograph without the ground that shows between it and its frame, or the frame where anything is drawn in between. */
export function unframed(frame: Box, images: Box[], drawn: Box[]): Box {
  const own = images.filter((one) => areaOf(one) > 0 && overlap(one, grown(frame, 1)) >= 0.99 * areaOf(one));
  if (!own.length) return frame;
  const edge = clipped(own.reduce(around), frame);
  // Others that the edge of the frame cuts through may be seen in it beside this one, unlike a ground that runs on past all its sides.
  const besides = images.filter((one) => !own.includes(one) && overlap(one, edge) < SHADOW * areaOf(edge) && overlap(one, frame) < 0.99 * areaOf(frame));
  if (besides.reduce((sum, one) => sum + overlap(one, frame) - overlap(one, edge), 0) >= ANOTHER * areaOf(frame)) return frame;
  // One that fills its frame has nothing around it to be rid of.
  if (areaOf(edge) >= 0.999 * areaOf(frame)) return frame;
  // A shadow is as the photograph, but to one side of it, where a line around it takes in all of it.
  const isShadow = (one: Box): boolean => overlap(one, edge) >= SHADOW * areaOf(edge) && overlap(one, edge) < 0.9999 * areaOf(edge);
  if (areaOf(edge) < IN_FRAME * areaOf(frame) || drawn.some((one) => overlap(grown(one, 0.1), frame) > 0 && overlap(one, edge) < areaOf(one) && !isShadow(one))) return frame;
  return grown(edge, -EDGE);
}

/** The groups of photographs that print lays over each other, each over or under some other of its group; one that is all within another is no such. */
export function lappedIn(judged: Judged[], extentOf: (one: Judged) => Box): Judged[][] {
  const extents = new Map(judged.map((one) => [one, extentOf(one)]));
  const isLapped = (a: Judged, b: Judged): boolean => {
    const [p, q] = [extents.get(a)!, extents.get(b)!];
    return !isSame(p, q) && overlap(p, q) >= LAPPED * Math.min(areaOf(p), areaOf(q));
  };
  let groups: Judged[][] = [];
  for (const one of judged) {
    const own = groups.filter((group) => group.some((other) => isLapped(one, other)));
    groups = [...groups.filter((group) => !own.includes(group)), [...own.flat(), one]];
  }
  return groups.filter((group) => group.length > 1).map((group) => judged.filter((one) => group.includes(one)));
}

/** A group of them as one picture, laid as in print. */
export const asOne = (group: Judged[]): Judged => ({
  kind: "photo", parts: group.flatMap(({ parts }) => parts), box: group.map(({ box }) => box).reduce(around),
  caption: group.flatMap(({ caption }) => caption), words: group.flatMap(({ words }) => words),
});
