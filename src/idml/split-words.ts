import { append } from "./lists.js";
import { lettersOf, type Place } from "./print.js";
import { textOf } from "./stories.js";
import type { StoryPara, TextFrame } from "./types.js";

/** Each part has so many letters, as a number beside a name in a list of contents is none. */
const PART = 2;

/**
 * Puts together the words that a page has in two frames, where each has all of them but shows only its own part and has the rest in no colour, as a title in two columns does.
 * Print must have both parts in their frames, where `find` looks for them. The second story gives its words to the first.
 */
export function joinSplitWords(stories: Map<string, StoryPara[]>, frames: ReadonlyMap<string, TextFrame[]>, find: (para: StoryPara, frame: TextFrame) => Place | null): void {
  const parts = [...stories].flatMap(([id, [para, ...more]]) => {
    const [frame, ...others] = frames.get(id) ?? [];
    const [own, ...rest] = para?.unpainted ?? [];
    if (!para || !own || !frame || more.length || others.length || rest.length || para.table !== null) return [];
    const [whole, kept, place] = [lettersOf(own.whole), lettersOf(own.kept), find(para, frame)];
    return kept.length >= PART && place ? [{ id, para, whole, kept, place }] : [];
  });
  const pairs = new Map<string, typeof parts>();
  for (const part of parts) append(pairs, `${part.place.page}|${part.whole}`, part);
  for (const [one, other, ...more] of pairs.values()) {
    if (!one || !other || more.length) continue;
    const [first, second] = [[one, other], [other, one]].find(([a, b]) => a!.kept + b!.kept === one.whole) ?? [];
    if (!first || !second) continue;
    // Each may still have the space or the break between the two.
    const isParted = /\s$/.test(textOf(first.para));
    const from = isParted ? second.para.inlines.findIndex((one) => one.kind !== "break" && (one.kind !== "text" || one.text.trim())) : 0;
    first.para.inlines = [...first.para.inlines, ...second.para.inlines.slice(from).map((one, i) => (isParted && !i && one.kind === "text" ? { ...one, text: one.text.trimStart() } : one))];
    first.para.split = { place: first.place, parts: [first.kept, second.kept] };
    delete first.para.unpainted;
    stories.get(second.id)!.splice(0);
  }
}
