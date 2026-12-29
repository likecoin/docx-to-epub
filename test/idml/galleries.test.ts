import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { buildIdmlWith } from "../../src/idml/build.js";
import { readIdml } from "../../src/idml/read.js";
import { nodeImageProcessor } from "../../src/image/node.js";
import { FRAME, LINES, TITLE } from "../helpers/make-book.js";
import { fakePdf, makeIdml, para, type ItemSpec } from "../helpers/make-idml.js";

const PHOTO: ItemSpec["box"] = [60, 80, 340, 280];
const UNDER: ItemSpec["box"] = [60, 320, 340, 520];

interface PageOf {
  /** A title in larger type, 1 for that of a part. */
  title?: [text: string, level: 1 | 2];
  text?: string;
  pictures?: ItemSpec["box"][];
  caption?: string;
  /** At the foot of the page. */
  note?: string;
}

/** The files of a book with these pages, as the marks of its pictures and its words, and the titles in its contents. */
async function make(pages: PageOf[]): Promise<{ files: string[]; nav: string }> {
  const linesOf = ({ title, text }: PageOf): string[] => [...(title ? [title[0]] : []), ...(text ? [text] : [])];
  const pdf = fakePdf(
    pages.map((page) => [...linesOf(page).map((line, i): [number, number, string] => [40, 80 + 40 * i, line]), ...(page.caption ? [[60, 300, page.caption] as [number, number, string]] : []), ...(page.note ? [[40, 500, page.note] as [number, number, string]] : [])]),
    { images: Object.fromEntries(pages.flatMap(({ pictures }, i) => (pictures ? [[i + 1, pictures.map((box) => ({ box: box as number[], size: [900, 700] as [number, number] }))]] : []))) },
  );
  const idml = await makeIdml({
    pages: pages.length, styles: TITLE,
    stories: {
      ...Object.fromEntries(pages.map((page, i) => [`s${i}`, linesOf(page).map((line) => para(line, line === page.title?.[0] ? { style: "title", size: 20 } : {})).join("")])),
      ...Object.fromEntries(pages.flatMap(({ note }, i) => (note ? [[`n${i}`, para(note, { size: 7 })]] : []))),
      ...Object.fromEntries(pages.flatMap(({ caption }, i) => (caption ? [[`c${i}`, para(caption, { size: 7 })]] : []))),
    },
    items: pages.flatMap((page, i): ItemSpec[] => [
      ...(linesOf(page).length ? [{ page: i, box: FRAME, story: `s${i}` }] : []),
      ...(page.pictures ?? []).map((box, n): ItemSpec => ({ page: i, box, file: `p${i}-${n}.jpg` })),
      ...(page.caption ? [{ page: i, box: [60, 285, 340, 310] as ItemSpec["box"], story: `c${i}` }] : []),
      ...(page.note ? [{ page: i, box: [40, 480, 360, 520] as ItemSpec["box"], story: `n${i}` }] : []),
    ]),
  });
  const book = await readIdml({ idml, pdf });
  const levels = new Map(pages.flatMap(({ title }) => (title ? [title] : [])));
  const structure = book.infos.flatMap(({ index, text }) => (levels.has(text) ? [{ index, role: `h${levels.get(text)!}` as "h1" | "h2" }] : []));
  const { epub } = await buildIdmlWith({ book, pdf, meta: { title: "測試書", author: "作者" } as Parameters<typeof buildIdmlWith>[0]["meta"], structure }, await nodeImageProcessor());
  const zip = await JSZip.loadAsync(epub);
  const paths = Object.keys(zip.files);
  const names = paths.filter((name) => /chapter_\d+\.xhtml$/.test(name)).sort();
  const files = await Promise.all(names.map(async (name) => (await zip.file(name)!.async("string")).replace(/^[^]*<body[^>]*>/, "").replace(/<img[^>]*alt="([^"]*)"[^>]*>/g, "［$1］").replace(/<[^>]+>/g, "").trim()));
  return { files, nav: (await zip.file(paths.find((name) => /nav\.xhtml$/.test(name))!)!.async("string")).replace(/<[^>]+>/g, " ") };
}
const picturesIn = (file: string): string[] => [...file.matchAll(/［([^］]*)］/g)].map(([, alt]) => alt!);

const PART: PageOf = { title: ["甲部", 1] };
const FIRST: PageOf = { title: ["山谷", 2], text: LINES[0] };
const PHOTOS: PageOf[] = [{ pictures: [PHOTO, UNDER] }, { pictures: [PHOTO] }];
const NEXT: PageOf[] = [{ title: ["乙部", 1] }, { title: ["鐘聲", 2], text: LINES[1] }];

describe("pages of pictures alone between two pieces", () => {
  it("are a file of their own, called by the part they are in, and not in the contents", async () => {
    const { files, nav } = await make([PART, FIRST, ...PHOTOS, ...NEXT]);
    const at = files.findIndex((file) => picturesIn(file).length);
    expect(picturesIn(files[at]!)).toEqual(["甲部　圖 1", "甲部　圖 2", "甲部　圖 3"]);
    expect(files[at]!.replace(/［[^］]*］|\s/g, "")).toBe("");
    expect(files[at - 1]).toContain(LINES[0]);
    expect(files[at + 1]).toContain("乙部");
    expect(nav).not.toContain("圖 1");
  });

  it("are called by the book where it has no parts", async () => {
    const { files } = await make([{ title: ["山谷", 1], text: LINES[0] }, ...PHOTOS, { title: ["鐘聲", 1], text: LINES[1] }]);
    expect(files.flatMap(picturesIn)).toEqual(["測試書　圖 1", "測試書　圖 2", "測試書　圖 3"]);
  });

  it("have no note of the piece before them that has lost its mark", async () => {
    const { files } = await make([PART, { ...FIRST, note: "註3　橋在村口。" }, ...PHOTOS, ...NEXT]);
    expect(files.find((file) => file.includes("橋在村口"))).toContain(LINES[0]);
    expect(files.find((file) => file.includes("橋在村口"))).not.toContain("［");
  });

  it("stay with the piece where one has a caption, the text speaks of them, it goes on after them, it has others like them, or there is but one", async () => {
    const alike = async (pages: PageOf[]): Promise<void> => {
      const { files } = await make(pages);
      expect(files.find((file) => file.includes(LINES[0]!))).toContain("［");
    };
    await alike([PART, FIRST, { pictures: [PHOTO], caption: "圖一　山谷的木橋" }, PHOTOS[1]!, ...NEXT]);
    await alike([PART, { title: ["山谷", 2], text: `${LINES[0]}見下圖。` }, ...PHOTOS, ...NEXT]);
    await alike([PART, FIRST, ...PHOTOS, { text: LINES[2] }, ...NEXT]);
    await alike([PART, FIRST, PHOTOS[1]!, ...NEXT]);
    await alike([PART, FIRST, { text: LINES[2], pictures: [UNDER] }, ...PHOTOS, ...NEXT]);
  });
});
