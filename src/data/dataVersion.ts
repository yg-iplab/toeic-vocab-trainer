// v0.13〜 単語の章ファイルの版と、品詞の札の言い方
// 章ファイルを直しても、端末の中の教材は「教材データを読み込む」で選び直すまで古いまま。古い版の語が残っていたら知らせる
import type { Item } from "../types";

/** いま Drive にある単語の章ファイルの版（章ファイルの頭の「- 版: 」）。章ファイルを直したら上げる */
export const KINFRE_DATA_VERSION = "20261202";

/** 本編の語のうち、古い版の章ファイルから読み込んだ語の数（版の印が無いのは 2026-12-02 より前の章ファイル） */
export function staleKinfreCount(items: Item[], expected = KINFRE_DATA_VERSION): number {
  return items.filter((i) => i.deck === "kinfre" && i.part === "main" && (i.dataVersion ?? "") < expected).length;
}

/** v0.14〜 Supplement・Column の章ファイルの版（2026-12-03 に写真から作り直した。それより前の s01〜s07 は読み取りが崩れていた） */
export const SUPP_DATA_VERSION = "20261210"; // v0.16〜 本に品詞・例文が無い語に、用法・例文・解説・覚え方を足した版

/** Supplement・Column の語のうち、古い版（2026-12-03 より前）の章ファイルから読み込んだ語の数 */
export function staleSuppCount(items: Item[], expected = SUPP_DATA_VERSION): number {
  return items.filter((i) => i.deck === "kinfre" && i.part !== "main" && (i.dataVersion ?? "") < expected).length;
}

/** 本編の語の版のうち、いちばん新しいもの（無ければ undefined） */
export function latestKinfreVersion(items: Item[]): string | undefined {
  let best: string | undefined;
  for (const i of items) {
    if (i.deck === "kinfre" && i.part === "main" && i.dataVersion && (!best || i.dataVersion > best)) best = i.dataVersion;
  }
  return best;
}

/** "20261202" → "2026-12-02" */
export function versionLabel(v: string): string {
  return /^\d{8}$/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}` : v;
}

/** 品詞の札（本のアイコンの1字 → 品詞の名前）。見出し語の上に出す */
const POS_NAME: Record<string, string> = {
  名: "名詞",
  動: "動詞",
  形: "形容詞",
  副: "副詞",
  前: "前置詞",
  接: "接続詞",
  接副: "接続副詞", // v0.14〜 Supplement 4 の表の「接続副詞」の列
  代: "代名詞",
  助: "助動詞",
  文: "決まり文句", // v0.16〜 Supplement の定型表現のうち、それだけで1文になる表現
};

export function posLabel(p: string): string {
  return POS_NAME[p] ?? p;
}
