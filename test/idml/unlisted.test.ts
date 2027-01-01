import { describe, expect, it } from "vitest";
import { LINES, chapter, make, plain } from "../helpers/make-book.js";
import { para } from "../helpers/make-idml.js";

const nav = (files: Map<string, string>): string => files.get("nav.xhtml")!;

describe("what the printed contents tells of the titles in the EPUB", () => {
  const names = ["導言", "起點", "路上", "終點", "甲部", "木橋", "漁網"];
  /** An introduction with sections, each on a page of its own if `isApart`, and a part with chapters, of which the list has these. */
  const made = async ({ isApart = false, ...options }: NonNullable<NonNullable<Parameters<typeof make>[1]>["options"]> & { isApart?: boolean }) => {
    const list = ["目錄", "導言 2", "甲部 3", "木橋 4", "漁網 5"];
    const sections = names.slice(1, 4).map((name, i) => ({ story: para(name, { size: 14 }) + para(LINES[i]!), print: [plain(name, i * 2), plain(LINES[i]!, i * 2 + 1)] }));
    const title = { story: para(names[0]!, { style: "title", size: 20 }), print: [[40, 80, names[0]!]] as [number, number, string][] };
    const pages = [
      { story: list.map((line) => para(line)).join(""), print: list.map(plain) },
      ...(isApart ? [{ story: title.story + sections[0]!.story, print: [...title.print, ...sections[0]!.print] }, ...sections.slice(1)] : [{ story: title.story + sections.map(({ story }) => story).join(""), print: [...title.print, ...sections.flatMap(({ print }) => print)] }]),
      ...names.slice(4).map((name) => chapter(name, LINES[3])),
    ];
    const { files } = await make(pages, { structure: [0, 1, 3, 5, 7, 9, 11].map((at, i) => ({ index: list.length + at, role: i === 0 || i === 4 ? ("h1" as const) : ("h2" as const) })), options });
    const titles = [...files].filter(([name]) => name.startsWith("chapter_")).sort(([a], [b]) => a.localeCompare(b)).map(([, page]) => [...page.matchAll(/<h[12][^>]*>([^<]*)</g)].map(([, name]) => name!));
    return { nav: names.filter((name) => nav(files).includes(name)), titles: titles.filter((own) => own.length) };
  };
  const LISTED = ["導言", "甲部", "木橋", "漁網"];

  it("leaves out the sections of an introduction that it has none of, where it has the chapters under a part", async () => {
    expect(await made({})).toEqual({ nav: LISTED, titles: [names.slice(0, 4), names.slice(4)] });
  });

  it("gives those no page where its chapters have one, unless print does or someone chose so", async () => {
    const chapters = [["甲部"], ["木橋"], ["漁網"]];
    const apart = [["導言", "起點"], ["路上"], ["終點"]];
    expect(await made({ splitLevels: [1, 2] })).toEqual({ nav: LISTED, titles: [names.slice(0, 4), ...chapters] });
    expect(await made({ splitLevels: [1, 2], isApart: true })).toEqual({ nav: LISTED, titles: [...apart, ...chapters] });
    expect(await made({ splitLevels: [1, 2], isSplitChosen: true })).toEqual({ nav: LISTED, titles: [...apart, ...chapters] });
  });

  it("gives none to one under the end of a paragraph from the page before, though something else stands between them", async () => {
    const list = ["目錄", "導言 2", "甲部 4", "木橋 5", "漁網 6"];
    const long = LINES.join("");
    const sections = [para(names[0]!, { style: "title", size: 20 }), para(names[1]!, { size: 14 }), para(long), para(names[2]!, { size: 14 }), para(LINES[0])];
    const lines = list.map((line) => para(line)).join("");
    const frames = [1, 2].map((page) => ({ page, story: "intro", id: `f${page}`, previous: page === 1 ? "n" : "f1", next: page === 1 ? "f2" : "n", box: [40, 60, 360, 400] as [number, number, number, number] }));
    const pages = [
      { story: lines, print: list.map(plain) },
      { story: "", print: [[40, 80, names[0]!], plain(names[1]!), plain(long.slice(0, 40), 1), [40, 500, "山谷地圖"]] as [number, number, string][] },
      { story: "", print: [plain(long.slice(40)), plain(names[2]!, 1), plain(LINES[0], 2)] },
      ...names.slice(4).map((name) => chapter(name, LINES[3])),
    ];
    const first = list.length;
    const { read, files } = await make(pages, {
      stories: { intro: sections.join(""), map: para("山谷地圖") }, items: [...frames, { page: 1, story: "map", box: [40, 480, 360, 520] }],
      structure: (book) => book.paragraphs.flatMap((one, index) => { const at = index < first ? -1 : names.indexOf(one.inlines.map((run) => (run.kind === "text" ? run.text : "")).join("")); return at < 0 ? [] : [{ index, role: at === 0 || at === 4 ? ("h1" as const) : ("h2" as const) }]; }),
      options: { splitLevels: [1, 2] },
    });
    expect(read.paragraphs.find((one) => one.inlines.some((run) => run.kind === "text" && run.text === names[2]))!.opensPage).toBe(true);
    expect([...files].some(([, page]) => page.includes(`>${names[1]}</h2>`) && page.includes(`>${names[2]}</h2>`))).toBe(true);
  });
});
