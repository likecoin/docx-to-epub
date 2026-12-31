// Radicals that look the same as a character, which some files hold in its place. NFKC folds one block of them;
// those of the other are from Unicode's EquivalentUnifiedIdeograph.
const RADICALS = "⺝⺟⺠⺩⺫⻁⻄⻅⻆⻉⻋⻑⻓⻔⻘⻙⻚⻛⻜⻝⻢⻣⻤⻥⻦⻧⻨⻩⻬⻮⻰⻲⻳";
const CHARACTERS = "月母民王目虎西见角贝车長长门青韦页风飞食马骨鬼鱼鸟卤麦黄齐齿龙亀龟";

/** With each radical as the character it looks the same as, letter for letter. One that looks like none stays. */
export const withoutRadicals = (text: string): string =>
  text.replace(/[\u2e80-\u2fd5]/g, (one) => CHARACTERS[RADICALS.indexOf(one)] ?? one.normalize("NFKC"));
