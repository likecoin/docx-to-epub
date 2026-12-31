import type { PdfSource } from "../tables/pdf.js";

/** What reading a book, or making its EPUB, is at, in this order; `prepareIdml` does the first two of those that cut. */
export type IdmlStage =
  | "read-file" | "read-texts" | "read-signs" | "read-pictures" | "read-pages" | "read-titles"
  | "cut-pictures" | "cut-diagrams" | "cut-tables" | "cut-openers" | "cut-plates" | "write" | "check";

export interface IdmlProgress {
  stage: IdmlStage;
  /** How many are done, with `total`; neither is there where they cannot be counted. */
  done?: number;
  /** The same through a stage. Not all may need doing, so `done` may go up to it at once at the end. */
  total?: number;
}

export interface Watched {
  /** Ends the work before the next page or picture, with its `reason`. What is cut out by then is kept for the next time. */
  signal?: AbortSignal;
  onProgress?: (progress: IdmlProgress) => void;
}

/** Lets the page draw and answer. A timer would do so too, but browsers slow those down in a tab that is not on show. */
async function rest(): Promise<void> {
  const { scheduler } = globalThis as { scheduler?: { yield?: () => Promise<void> } };
  if (scheduler?.yield) return scheduler.yield();
  const { port1, port2 } = new MessageChannel();
  await new Promise<void>((resolve) => {
    port1.onmessage = (): void => resolve();
    port2.postMessage(null);
  });
  port1.close();
}

/**
 * Tells of each stage as it begins, and gives what tells how many of its `total` are done.
 * Both end the work once `signal` says so, as what is told may have been waited for from someone else, or known before, without the PDF.
 */
export function stagesOf({ signal, onProgress }: Watched): (stage: IdmlStage, total?: number) => Promise<(done: number, total?: number) => void> {
  return async (stage, total): Promise<(done: number, total?: number) => void> => {
    const tell = (done: number, of = total): void => {
      signal?.throwIfAborted();
      onProgress?.({ stage, ...(of && { done, total: of }) });
    };
    tell(0);
    await rest();
    signal?.throwIfAborted();
    return tell;
  };
}

/** The same PDF, with `look` called ahead of whatever is read or drawn of a page. */
function lookedAt(pdf: PdfSource, look: (number: number, isDrawn: boolean) => void): PdfSource {
  const { pictures, renderWithout } = pdf;
  const after = async <T>(number: number, isDrawn: boolean, task: () => Promise<T>): Promise<T> => {
    look(number, isDrawn);
    return task();
  };
  return {
    numPages: pdf.numPages,
    page: (number) => after(number, false, () => pdf.page(number)),
    render: (number, scale) => after(number, true, () => pdf.render(number, scale)),
    ...(pictures && { pictures: (number) => after(number, false, () => pictures.call(pdf, number)) }),
    ...(renderWithout && { renderWithout: (number, scale, what) => after(number, true, () => renderWithout.call(pdf, number, scale, what)) }),
  };
}

/** The same PDF, of which nothing more is read or drawn once `signal` says so. */
export const untilAborted = (pdf: PdfSource, signal?: AbortSignal): PdfSource => (signal ? lookedAt(pdf, () => signal.throwIfAborted()) : pdf);

/** No more often than this many milliseconds is it told how far looking over the pages is. */
const OFTEN = 200;

/**
 * The same PDF, whose pages are looked over from first to last `rounds` times, each round for something else and mostly past pages with nothing of it.
 * `tell` gets how far all of that is, as so many of the pages; `next` is called after each round.
 */
export function toldByRounds(pdf: PdfSource, rounds: number, tell: (done: number) => void): { pdf: PdfSource; next: () => void } {
  let round = 0;
  let last = 0;
  let at = performance.now();
  /** So many pages of this round are done. */
  const reach = (pages: number): void => {
    const done = Math.floor((round * pdf.numPages + pages) / rounds);
    // Within a round a page may be looked at again.
    if (done <= last || (done < pdf.numPages && performance.now() - at < OFTEN)) return;
    [last, at] = [done, performance.now()];
    tell(done);
  };
  return {
    // To read the text of a page takes no time, and may be done for all of them before the first is drawn.
    pdf: lookedAt(pdf, (number, isDrawn) => { if (isDrawn) reach(number - 1); }),
    next: (): void => {
      reach(pdf.numPages);
      round += 1;
    },
  };
}
