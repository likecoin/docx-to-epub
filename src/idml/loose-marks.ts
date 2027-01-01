import { lettersOf, type PrintedPage } from "./print.js";
import type { BookPara } from "./read.js";
import { textOf } from "./stories.js";
import type { Layout } from "./layout.js";

/** A number beside the last letter of a paragraph begins within so many of its letters, and stands so far over their line. */
const BESIDE = 2;
const OVER = [0.4, 1.3] as const;
/** The first line of a frame is this far under its top, to the size of its letters. */
const RISE = 0.88;

/** The paragraph that a number in a frame of its own stands right after, over its line, as the mark of a note beside a title does. */
export function markedBy(paragraphs: BookPara[], { layout, print, offset }: { layout: Layout; print: PrintedPage[]; offset: number }): (number: BookPara) => BookPara | null {
  return (number) => {
    const box = layout.frames.find(({ story, page }) => story === number.story && page === number.page)?.box;
    const page = print[number.page + offset];
    if (!box || !page) return null;
    const found = paragraphs.filter((para) => {
      if (para === number || !para.size || para.table !== null || para.isPicture || para.place?.page !== number.page + offset) return false;
      const { length } = lettersOf(textOf(para));
      if (!length) return false;
      const last = para.place.at + length - 1;
      const [across, up] = [box.x0 - page.x[last]!, page.y[last]! - box.y0 - RISE * (number.size ?? 0)];
      return across > 0 && across <= BESIDE * para.size && up >= OVER[0] * para.size && up <= OVER[1] * para.size;
    });
    return found.length === 1 ? found[0]! : null;
  };
}
