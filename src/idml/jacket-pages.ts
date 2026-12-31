import { lettersOf } from "./print.js";
import { PROSE, TITLE_CHARS, hasFolio, isMatter, withoutFolio } from "./headings.js";
import { findImprint, namedIn, type ImprintPara } from "./imprint.js";
import { mainOf } from "./lists.js";
import { textOf } from "./stories.js";
import { TITLE_PAGE_LETTERS, mainTitle } from "./title-page.js";
import type { StoryPara } from "./types.js";

/** A story with the pages its frames are on. */
interface Told {
  paragraphs: StoryPara[];
  pages: number[];
}

/** Of a name shorter than this, there is no telling where it ends an entry of the contents. */
const ENDING = 5;
/** What ends a book under a name that is no afterword, with a word or two before it or more after. */
const BACK_MATTER = /^(?:.{0,4}(?:書目|书目|文獻|文献|參考資料|参考资料|索引|年表|大事記|大事记|[註注]釋|注释|後話|后话|附[錄录])|bibliography|references|index|notes|appendix|glossary|chronology)(?:$|[\s：:（(〔［[及與与和、／/一二三四五六七八九十\d])/iu;

/**
 * The pages before the first and after the last of print that are the jacket of the book, though no page there is of another size.
 * Print has to have its title page and its imprint. Those after the last count only where the imprint ends the book, as an afterword may else be among them.
 * All of a side are kept where one of them may be of the text: it has a title, or goes on from the text or is set as that is. `isFlow` tells of the stories that carry the text.
 */
export function jacketPages(stories: Told[], count: number, isPrinted: (page: number) => boolean, isFlow: (story: Told) => boolean): Set<number> {
  const all = Array.from({ length: count }, (_, page) => page);
  const printed = all.filter(isPrinted);
  const [first, last] = [printed[0], printed.at(-1)];
  if (first === undefined || last === undefined || (first === 0 && last === count - 1)) return new Set();
  const inBook = stories.filter(({ pages }) => pages.some(isPrinted));
  const onPage = new Map<number, ImprintPara[]>();
  for (const { paragraphs, pages } of inBook) {
    const page = pages[0]!;
    if (pages.some((one) => one !== page)) continue;
    const own = onPage.get(page) ?? [];
    own.push(...paragraphs.map((para, i) => ({ ...para, page, opensPage: !own.length && !i })));
    onPage.set(page, own);
  }
  const paragraphs = [...onPage].sort(([a], [b]) => a - b).flatMap(([, own]) => own);
  const imprint = findImprint(paragraphs).own;
  if (!imprint) return new Set();
  const imprintPages = [...imprint].map((index) => paragraphs[index]!.page);
  const { title = "", author = "" } = namedIn({ paragraphs });
  const names = [mainTitle(title), author].map(lettersOf).filter((name) => name.length > 1);
  const flow = inBook.filter(isFlow).flatMap(({ pages }) => pages);
  const isTitlePage = ([page, own]: [number, ImprintPara[]]): boolean => {
    const letters = own.map((para) => lettersOf(textOf(para))).join("");
    return page < Math.min(...flow) && !imprintPages.includes(page) && letters.length <= TITLE_PAGE_LETTERS && names.some((name) => letters.includes(name));
  };
  if (!flow.length || ![...onPage].some(isTitlePage)) return new Set();

  const lines = inBook.flatMap((one) => one.paragraphs).flatMap((para) => textOf(para).split("\n"));
  const entries = lines.filter(hasFolio).map((line) => lettersOf(withoutFolio(line)));
  const titles = lines.filter((line) => !hasFolio(line) && line.trim().length <= TITLE_CHARS).map(lettersOf);
  // One that print has too is of a chapter that is there, as a jacket names some.
  const isListed = (letters: string): boolean => {
    const isIn = (title: string): boolean => title.startsWith(letters) || (letters.length >= ENDING && title.endsWith(letters));
    return letters.length > 1 && entries.some(isIn) && !titles.some(isIn);
  };
  const lookOf = ({ styleName, size }: StoryPara): string => `${styleName}|${size}`;
  const looks = new Map<string, number>();
  for (const para of inBook.filter(isFlow).flatMap((one) => one.paragraphs)) looks.set(lookOf(para), (looks.get(lookOf(para)) ?? 0) + textOf(para).length);
  const usual = mainOf(looks);
  // Without a name, a style of that size may be the same, but for a line of a few words.
  const isAsText = (para: StoryPara): boolean => lookOf(para) === usual || (!para.styleName && textOf(para).length > TITLE_CHARS && !!usual?.endsWith(`|${para.size}`));
  const isOfText = (para: StoryPara): boolean => {
    const text = textOf(para).trim();
    return text.length <= TITLE_CHARS && !PROSE.test(text) ? isMatter({ text }) || BACK_MATTER.test(text) || isListed(lettersOf(text)) : isAsText(para);
  };
  const isJacket = (side: number[]): boolean =>
    stories.every(({ paragraphs: own, pages }) => !pages.some((page) => side.includes(page)) || (pages.every((page) => side.includes(page)) && !own.some(isOfText)));
  const [before, after] = [all.filter((page) => page < first), all.filter((page) => page > last)];
  return new Set([...(isJacket(before) ? before : []), ...(Math.min(...imprintPages) > Math.max(...flow) && isJacket(after) ? after : [])]);
}
