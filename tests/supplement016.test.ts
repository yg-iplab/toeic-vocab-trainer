// v0.16：本に品詞・例文が無い Supplement・Column の語に、AI が用法・例文・解説・覚え方を足した。教材の文は使わず、架空の語だけで確かめる
import { describe, expect, it } from "vitest";
import { posLabel, staleSuppCount, SUPP_DATA_VERSION } from "../src/data/dataVersion";
import { parseKinfreMarkdown } from "../src/data/parseKinfre";
import { aiExample, exampleMissesWord, highlightExample } from "../src/lib/itemText";
import { fakeItem } from "./helpers";

const MD = `# 架空の Supplement / s09_Supplement_9

- 件数: 2
- 版: 20261210

## 001 fake phrase
- 番号: kinfre-s04-0001
- 章: Supplement 4 架空の題 / 架空の枠
- 品詞: 接副
- 日本語訳: 架空の意味
- 例文EN: Sales fell. Fake phrase, costs rose.
- 例文JA: 架空の訳。
- 右欄補足: —
- 用法: S V. Fake phrase, S V.（架空の用法）
- 解説: 架空の解説。
- 強調: Fake phrase
- AI補足: 品詞・用法・例文・解説・覚え方（2026-12-10）
- 状態: new
- 覚え方: 架空の覚え方
- ミス: （未記入）
- 品質: ok

## 002 alpha
- 番号: kinfre-s04-0002
- 章: Supplement 4 架空の題 / 架空の枠
- 品詞: 前
- 日本語訳: 架空の意味2
- 例文EN: —
- 例文JA: —
- 右欄補足: —
- 状態: new
- 覚え方: （未記入）
- ミス: （未記入）
- 品質: ok
`;

describe("章ファイルの補足の欄", () => {
  it("用法・解説・強調・AI補足を読み、無い語には付けない", () => {
    const { items, skipped } = parseKinfreMarkdown(MD);
    expect(skipped).toEqual([]);
    const [a, b] = items;
    expect(a.usage).toBe("S V. Fake phrase, S V.（架空の用法）");
    expect(a.commentary).toBe("架空の解説。");
    expect(a.example_hl).toBe("Fake phrase");
    expect(a.ai_added).toBe("品詞・用法・例文・解説・覚え方（2026-12-10）");
    expect(a.mnemonic_src).toBe("架空の覚え方");
    expect(a.dataVersion).toBe("20261210");
    expect(aiExample(a)).toBe(true);
    expect(b.usage).toBeUndefined();
    expect(b.ai_added).toBeUndefined();
    expect(aiExample(b)).toBe(false);
  });

  it("新しい版より前の Supplement は古い版として数える", () => {
    expect(SUPP_DATA_VERSION).toBe("20261210");
    const old = { ...fakeItem(1), id: "kinfre-s04-0001", part: "s04", dataVersion: "20261203" };
    const now = { ...fakeItem(2), id: "kinfre-s04-0002", part: "s04", dataVersion: "20261210" };
    expect(staleSuppCount([old, now])).toBe(1);
  });

  it("決まり文句の品詞の札", () => {
    expect(posLabel("文")).toBe("決まり文句");
    expect(posLabel("接副")).toBe("接続副詞");
  });
});

describe("例文の太字", () => {
  it("強調の文字どおりの部分を太字にする（2か所も）", () => {
    expect(highlightExample("Sales fell. Fake phrase, costs rose.", "fake phrase", "Fake phrase")).toEqual([
      { text: "Sales fell. ", hit: false },
      { text: "Fake phrase", hit: true },
      { text: ", costs rose.", hit: false },
    ]);
    const two = highlightExample("We fictsel tea fictand cups.", "fictsel X fictand Y", "fictsel | fictand");
    expect(two.filter((p) => p.hit).map((p) => p.text)).toEqual(["fictsel", "fictand"]);
    expect(two.map((p) => p.text).join("")).toBe("We fictsel tea fictand cups.");
  });

  it("強調が例文に無いときは、見出し語から探す", () => {
    const parts = highlightExample("Please call the fictworker today.", "fictworker", "fictother");
    expect(parts.filter((p) => p.hit).map((p) => p.text)).toEqual(["fictworker"]);
  });

  it("強調が例文に全部あれば、見出し語の抜けとみなさない", () => {
    const base = { word: "fictaa/fictbb lorem to do", example_en: "The team fictaa lorem to send the report." };
    expect(exampleMissesWord(base)).toBe(true);
    expect(exampleMissesWord({ ...base, example_hl: "fictaa lorem to" })).toBe(false);
    expect(exampleMissesWord({ ...base, example_hl: "fictbb lorem to" })).toBe(true);
  });
});
