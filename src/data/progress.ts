// 教材の進み具合（％）と、いまの実力の目安（v0.10〜）
// - 進み具合：解いた（1回以上答えた）と、定着（アプリの「覚えた」）の割合。単語は本編だけをレベルごとに、文法は章と模試に分ける
// - 実力の目安：単語はレベルごとの「いま解ける」割合から届いているレベル、文法は初めて解いたときの正答率を Part 5 の30問に直した数
// IIBC は素点→スコアの換算表を公開していないので、ここでは合計点を作らない（合計点は模試・IPの点から。mocks.ts）
import { isMockChapter } from "../srs/session";
import type { CardState, DeruItem, Item, ReviewLog } from "../types";

export type Band = {
  key: string;
  label: string;
  total: number;
  solved: number; // 1回以上答えた
  known: number; // 定着（status が known：最後が○で、次の復習まで3週間以上もつ見込み）
  correct: number; // いま解ける（最後の回答〔その場のもう一度を除く〕が○）
  mastered: number; // 習得（最後の回答が○で、「難しい」〔遅い・あやふや〕でもない）。v0.15〜
};

export type DeckProgress = Band & { bands: Band[] };

/** 語・問題ごとの最後の回答（その場のもう一度を除く） */
export function lastAnswerById(logs: ReviewLog[]): Map<string, ReviewLog> {
  const m = new Map<string, ReviewLog>();
  for (const l of logs.slice().sort((a, b) => a.ts - b.ts)) if (!l.retry) m.set(l.id, l);
  return m;
}

/** 習得：最後の回答が、迷わず○（v0.15〜。「正解」か「簡単」。遅い正解・あやふや・自己採点の「難しい」は入れない） */
export function isMastered(last: ReviewLog | undefined): boolean {
  return last !== undefined && last.correct && last.rating >= 3;
}

/** 語・問題ごとの最初の回答（その場のもう一度を除く） */
export function firstAnswerById(logs: ReviewLog[]): Map<string, ReviewLog> {
  const m = new Map<string, ReviewLog>();
  for (const l of logs.slice().sort((a, b) => a.ts - b.ts)) if (!l.retry && !m.has(l.id)) m.set(l.id, l);
  return m;
}

/** 単語のレベルの短い名前（分野の名前に「600点」などがあればそれ。無ければ分野の名前のまま） */
export function levelName(section: string): string {
  const m = section.match(/(\d{3,4})\s*点/);
  return m ? `${m[1]}点レベル` : section;
}

function bandOf(i: Item): { key: string; label: string; rank: number } {
  if (i.deck === "deru1000") return isMockChapter(i.chapter) ? { key: "mock", label: "文法模試", rank: 1 } : { key: "chapter", label: "章の問題", rank: 0 };
  return { key: `s:${i.section}`, label: levelName(i.section), rank: 0 };
}

function emptyBand(key: string, label: string): Band {
  return { key, label, total: 0, solved: 0, known: 0, correct: 0, mastered: 0 };
}

/**
 * 教材の進み具合。単語は本編だけ（Supplement は入れない）、文法は全部
 * まとまりは、単語はレベル（分野）ごとに番号の小さい順、文法は「章の問題」→「文法模試」
 */
export function deckProgress(items: Item[], cards: Map<string, CardState>, logs: ReviewLog[]): DeckProgress {
  const target = items.filter((i) => i.deck === "deru1000" || i.part === "main");
  const last = lastAnswerById(logs);
  const all = emptyBand("all", "全体");
  const bands = new Map<string, Band & { rank: number; first: number }>();
  for (const i of target) {
    const { key, label, rank } = bandOf(i);
    const b = bands.get(key) ?? { ...emptyBand(key, label), rank, first: i.order };
    b.first = Math.min(b.first, i.order);
    const c = cards.get(i.id);
    const solved = c !== undefined && c.status !== "new";
    const known = c?.status === "known";
    const correct = last.get(i.id)?.correct === true;
    const mastered = isMastered(last.get(i.id));
    for (const x of [b, all]) {
      x.total++;
      if (solved) x.solved++;
      if (known) x.known++;
      if (correct) x.correct++;
      if (mastered) x.mastered++;
    }
    bands.set(key, b);
  }
  const sorted = [...bands.values()]
    .sort((a, b) => a.rank - b.rank || a.first - b.first)
    .map(({ rank: _r, first: _f, ...b }) => b);
  return { ...all, bands: sorted };
}

/**
 * v0.14〜 単語の Supplement・Column の進み具合（本編の％には入れない）。まとまりは Supplement・Column ごと（本の順）
 */
export function suppProgress(items: Item[], cards: Map<string, CardState>, logs: ReviewLog[]): DeckProgress {
  const target = items.filter((i) => i.deck === "kinfre" && i.part !== "main");
  const last = lastAnswerById(logs);
  const all = emptyBand("all", "Supplement・Column");
  const bands = new Map<string, Band & { first: number }>();
  for (const i of target) {
    if (i.deck !== "kinfre") continue;
    const b = bands.get(i.part) ?? { ...emptyBand(i.part, i.section.split(" / ")[0] || i.part), first: i.order };
    b.first = Math.min(b.first, i.order);
    const c = cards.get(i.id);
    for (const x of [b, all]) {
      x.total++;
      if (c !== undefined && c.status !== "new") x.solved++;
      if (c?.status === "known") x.known++;
      if (last.get(i.id)?.correct === true) x.correct++;
      if (isMastered(last.get(i.id))) x.mastered++;
    }
    bands.set(i.part, b);
  }
  const sorted = [...bands.values()].sort((a, b) => a.first - b.first).map(({ first: _f, ...b }) => b);
  return { ...all, bands: sorted };
}

export function pct(n: number, total: number): number {
  return total > 0 ? Math.round((n / total) * 100) : 0;
}

/** 単語のレベルが「届いている」とみなす、いま解ける割合（AIの決め方。設定では変えない） */
export const VOCAB_LEVEL_RATE = 0.8;

export type VocabLevel = {
  reached?: Band; // 下のレベルから続けて、いま解ける割合が基準以上の、いちばん上のレベル
  next?: Band; // その1つ上（まだ基準に届いていないレベル）
  nextShort: number; // 次のレベルが基準に届くまで、あと何語○にすればよいか
};

export function vocabLevel(p: DeckProgress, rate = VOCAB_LEVEL_RATE): VocabLevel {
  let reached: Band | undefined;
  for (const b of p.bands) {
    if (b.total > 0 && b.correct / b.total >= rate) reached = b;
    else {
      return { reached, next: b, nextShort: Math.max(0, Math.ceil(b.total * rate) - b.correct) };
    }
  }
  return { reached, next: undefined, nextShort: 0 };
}

/**
 * Part 5 の正答数の目安（30問中）。knowledge/solving/20_ミス診断.md の「目標の正答数」と同じ数
 * 650 は講座の講義の表、それ以外は 650 と 900 を結んだ AI の推定。IIBC の公式の基準ではない
 */
export const PART5_TARGETS: { score: number; correct: number }[] = [
  { score: 650, correct: 21 },
  { score: 700, correct: 22 },
  { score: 800, correct: 25 },
  { score: 860, correct: 27 },
  { score: 900, correct: 28 },
];

/** 目安を出すのに要る、初めて解いた問題の数 */
export const PART5_MIN_ANSWERS = 30;
/** 模試セットの正答率は、新しいほうからこの数まで（3セット分）で見る */
export const PART5_MOCK_WINDOW = 90;

export type Part5Estimate = {
  basis: "mock" | "chapter" | "none"; // 模試セットで見たか、章の問題も含めて見たか、まだ出せないか
  answered: number; // 目安に使った問題の数
  correct: number;
  rate: number; // 0〜1
  per30: number; // Part 5 の30問に直した正答数（四捨五入）
  reached?: { score: number; correct: number }; // 届いている目安のいちばん上
  next?: { score: number; correct: number; gap: number }; // まだ届いていない、いちばん下の目安と、あと何問
  totalFirst: number; // 初めて解いた問題の数（全部）
};

/**
 * 文法の「初めて解いたときの正答率」から、Part 5 の30問中の正答数を出す
 * - 2回目からは答えを覚えていることがあるので、最初の回答だけを数える
 * - 模試セット（本番の Part 5 のように分野が混ざっている）を初めて30問以上解いていたら、模試セットの新しい90問で見る
 * - それより少なければ、章の問題も含めた全部で見る（章は分野ごとに並ぶので、得意・不得意で上下しやすい）
 */
export function part5Estimate(items: Item[], logs: ReviewLog[]): Part5Estimate {
  const deru = new Map(items.filter((i): i is DeruItem => i.deck === "deru1000").map((i) => [i.id, i]));
  const first = [...firstAnswerById(logs.filter((l) => deru.has(l.id))).values()].sort((a, b) => a.ts - b.ts);
  const mock = first.filter((l) => isMockChapter(deru.get(l.id)!.chapter));
  let basis: Part5Estimate["basis"] = "none";
  let use: ReviewLog[] = [];
  if (mock.length >= PART5_MIN_ANSWERS) {
    basis = "mock";
    use = mock.slice(-PART5_MOCK_WINDOW);
  } else if (first.length >= PART5_MIN_ANSWERS) {
    basis = "chapter";
    use = first;
  }
  const correct = use.filter((l) => l.correct).length;
  const rate = use.length ? correct / use.length : 0;
  const per30 = Math.round(rate * 30);
  const out: Part5Estimate = { basis, answered: use.length, correct, rate, per30, totalFirst: first.length };
  if (basis === "none") return out;
  for (const t of PART5_TARGETS) {
    if (per30 >= t.correct) out.reached = t;
    else if (!out.next) out.next = { ...t, gap: t.correct - per30 };
  }
  return out;
}
