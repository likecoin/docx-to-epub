import { lettersOf } from "./print.js";
import type { BookPara } from "./read.js";
import type { Setting } from "./setting.js";
import { textOf } from "./stories.js";

/** An epigraph has no more letters, and no more lines, than this. */
const [MOST_LETTERS, MOST_LINES] = [240, 12];
/** Who said it, or where it is from, which a dash begins, has no more than this. */
const SOURCE_LETTERS = 60;
const SOURCE = /^[\s\u3000]*[—―─–－-]{1,3}[\s\u3000]*[^\s\u3000—―─–－-]/;
const SENTENCE = /[。！？!?…⋯：:][」』”’]?\s*$/;
/** The same in another language, on a line of its own. */
const SOURCE_AGAIN = /^\s*[（(][^（）()]+[）)]\s*$/;
/** All in quotation marks, with where it is from after it. */
const IN_ONE = /^\s*[「『“‘].+[」』”’]\s*[（(][^（）()]{2,40}[）)]\s*$/;

const [BEFORE, AFTER] = [/^m-top-/, /^m-bottom-/];

/** The epigraphs right under a title, each with its source, in the order the book has them. Whatever is not `isPlain` ends them, but what is in a box over them. A source is set at the middle or the end of its line, which `is.apart` tells. */
export function epigraphsUnder(order: BookPara[], is: Record<"title" | "boxed" | "plain" | "apart", (para: BookPara) => boolean>): BookPara[][] {
  const found: BookPara[][] = [];
  order.forEach((title, at) => {
    if (!is.title(title)) return;
    let from = at + 1;
    while (order[from] && !is.title(order[from]!) && is.boxed(order[from]!)) from += 1;
    for (;;) {
      const own = epigraphAt(order, from, (para) => is.plain(para) && !is.title(para) && !is.boxed(para), is.apart);
      if (!own) return;
      found.push(own);
      from += own.length;
    }
  });
  return found;
}

const endsInNote = ({ inlines }: BookPara): boolean => inlines.filter((one) => one.kind !== "text" || one.text.trim()).at(-1)?.kind === "note";

function epigraphAt(order: BookPara[], from: number, isPlain: (para: BookPara) => boolean, isApart: (para: BookPara) => boolean): BookPara[] | null {
  let letters = 0;
  for (let at = from; at < order.length && at - from <= MOST_LINES; at += 1) {
    const para = order[at]!;
    // One may begin at the foot of a page and go on over the next.
    if (!isPlain(para) || ![0, 1].includes(para.page - order[from]!.page)) return null;
    const text = textOf(para);
    if (at === from && IN_ONE.test(text) && lettersOf(text).length <= MOST_LETTERS) return [para];
    // One that a note says the source of ends where space parts it from the next.
    if (at > from && para.blanks && isApart(order[at - 1]!) && endsInNote(order[at - 1]!)) return order.slice(from, at);
    if (SOURCE.test(text)) {
      if (at === from || !isApart(para) || SENTENCE.test(text) || lettersOf(text).length > SOURCE_LETTERS) return null;
      const next = order[at + 1];
      const isAgain = next && isPlain(next) && next.page === para.page && SOURCE_AGAIN.test(textOf(next)) && lettersOf(textOf(next)).length <= SOURCE_LETTERS;
      return order.slice(from, at + (isAgain ? 2 : 1));
    }
    letters += lettersOf(text).length;
    if (!letters || letters > MOST_LETTERS) return null;
  }
  return null;
}

/** Leaves the space between two epigraphs to what holds each, and has none of their lines begin further in. Set on `settings`. */
export function setEpigraphs(epigraphs: BookPara[][], order: BookPara[], settings: Map<BookPara, Setting>): void {
  const without = (para: BookPara, space: RegExp): void => {
    const own = settings.get(para);
    if (own) own.classes = own.classes.filter((name) => !space.test(name));
  };
  epigraphs.forEach((own, i) => {
    for (const para of own) {
      const setting = settings.get(para);
      if (setting && !setting.classes.some((name) => /^(?:align|indent|h-indent)-/.test(name))) setting.classes.push("indent-0");
    }
    const next = epigraphs[i + 1];
    if (!next || order.indexOf(next[0]!) !== order.indexOf(own.at(-1)!) + 1) return;
    without(own.at(-1)!, AFTER);
    without(next[0]!, BEFORE);
  });
}

export const EPIGRAPH = "epigraph";
/** Each stays on one page with its source. */
export const epigraphCss = (html: string): string => (html.includes(`<div class="${EPIGRAPH}`) ? `div.${EPIGRAPH} { margin: 0 0 1em; margin-block: 0 1em; margin-inline: 0; page-break-inside: avoid; break-inside: avoid; }\n` : "");
