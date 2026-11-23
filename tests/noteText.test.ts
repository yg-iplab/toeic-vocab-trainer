// 右欄の補足・訳の見せ方と、解説から拾う語彙（v0.11）。教材の文は使わず、架空の文だけで確かめる
import { describe, expect, it } from "vitest";
import { fixOcrCase, joinJaSpaces, noteLines, vocabFromExplanation } from "../src/lib/itemText";

describe("行の折り返しの空白", () => {
  it("日本語の字と字のあいだの空白だけを落とす。英語のまわりの空白は残す", () => {
    expect(joinJaSpaces("架空の 説明で 試す")).toBe("架空の説明で試す");
    expect(joinJaSpaces("（架空の 語） fictional （訳 語）")).toBe("（架空の語） fictional （訳語）");
    expect(joinJaSpaces("例 Fictional word")).toBe("例 Fictional word");
  });
});

describe("大文字・小文字の読み違い", () => {
  it("形の紛らわしい大文字が混ざった語だけ小文字にする", () => {
    expect(fixOcrCase("a fictionaL test")).toBe("a fictionaL test"); // L は紛らわしい字ではない
    expect(fixOcrCase("the zipcodeS and COzy and SuCceSs")).toBe("the zipcodes and cozy and success");
    expect(fixOcrCase("SDGs TeX McFiction Fiction OK")).toBe("SDGs TeX McFiction Fiction OK");
  });
});

describe("右欄の補足を行に分ける", () => {
  it("アイコンごとに行を分け、確かな読み違いは直し、分からないものは ▸ にする", () => {
    const lines = noteLines("※架空の 説明 です。 例 We tested it.（試し ました） 題 fakeword（架空 の語） 図 otherword（別の語）、 各 nounword（名詞の語）");
    expect(lines).toEqual([
      { text: "※架空の説明です。" },
      { icon: "例", text: "We tested it.（試しました）" },
      { icon: "類", text: "fakeword（架空の語）" },
      { icon: "▸", text: "otherword（別の語）、" },
      { icon: "名", text: "nounword（名詞の語）" },
    ]);
  });

  it("「＆」「&」は「※」に直して行を分ける。文の途中の & と単語の中の & は変えない", () => {
    expect(noteLines("＆架空の注。 類 fakeword（語） & 二つ目の注").map((l) => l.text)).toEqual(["※架空の注。", "fakeword（語）", "※二つ目の注"]);
    expect(noteLines("関 R&D（研究開発）")[0].text).toBe("R&D（研究開発）");
  });

  it("「|」は、英語の文の頭なら I、日本語の前なら「、1語だけの前なら落とす", () => {
    expect(noteLines("例 ｜ tested the idea.（試した）")[0].text).toBe("I tested the idea.（試した）");
    expect(noteLines("例|m tested now.（試した）")[0].text).toBe("I'm tested now.（試した）");
    expect(noteLines("※|架空の語」は作り話")[0].text).toBe("※「架空の語」は作り話");
    expect(noteLines("形 |fakeable（架空の）")).toEqual([{ icon: "形", text: "fakeable（架空の）" }]);
  });

  it("英単語の途中の「- 」をつなぐ", () => {
    expect(noteLines("例 a fic- tional story")[0].text).toBe("a fictional story");
  });

  it("1字だけで立つアイコンのすぐ後ろの空白は残す（ほかの日本語の空白は落とす）", () => {
    expect(noteLines("架空の 補足 fakenoun 名 架空の 名詞")).toEqual([{ text: "架空の補足 fakenoun 名 架空の名詞" }]);
  });

  it("文の中の漢字1字は、英語が続いてもアイコンにしない", () => {
    expect(noteLines("架空の名 Fiction は作り話")).toEqual([{ text: "架空の名 Fiction は作り話" }]);
  });
});

describe("解説から拾う語彙", () => {
  it("文法の説明・地の文は拾わない。短い語や「〜がある」の意味は拾う", () => {
    const pairs = vocabFromExplanation(
      "架空の解説。fictional（架空の）が正解。ly（副詞）を付けると形が変わる。his idea（単数名詞）に合う。left early（社員は早く帰された）は誤り。as（〜として）と be fond of X（X が好きだ）と worthwhile（価値がある）も。",
    );
    expect(pairs.map((p) => p.en)).toEqual(["fictional", "as", "be fond of X", "worthwhile"]);
  });
});
