import type { ParaInfo } from "../types.js";
import { lookAt } from "./broken-titles.js";
import type { CountedTitles } from "./counted-titles.js";
import { TITLE_CHARS, bodyLook, isQuotation, type IdmlLabel, type Level } from "./headings.js";
import { append, mainOf } from "./lists.js";
import type { PossibleTitles } from "./possible.js";
import type { RepeatedTitles } from "./repeated-titles.js";
import { DEEPEST, type TitleGroup } from "./title-groups.js";

type Role = IdmlLabel["role"];
const roleOf = (level: number): Role => (level ? (`h${level}` as Role) : "body");
const levelOf = (role: Role): Level | 0 => (role === "body" ? 0 : (Number(role[1]) as Level));
const byIndex = (labels: Iterable<IdmlLabel>): IdmlLabel[] => [...labels].sort((a, b) => a.index - b.index);

/** What is known of the titles of a book, `infos` having the levels that it gives them. */
interface Titled {
  infos: ParaInfo[];
  joined: ReadonlyMap<number, number>;
  sections: ReadonlySet<number>;
  signedTitles: ReadonlySet<number>;
  repeated: readonly RepeatedTitles[];
  titleGroups: readonly TitleGroup[];
  possible: readonly PossibleTitles[];
  counted?: CountedTitles;
}

/** Whether a line is the number over a section and no more. */
const isNumberOver = ({ sections, signedTitles, joined }: Pick<Titled, "sections" | "signedTitles" | "joined">, at: number): boolean => sections.has(at) && !signedTitles.has(at) && !joined.has(at);

/** The short lines of text that are set as one that a model names is, but not as the text, for those of no group: a sentence in bold among others is no title by itself. */
function othersNamed(infos: ParaInfo[], named: number[], grouped: ReadonlySet<number>): number[][] {
  const { size, bold } = bodyLook(infos);
  const isApart = ({ headingLevel, fontSizePt, text, bold: isBold }: ParaInfo): boolean => !headingLevel && (fontSizePt !== size || String(isBold) !== bold) && text.trim() !== "" && text.length <= TITLE_CHARS;
  const lookOf = ({ index }: ParaInfo): string => lookAt({ infos }, index);
  const looks = new Set(named.flatMap((at) => (grouped.has(at) || !infos[at] || !isApart(infos[at]) ? [] : [lookOf(infos[at])])));
  const own = new Map<string, number[]>();
  for (const info of infos) if (looks.has(lookOf(info)) && isApart(info) && !grouped.has(info.index)) append(own, lookOf(info), info.index);
  return [...own.values()];
}

/**
 * The labels of a model with one answer for all that is set alike: what it says of more than half of a group is so for the whole of it, and else the group stays as the book has it.
 * A line it says nothing of counts as left as it is. It has no say in the numbers over sections, in chapters that their numbers tell, nor in titles that how they are set tells by itself.
 */
export function labelsByGroup({ infos, joined, sections, signedTitles, repeated, titleGroups, possible, counted }: Titled, labels: IdmlLabel[]): IdmlLabel[] {
  const out = new Map(labels.map((label) => [label.index, label]));
  const seconds = new Set(joined.values());
  // A number joined to the name of its section is a title as others are, and so is one the book has as text.
  const isSettled = (at: number): boolean => seconds.has(at) || (isNumberOver({ sections, signedTitles, joined }, at) && infos[at]!.headingLevel > 0);
  for (const { index } of labels) if (isSettled(index)) out.delete(index);
  const inferred = new Set(repeated.flatMap(({ own }) => own));
  for (const at of [...inferred, ...(counted?.titles ?? []), ...[...out.keys()].filter((one) => !infos[one]?.headingLevel && isQuotation(infos[one]?.text ?? ""))]) out.delete(at);
  const groups = [...titleGroups, ...possible].map(({ own }) => own);
  for (const group of [...groups, ...othersNamed(infos, [...out.keys()], new Set(groups.flat()))]) {
    const own = group.filter((at) => !isSettled(at) && !inferred.has(at));
    if (own.length < 2) continue;
    const votes = new Map<Role, number>();
    for (const at of own) {
      const role = out.get(at)?.role ?? roleOf(infos[at]!.headingLevel);
      votes.set(role, (votes.get(role) ?? 0) + 1);
    }
    const role = mainOf(votes)!;
    const isAgreed = votes.get(role)! * 2 > own.length;
    for (const at of own) {
      const label = out.get(at);
      if (!isAgreed || role === roleOf(infos[at]!.headingLevel)) out.delete(at);
      else if (label?.role !== role) out.set(at, { index: at, role });
    }
  }
  return byIndex(out.values());
}

/**
 * The labels with the numbers over sections a level under the title each is of, however that has been moved, and the titles that only how they are set tells as far under it as they were.
 * Where that title is now text, the one over it counts. With none over it, a number stays as the book has it, and so do those that are `settled` by hand or labelled as text.
 */
export function numbersUnder({ infos, joined, sections, signedTitles, repeated, counted }: Omit<Titled, "titleGroups" | "possible">, labels: IdmlLabel[], settled: ReadonlySet<number> = new Set()): IdmlLabel[] {
  const out = new Map(labels.map((label) => [label.index, label]));
  const seconds = new Set(joined.values());
  const inferred = new Set(repeated.flatMap(({ own }) => own));
  const isNumber = (at: number): boolean => isNumberOver({ sections, signedTitles, joined }, at);
  /** The titles that a line is under, as the book has them, with the level each has now. */
  const over: { level: number; now: number }[] = [];
  /** The level of the chapter a line is in, as a line that was parted from its name may be over its number. */
  let chapter = 0;
  for (const { index, headingLevel: level } of infos) {
    if (!level || seconds.has(index)) continue;
    while (over.length && over.at(-1)!.level >= level) over.pop();
    const label = out.get(index);
    const given = label ? levelOf(label.role) : level;
    if (counted?.titles.has(index)) chapter = given;
    if (!isNumber(index) && !inferred.has(index)) {
      over.push({ level, now: given });
      continue;
    }
    const parent = over.filter(({ now }) => now > 0).at(-1);
    const now = !parent || settled.has(index) || label?.role === "body" ? given : Math.min(DEEPEST, Math.max(parent.now, counted?.numbers.has(index) ? chapter : 0) + (isNumber(index) ? 1 : level - parent.level));
    if (now !== given) out.set(index, { index, role: roleOf(now) });
    if (inferred.has(index)) over.push({ level, now });
  }
  return byIndex(out.values());
}
