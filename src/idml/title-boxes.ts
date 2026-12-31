import type { ReportItem } from "../types.js";
import { lettersOf } from "./print.js";
import type { BookPara, IdmlBook } from "./read.js";
import { textOf } from "./stories.js";
import { pageIn, told } from "./structure.js";

/** With fewer letters, what is in a box over a title is the number of the chapter or the name of its part. */
const BOX_LEAST = 24;
/** So many titles with a box over them tell that the boxes are of what follows. */
const OFTEN = 3;
/** On the page before, a name of fewer letters may be a word like any other, unless it is quoted. */
const NAME_LEAST = 4;

export interface TitleBox {
  /** What is in the box, and in others above it, by place in the order. */
  from: number;
  /** The title, by its place there. */
  at: number;
}

/**
 * The boxes that print has over the title of the piece they are of, as one on the film it is about, on its page or alone on the page before.
 * What says so is that the box has words of the title, or that several titles have one so; `unsure` are those which nothing tells of.
 */
export function boxesOverTitles({ paragraphs }: Pick<IdmlBook, "paragraphs">, order: number[][], boxed: ReadonlyMap<BookPara, BookPara[]>, is: { title: (group: number[]) => boolean; piece: (group: number[]) => boolean; other: (index: number) => boolean }): { moved: TitleBox[]; unsure: TitleBox[] } {
  const paraAt = (at: number): BookPara => paragraphs[order[at]![0]!]!;
  const found = order.flatMap((group, at): (TitleBox & { isNamed: boolean; isOnPage: boolean; isShared: boolean })[] => {
    if (!at || !is.piece(group)) return [];
    const title = paraAt(at);
    let from = at;
    while (from > 0 && boxed.has(paraAt(from - 1)) && !is.title(order[from - 1]!) && paraAt(from - 1).page === paraAt(at - 1).page) from -= 1;
    const own = order.slice(from, at).map(([index]) => paragraphs[index!]!);
    const page = own[0]?.page;
    if (page === undefined || (page !== title.page && page !== title.page - 1)) return [];
    const boxes = new Set(own.map((para) => boxed.get(para)!));
    // One around the title too is no other's, and one that began earlier is of the piece before.
    const isWhole = [...boxes].every((box) => box.every((para) => own.includes(para))) && own.every((para) => para.table === null && !para.isByline);
    const letters = own.map((para) => lettersOf(textOf(para))).join("");
    if (!isWhole || letters.length < BOX_LEAST || order.slice(from, at).some(([index]) => is.other(index!))) return [];
    // Under another title of its page it is of that one.
    if (from > 0 && is.title(order[from - 1]!) && paraAt(from - 1).page === page) return [];
    const isOnPage = page === title.page;
    const above = from > 0 && paraAt(from - 1).page === page;
    // The story of the text before may go on in the box.
    const isGoingOn = from > 0 && paraAt(from - 1).story === own[0]!.story;
    const quoted = own.flatMap((para) => [...textOf(para).matchAll(/《([^》]+)》/g)].map(([, name]) => lettersOf(name!)));
    const names = group.map((index) => lettersOf(textOf(paragraphs[index]!))).filter((name) => name.length > 1);
    return [{ from, at, isNamed: names.some((name) => letters.includes(name) && (isOnPage || name.length >= NAME_LEAST || quoted.includes(name))), isOnPage, isShared: above || isGoingOn }];
  });
  // Alone on the page before, a box is as well the end of the piece before, unless its words tell.
  const isUsual = found.filter(({ isOnPage, isShared }) => isOnPage && !isShared).length >= OFTEN;
  const isSure = (one: (typeof found)[number]): boolean => !one.isShared && (one.isNamed || (one.isOnPage && isUsual));
  return { moved: found.filter(isSure), unsure: found.filter((one) => !isSure(one) && (one.isNamed || !one.isShared)) };
}

/** Tells of them by the page and the title of each. */
export function titleBoxItems(book: IdmlBook, order: number[][], { moved, unsure }: ReturnType<typeof boxesOverTitles>): ReportItem[] {
  const said = (all: TitleBox[]): { number: number | null; said: string }[] => all.map(({ from, at }) => ({
    number: pageIn(book, order[from]![0]!), said: `「${order[at]!.map((index) => textOf(book.paragraphs[index]!).trim()).join("　").replace(/\s*\n\s*/g, " ")}」`,
  }));
  return [
    ...told("box-moved", `有 ${moved.length} 處文字框印在章名之前，已移到所屬的章名之後，框內文字和次序不變`, said(moved)).map((one) => ({ ...one, level: "green" as const })),
    ...told("box-unsure", `有 ${unsure.length} 處文字框印在章名之前，未能確定屬於哪一章，沒有移動，請核對`, said(unsure)),
  ];
}
