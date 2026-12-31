import { describe, expect, it } from "vitest";
import { PARTED, pairCaptions } from "../../src/idml/figures.js";
import { captionOf, isNumberedCaption, namesTwo, saysSeveral } from "../../src/idml/pictures.js";
import { flowCaptions, labelsOver } from "../../src/idml/flow-captions.js";
import { bookTitlesIn } from "../../src/idml/title-page.js";
import type { BookPara, IdmlBook } from "../../src/idml/read.js";
import type { Plate } from "../../src/idml/plates.js";
import type { Box, Graphic, Inline } from "../../src/idml/types.js";

type Spec = { text?: string; style?: string; size?: number; at?: [x: number, y: number]; page?: number; picture?: Box; isCaption?: boolean; isPlaced?: boolean };
const box = (x0: number, y0: number, x1: number, y1: number): Box => ({ x0, y0, x1, y1 });

/** Pages whose letters stand 9 points apart from where each paragraph is. */
function bookOf(specs: Spec[]) {
  const pages = [0, 1].map((number) => ({ number: number + 1, letters: "", x: [] as number[], y: [] as number[] }));
  const pictures = new Map<string, Graphic>();
  const paragraphs = [...specs, { text: "村口的老榕樹下，孩子圍坐聽故事。", page: 1 }].map(({ text = "", style = "body", size = 9, at, page = 0, picture, isCaption, isPlaced = false }, i) => {
    const own = pages[page]!;
    const place = at ? { page, at: own.letters.length } : null;
    if (at) [...text].forEach((letter, n) => { own.letters += letter; own.x.push(at[0] + n * size); own.y.push(at[1]); });
    if (picture) pictures.set(`g${i}`, { id: `g${i}`, page, pages: [page], box: picture, file: "x.jpg" } as Graphic);
    const inlines: Inline[] = picture ? [{ kind: "graphic", id: `g${i}`, ornament: null } as Inline] : [{ kind: "text", text, marks: {} } as Inline];
    return { inlines, story: picture ? "p" : "s", page, place, size, styleName: style, isPicture: !!picture, isCaption: !!isCaption, isPlaced, table: null } as unknown as BookPara;
  });
  const book = { paragraphs, print: pages, match: { offset: 0 }, layout: { frames: [], pages: [] } } as unknown as IdmlBook;
  const bound = (plates: Plate[] = []) => {
    const { of, report } = flowCaptions(book, pictures, plates, () => false);
    return { of: [...of].map(([one, own]) => [paragraphs.includes(one as BookPara) ? paragraphs.indexOf(one as BookPara) : one, own]), codes: report.map(({ code }) => code) };
  };
  return { book, bound };
}
const KNOWN: Spec = { text: "清晨的木橋", style: "caption", page: 1, isCaption: true, isPlaced: true };

describe("a caption that may be of two pictures", () => {
  const [UPPER, LOWER] = [box(28, 28, 428, 331), box(28, 350, 428, 652)];
  const NAMES = "山谷的木橋及渡口的燈塔。";
  const codes = (text: string, other: Box = UPPER, more: Spec[] = []): string[] => bookOf([{ picture: other }, ...more, { picture: LOWER }, { text, isCaption: true, isPlaced: true }]).bound().codes;
  it("is told of where it is a short phrase of two things and another picture as large has none", () => {
    for (const and of "及與和与") expect(codes(NAMES.replace("及", and))).toEqual(["captions-of-two"]);
  });
  // How the captions of pictures one above the other speak of only one of them.
  it.each([
    ["a name alone", "渡口的燈塔。"],
    ["a year and a place", "一九二〇年代的渡口"],
    ["a sentence with a comma", "牧人趕着羊群走過木橋，遠處是村口和榕樹。"],
    ["a sentence with a colon", "山谷：木橋及渡口的燈塔"],
    ["a long phrase", "多年以後仍然站在山谷裏的木橋旁邊等候渡船歸來的牧人及村口老榕樹下的孩子。"],
    ["one that says which is meant", "上圖：山谷的木橋及渡口的燈塔"],
    ["a word with 和 in it", "和平碼頭的早晨"],
  ])("is not told of where it is %s", (_, text) => {
    expect(codes(text)).toEqual([]);
  });
  it("is not told of where the other is of another size, or has a caption of its own", () => {
    expect(codes(NAMES, box(28, 28, 228, 180))).toEqual([]);
    expect(codes(NAMES, UPPER, [{ text: "黃昏的榕樹", isCaption: true, isPlaced: true }])).toEqual([]);
  });
  it("is none for a word that has one of the letters for and in it", () => {
    expect(["渡口的和平碼頭", "古代埃及石塔", "山谷共和國的早晨", "牧人參與的節慶", "渡口的和平碼頭及燈塔"].map(namesTwo)).toEqual([false, false, false, false, true]);
  });
  it("tells which it means by where they stand or their numbers, and not by a word or a chapter", () => {
    for (const text of ["上｜木橋", "木橋，下為燈塔", "由左起：木橋", "左邊是木橋", "見下圖", "兩張木橋的照片", "圖3及4", "圖一、圖二：木橋", "圖 3-1 至圖 3-4", "圖一至三"]) expect([text, saysSeveral(text)]).toEqual([text, true]);
    for (const text of ["牆上是木橋的照片", "江面上方的燈塔", "收穫之後：木橋", "天上起霧的早晨", "圖 3-1 木橋", "圖3、木橋", "圖3 和平碼頭", "圖三、一座木橋", "圖3、1920年的木橋"]) expect([text, saysSeveral(text)]).toEqual([text, false]);
  });
  it("has no more than its number before the two", () => {
    expect(["圖 3 木橋及燈塔", "圖三"].map(namesTwo)).toEqual([true, false]);
  });
});

describe("a caption that begins with the number of its picture", () => {
  const PICTURE = box(60, 60, 360, 300);
  const frame = (text: string, y: number) => ({ box: box(60, y, 360, y + 40), paragraphs: [{ inlines: [{ kind: "text", text, marks: {} }] }] as unknown as BookPara[] });
  it("is told from a text that speaks of the picture", () => {
    for (const text of ["圖九、木橋", "圖3-1　木橋", "圖 12 木橋", "（圖三）木橋", "Fig. 2 A bridge", "圖3：木橋"]) expect([text, isNumberedCaption(text)]).toEqual([text, true]);
    for (const text of ["圖九顯示山谷的木橋", "圖3和圖4", "山谷的木橋", "圖書館、木橋"]) expect([text, isNumberedCaption(text)]).toEqual([text, false]);
  });
  it("may stand further from it and be longer than others, but not on another part of the page", () => {
    const [far, plain, off] = [frame("圖九、木橋", 335), frame("山谷的木橋", 335), frame("圖九、木橋", 360)];
    expect(captionOf(PICTURE, [far])).toBeNull();
    expect(captionOf(PICTURE, [far], true)).toBe(far);
    expect(captionOf(PICTURE, [plain], true)).toBeNull();
    expect(captionOf(PICTURE, [off], true)).toBeNull();
    const [long, longer] = [250, 450].map((length) => frame(`圖九、${"木橋".repeat(length / 2)}`, 310)) as [ReturnType<typeof frame>, ReturnType<typeof frame>];
    expect([captionOf(PICTURE, [long], true), captionOf(PICTURE, [longer], true)]).toEqual([long, null]);
  });
  const told = (specs: Spec[]): string[] => bookOf([{ text: "晨霧籠罩山谷，牧人趕着羊群走過木橋，遠處傳來鐘聲。" }, ...specs]).bound().codes;
  it("is told of once where no picture is found for it", () => {
    expect(told([{ text: "圖九、木橋", style: "small", size: 8, isPlaced: true }])).toEqual(["caption-unbound"]);
    // In the look of other captions it is told of as those are.
    expect(told([KNOWN, { text: "圖九、木橋", style: "caption", at: [40, 600] }, { picture: box(40, 40, 200, 200) }])).toEqual(["captions-unsure"]);
  });
  it("is not told of in the text, in a list of the pictures or where it is bound", () => {
    expect(told([{ text: "圖九、木橋" }])).toEqual([]);
    expect(told(["一", "二", "三"].map((n) => ({ text: `圖${n}、木橋`, style: "small", size: 8, isPlaced: true })))).toEqual([]);
    expect(told([{ picture: box(40, 40, 200, 200) }, { text: "圖九、木橋", isCaption: true, isPlaced: true }])).toEqual([]);
  });
});

describe("captions in the running text", () => {
  it("are those in the style of one in a frame, of the picture they are beside or under", () => {
    const picture = { picture: box(40, 100, 240, 300) };
    expect(bookOf([KNOWN, picture, { text: "黃昏的榕樹", style: "caption", at: [60, 315] }]).bound()).toEqual({ of: [[1, [2]]], codes: ["captions-in-text"] });
    expect(bookOf([KNOWN, { text: "黃昏的榕樹", style: "caption", at: [250, 290] }, picture]).bound().of).toEqual([[2, [1]]]);
    // The next page has another.
    expect(bookOf([KNOWN, { text: "黃昏的榕樹", style: "caption", at: [60, 315] }, { ...picture, page: 1 }]).bound()).toEqual({ of: [], codes: [] });
  });

  it("are none in the style of the text, or where no caption has a style with a name", () => {
    const picture = { picture: box(40, 100, 240, 300) };
    expect(bookOf([KNOWN, picture, { text: "黃昏的榕樹", at: [60, 315] }]).bound().codes).toEqual([]);
    expect(bookOf([{ ...KNOWN, style: "" }, picture, { text: "黃昏的榕樹", style: "", at: [60, 315] }]).bound().codes).toEqual([]);
    // Nor where a caption is set as the text is.
    expect(bookOf([KNOWN, picture, { text: "黃昏的榕樹", style: "caption", at: [60, 315] }, { text: "晨霧籠罩山谷，牧人趕着羊群走過木橋。", style: "caption", page: 1 }]).bound().codes).toEqual([]);
  });

  it("stay in the text and are told of where they are as near to two pictures, or to none on their page", () => {
    const said = { text: "黃昏的榕樹", style: "caption", at: [150, 200] as [number, number] };
    expect(bookOf([KNOWN, { picture: box(40, 100, 145, 300) }, said, { picture: box(200, 100, 360, 300) }]).bound()).toEqual({ of: [], codes: ["captions-unsure"] });
    expect(bookOf([KNOWN, { picture: box(40, 100, 140, 130) }, { ...said, at: [40, 500] }]).bound()).toEqual({ of: [], codes: ["captions-unsure"] });
  });

  it("may be of a picture cut out of print that has none", () => {
    const plate = { page: 0, box: box(40, 100, 240, 300), caption: [], words: [], isFull: false } as unknown as Plate;
    const { bound } = bookOf([KNOWN, { text: "黃昏的榕樹", style: "caption", at: [60, 315] }]);
    expect(bound([plate]).of).toEqual([[plate, [1]]]);
    expect(bound([{ ...plate, isFull: true }]).codes).toEqual([]);
  });
});

describe("captions in frames of their own that nothing bound", () => {
  const plate = (over: Box): Plate => ({ page: 0, box: over, caption: [], words: [], isFull: false }) as unknown as Plate;
  const bound = (frame: Box, plates: Plate[], text = "黃昏的榕樹") => {
    const { book } = bookOf([KNOWN, { text, style: "caption", isPlaced: true, at: [60, 315] }]);
    book.layout.frames = [{ story: "s", page: 0, box: frame }] as IdmlBook["layout"]["frames"];
    const { of, report } = flowCaptions(book, new Map(), plates, () => false);
    return { of: [...of], codes: report.map(({ code }) => code) };
  };
  const own = plate(box(40, 100, 240, 300));
  it("are of the picture cut out of print that they are under or beside", () => {
    expect(bound(box(40, 305, 240, 320), [own, plate(box(40, 400, 240, 500))]).of).toEqual([[own, [1]]]);
    // On a page that is read on its side, the frame is what tells.
    expect(bound(box(15, 100, 30, 300), [own]).of).toEqual([[own, [1]]]);
  });
  it("may stand anywhere in the margin where they are the only one of the page", () => {
    const margin = box(300, 420, 315, 560);
    expect(bound(margin, [own]).of).toEqual([[own, [1]]]);
    expect(bound(margin, [own, plate(box(40, 20, 120, 60))]).of).toEqual([[own, [1]]]);
    // Not where another picture is nearly as near, nor where another caption is there.
    expect(bound(margin, [own, plate(box(40, 60, 140, 260))])).toEqual({ of: [], codes: ["captions-unsure"] });
    const { book } = bookOf([KNOWN, ...["s", "t"].map((): Spec => ({ text: "黃昏的榕樹", style: "caption", isPlaced: true, at: [60, 315] }))]);
    book.paragraphs[2]!.story = "t";
    book.layout.frames = ["s", "t"].map((story) => ({ story, page: 0, box: margin })) as IdmlBook["layout"]["frames"];
    expect([...flowCaptions(book, new Map(), [own], () => false).of]).toEqual([]);
  });
  it("may be of a picture over the binding, on either of its pages", () => {
    const { book } = bookOf([KNOWN, { text: "黃昏的榕樹", style: "caption", isPlaced: true, at: [60, 315] }, { picture: box(-400, 100, 300, 300), page: 1 }]);
    book.layout.frames = [{ story: "s", page: 0, box: box(380, 320, 395, 460) }] as IdmlBook["layout"]["frames"];
    book.layout.pages = [0, 400].map((left) => ({ left, top: 0, width: 400, height: 600 })) as IdmlBook["layout"]["pages"];
    const graphic = { id: "g2", page: 1, pages: [0, 1], box: box(-400, 100, 300, 300) } as Graphic;
    expect([...flowCaptions(book, new Map([["g2", graphic]]), [], () => false).of]).toEqual([[book.paragraphs[2], [1]]]);
  });
  describe("of a page with two pictures", () => {
    const LEFT = box(125, 67, 250, 280);
    const captioned = (right: Box, isCut = false) => {
      const { book } = bookOf([KNOWN, { picture: LEFT }, { text: "晨霧籠罩山谷。" }, { picture: right }, { text: "村民的簽名", style: "caption", isPlaced: true, at: [30, 400] }]);
      book.layout.frames = [{ story: "s", page: 0, box: box(28, 350, 46, 629) }] as IdmlBook["layout"]["frames"];
      const pictures = new Map([[1, LEFT], ...(isCut ? [] : [[3, right] as const])].map(([i, own]) => [`g${i as number}`, { id: `g${i as number}`, page: 0, pages: [0], box: own } as Graphic]));
      const { of, grouped, report } = flowCaptions(book, pictures, isCut ? [plate(right)] : [], () => false);
      const at = (one: unknown): number => book.paragraphs.indexOf(one as BookPara);
      return { of: [...of].map(([one, own]) => [at(one), own]), grouped: [...grouped].map(([, own]) => own.map(at)), codes: report.map(({ code }) => code) };
    };
    it("are of both where they are a pair, side by side or one above the other", () => {
      const both = { of: [[3, [4]]], grouped: [[1, 3]], codes: ["captions-in-text"] };
      expect(captioned(box(258, 67, 384, 280))).toEqual(both);
      expect(captioned(box(125, 288, 250, 500))).toEqual(both);
    });
    it("are of the nearer where the other is far off, and else are told of", () => {
      expect(captioned(box(400, 67, 470, 120))).toEqual({ of: [[1, [4]]], grouped: [], codes: ["captions-in-text"] });
      const none = { of: [], grouped: [], codes: ["captions-unsure"] };
      expect(captioned(box(60, 20, 110, 200))).toEqual(none);
      // One cut out of print goes where print has it, and cannot be put with the other.
      expect(captioned(box(258, 67, 384, 280), true)).toEqual(none);
    });
  });
  it("are each of the picture over their own frame, though the two frames are of one story", () => {
    const [LEFT, RIGHT] = [box(40, 100, 180, 200), box(220, 300, 360, 400)];
    const { book, bound } = bookOf([KNOWN, { picture: LEFT }, { picture: RIGHT }, { text: "清晨的木橋", style: "caption", isPlaced: true, at: [45, 215] }, { text: "渡口的燈塔", style: "caption", isPlaced: true, at: [225, 415] }]);
    book.layout.frames = [box(40, 205, 180, 225), box(220, 405, 360, 425)].map((one) => ({ story: "s", page: 0, box: one })) as IdmlBook["layout"]["frames"];
    expect(bound().of).toEqual([[1, [3]], [2, [4]]]);
  });
  describe("where another picture is near", () => {
    const [LEFT, FAR] = [box(28, 67, 200, 280), box(280, 420, 400, 560)];
    const said = (specs: Spec[], frame: Box): unknown => {
      const { book, bound } = bookOf([KNOWN, ...specs]);
      book.layout.frames = [{ story: "s", page: 0, box: frame }] as IdmlBook["layout"]["frames"];
      return bound();
    };
    const note: Spec = { text: "村民的簽名", style: "caption", isPlaced: true };
    it("are not of it where they are a label within one", () => {
      expect(said([{ picture: LEFT }, note, { picture: FAR }], box(60, 100, 120, 120))).toEqual({ of: [], codes: ["captions-unsure"] });
    });
    it("are not of it where they stand by one that has its caption", () => {
      expect(said([{ picture: LEFT }, { text: "清晨的木橋", style: "caption", isCaption: true, isPlaced: true }, note, { picture: FAR }], box(205, 300, 260, 320))).toEqual({ of: [], codes: ["captions-unsure"] });
    });
    it("are none where their frame has more than captions", () => {
      expect(said([{ picture: LEFT }, { text: "鐘樓", style: "head", isPlaced: true }, note], box(28, 285, 200, 310))).toEqual({ of: [], codes: ["captions-unsure"] });
    });
  });
  it("are not those within a picture, nor long ones", () => {
    expect(bound(box(60, 250, 120, 265), [own])).toEqual({ of: [], codes: ["captions-unsure"] });
    expect(bound(box(40, 305, 240, 320), [own], "村口的老榕樹".repeat(40)).of).toEqual([]);
  });
});

describe("names over pictures side by side", () => {
  const text = (said: string): Inline => ({ kind: "text", text: said, marks: {} }) as Inline;
  const graphic = (id: string): Inline => ({ kind: "graphic", id, ornament: null }) as Inline;
  const gap = { kind: "gap" } as Inline;
  const rows = (first: Inline[], second: Inline[]): Pick<IdmlBook, "paragraphs"> => ({ paragraphs: [first, second].map((inlines) => ({ inlines, story: "s", table: 1 })) as unknown as BookPara[] });

  it("are each of its own", () => {
    const { of, rows: own } = labelsOver(rows([text("木橋"), gap, text("榕樹")], [graphic("a"), gap, graphic("b")]), () => true);
    expect([...of]).toEqual([["a", [text("木橋")]], ["b", [text("榕樹")]]]);
    expect([...own]).toEqual([0]);
  });

  it("are left where a picture is not in the book, their numbers differ or they are sentences", () => {
    const pictures = [graphic("a"), gap, graphic("b")];
    expect(labelsOver(rows([text("木橋"), gap, text("榕樹")], pictures), (id) => id === "a").of.size).toBe(0);
    expect(labelsOver(rows([text("木橋"), { kind: "gap", isWithin: true }, text("Bridge")], pictures), () => true).of.size).toBe(0);
    expect(labelsOver(rows([text("木橋")], pictures), () => true).of.size).toBe(0);
    expect(labelsOver(rows([text("木橋"), gap, text("晨霧籠罩山谷，牧人趕着羊群走過木橋。")], pictures), () => true).of.size).toBe(0);
  });
});

describe("a caption for each of several pictures", () => {
  const [one, two] = [1, 2].map((n) => `<p class="align-center"><img class="fit" src="../Images/image_00${n}.jpg" alt=""/></p>`) as [string, string];
  const caption = (text: string): string => `<p class="caption">${text}</p>`;
  const paired = (...parts: string[]): string[] => { pairCaptions([{ parts }]); return parts; };

  it("goes under its own where each names a place, with the credit after it", () => {
    expect(paired(one, two, caption("上｜木橋"), caption("下｜榕樹"), caption("林溪攝"), "<p>正文</p>")).toEqual([one, caption("上｜木橋"), two, caption("下｜榕樹"), caption("林溪攝"), "<p>正文</p>"]);
  });

  it("stays under them all where the places are not as many, or something parts them", () => {
    for (const parts of [[one, two, caption("上｜木橋")], [one, two, caption("木橋和榕樹"), caption("下｜榕樹")], [one, PARTED, two, caption("上｜木橋"), caption("下｜榕樹")], [one, two, caption("下｜榕樹"), caption("上｜木橋")]]) expect(paired(...parts)).toEqual(parts);
  });
});

describe("the title of the book itself", () => {
  const find = (lines: [text: string, level: number, page: number, story?: string][], contents: number[]): number[] =>
    bookTitlesIn({ paragraphs: lines.map(([text, , page, story = "s"]) => ({ inlines: [{ kind: "text", text }], page, story })) as unknown as BookPara[], contents: new Set(contents) } as never, lines.map(([, level]) => level), { title: "山谷來信", subtitle: "晨霧之書", fullTitle: "山谷來信──晨霧之書" });

  it("is no chapter, even where it adorns the list of contents", () => {
    expect(find([["山谷來信", 1, 0], ["木橋 5", 0, 1], ["山谷來信", 0, 1, "t"], ["木橋", 1, 2]], [1, 2])).toEqual([0]);
  });

  it("is one that the list has, that comes after another or that text follows on its page", () => {
    for (const entry of ["山谷來信 5", "第一章　山谷來信 5", "山谷來信／林溪 5"]) expect(find([["山谷來信", 1, 0], [entry, 0, 1], ["木橋 9", 0, 1], ["木橋", 1, 2]], [1, 2])).toEqual([]);
    // Its page numbers may be a text of their own.
    expect(find([["山谷來信", 1, 0], ["山谷來信", 0, 1], ["5", 0, 1, "t"], ["木橋", 1, 2]], [1, 2])).toEqual([]);
    expect(find([["木橋", 1, 0], ["山谷來信", 1, 1]], [])).toEqual([]);
    expect(find([["山谷來信", 1, 0], ["晨霧籠罩山谷。".repeat(40), 0, 0], ["木橋", 1, 1]], [])).toEqual([]);
  });

  it("goes with its subtitle, and stays where the contents would have nothing without it", () => {
    expect(find([["山谷來信", 1, 0], ["晨霧之書", 1, 0], ["木橋", 1, 1]], [])).toEqual([0, 1]);
    expect(find([["山谷來信", 1, 0], ["晨霧之書", 1, 1], ["木橋", 1, 2]], [])).toEqual([0]);
    expect(find([["山谷來信", 1, 0], ["晨霧籠罩山谷。", 0, 1]], [])).toEqual([]);
  });
});

