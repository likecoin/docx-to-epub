import { withoutRadicals } from "./radicals.js";

/** Letters and digits alone, as the two files space and punctuate alike but store it differently. */
export const lettersOf = (text: string): string => withoutRadicals(text.normalize("NFKC")).replace(/[^\p{L}\p{N}]/gu, "");
/** Where a text goes on after so many of its letters. */
export function indexAfter(text: string, count: number): number {
  let [letters, at] = [0, 0];
  for (const one of text) {
    if (letters >= count) break;
    letters += lettersOf(one).length;
    at += one.length;
  }
  return at;
}
/** All but the room between, in plain letters. */
export const unspaced = (text: string): string => text.normalize("NFKC").replace(/\s/g, "");
/** With its wide digits as plain ones, letter for letter. */
export const plainDigits = (text: string): string => text.replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0));
/** What has a letter to it, and is not only spaces and signs. */
export const HAS_LETTERS = /[\p{L}\p{N}]/u;

/** The share of the longer of two names that both have, whatever the order, and the letters that only one has. */
export function compareLetters(one: string, other: string): { shared: number; left: string[] } {
  const [own, left] = [[...one], [...other]];
  const longest = Math.max(own.length, left.length, 1);
  const only = own.filter((letter) => {
    const at = left.indexOf(letter);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
  return { shared: (own.length - only.length) / longest, left: [...only, ...left] };
}
