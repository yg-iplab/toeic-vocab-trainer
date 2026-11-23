// 回答後の教材の見せ方（例文の全文・読み取り漏れの印・解説から拾う語彙）。架空の文だけで確かめる
import { describe, expect, it } from "vitest";
import { parseKinfreMarkdown } from "../src/data/parseKinfre";
import { exampleMissesWord, exampleText, vocabFromExplanation } from "../src/lib/itemText";

describe("例文", () => {
  it("全文（例文EN）を優先し、穴あきは全文が無いときだけ", () => {
    expect(exampleText({ word: "fictword", example_en: "We fictworded it.", example_en_blank: "We f--- it." })).toBe("We fictworded it.");
    expect(exampleText({ word: "fictword", example_en_blank: "We f--- it." })).toBe("We f--- it.");
    expect(exampleText({ word: "fictword" })).toBeUndefined();
  });

  it("見出し語（活用形を含む）が入っていなければ読み取り漏れとみなす", () => {
    expect(exampleMissesWord({ word: "fictword", example_en: "We fictworded it." })).toBe(false); // -ed
    expect(exampleMissesWord({ word: "fictify", example_en: "It fictifies them." })).toBe(false); // y → ies も語幹で拾う
    expect(exampleMissesWord({ word: "Fictword", example_en: "FICTWORD is here." })).toBe(false); // 大文字小文字は見ない
    expect(exampleMissesWord({ word: "fict on", example_en: "We ficted on it." })).toBe(false); // 2語以上は最初の語で
    expect(exampleMissesWord({ word: "fictword", example_en: "We read f" })).toBe(true); // 頭文字だけ残った
    expect(exampleMissesWord({ word: "fictword", example_en: "We read" })).toBe(true);
    expect(exampleMissesWord({ word: "fictword" })).toBe(false); // 例文が無ければ印を出さない
  });
});

describe("音声から補った例文の印", () => {
  it("章ファイルの「例文補完」を読み、印として持つ（無い語は印なし）", () => {
    const md = [
      "## 001 fictword",
      "- 番号: kinfre-0001",
      "- 章: 架空 / track 1",
      "- 日本語訳: 架空の意味",
      "- 例文EN: We fictword it.",
      "- 穴あき: We f--- it.",
      "- 例文補完: 架空の補い方（20261020）",
      "## 002 fictother",
      "- 番号: kinfre-0002",
      "- 章: 架空 / track 1",
      "- 日本語訳: 架空の意味2",
    ].join("\n");
    const { items } = parseKinfreMarkdown(md);
    expect(items.map((i) => i.example_fixed)).toEqual(["架空の補い方（20261020）", undefined]);
    expect(exampleMissesWord(items[0])).toBe(false);
  });
});

describe("解説から拾う語彙", () => {
  it("「英語（訳）」の組を、出てきた順に・同じ語は1回だけ", () => {
    // v0.11〜 訳に文法の用語（副詞・形容詞など）があるものは語の意味ではないので拾わない。ここでは用語の無い架空の訳で確かめる
    const text = "空所には fictadverb（架空の意味A）が入る。(A) fictadj（架空の意味B）は形容詞。(B) fictadverb（架空の意味A）";
    expect(vocabFromExplanation(text)).toEqual([
      { en: "fictadverb", ja: "架空の意味A" },
      { en: "fictadj", ja: "架空の意味B" },
    ]);
  });

  it("熟語・半角かっこ・〜で始まる訳も拾う。英語だけのかっこ・長い説明・1文字は拾わない", () => {
    const text = "be fict to do（まさに〜しそうだ）。fictverb (〜を架空にする)。〈架空〉（= fict text only）。X（記号）。fictlong（" + "あ".repeat(31) + "）";
    expect(vocabFromExplanation(text)).toEqual([
      { en: "be fict to do", ja: "まさに〜しそうだ" },
      { en: "fictverb", ja: "〜を架空にする" },
    ]);
  });

  it("英語は直前の5語まで（文ごと拾わない）・上限の数まで", () => {
    expect(vocabFromExplanation("Fict aa bb cc dd ee（架空）")).toEqual([{ en: "aa bb cc dd ee", ja: "架空" }]);
    const many = Array.from({ length: 12 }, (_, i) => `fict${"abcdefghijkl"[i]}（訳${i}）`).join("、");
    expect(vocabFromExplanation(many)).toHaveLength(8);
    expect(vocabFromExplanation(undefined)).toEqual([]);
  });
});
