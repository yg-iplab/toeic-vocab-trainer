// 試験日までの計画で出す「今日の学習」（v0.15）。架空のデータだけで確かめる
import { describe, expect, it } from "vitest";
import { isMastered } from "../src/data/progress";
import { localDay } from "../src/lib/date";
import {
  buildExamPlan,
  buildPlanExtraSet,
  buildPlanGrammarSet,
  buildPlanWordSet,
  listenFiles,
  isWordsOff,
  listenRange,
  mockQuotaLeft,
  pickPlanWords,
  PLAN_DAY_GRAMMAR,
  PLAN_DAY_WORDS,
  PLAN_EVE_WORDS,
  PLAN_MOCK_WEIGHTS,
  mockOnEve,
  eveGrammarExtra,
  PLAN_NEW_MAX,
  PLAN_REVIEW_MAX,
  PLAN_SIMILAR_PER_DAY,
  secPerAnswer,
  studyWeight,
  type ExamPlan,
} from "../src/srs/plan";
import { applyReview, makeScheduler } from "../src/srs/scheduler";
import type { AudioSeg, CardState, ChapterInfo, Item, Mode, Rating, ReviewLog } from "../src/types";
import { planGauges } from "../src/ui/Plan";
import { fakeDeruItem, fakeItem } from "./helpers";

const EXAM = "2030-06-21";
/** 試験の n 日前の朝8時 */
const at = (n: number, hour = 8) => new Date(2030, 5, 21 - n, hour).getTime();
const scheduler = makeScheduler(0.9);
const rng = () => 0.5;

function supp(part: string, n: number, base: number): Item[] {
  return Array.from({ length: n }, (_, k) =>
    fakeItem(k + 1, { id: `kinfre-${part}-${String(k + 1).padStart(4, "0")}`, part, order: base + k, section: `架空 ${part}`, word: `${part}w${k}`, ja: `${part}の意味${k}` }),
  );
}

/** 記録を足しながら進める入れ物 */
class World {
  cards = new Map<string, CardState>();
  logs: ReviewLog[] = [];
  chapters = new Map<string, ChapterInfo>();
  constructor(public items: Item[]) {
    for (const i of items)
      if (i.deck === "deru1000") this.chapters.set(i.chapter, { key: i.chapter, deck: "deru1000", label: `架空${i.chapter}`, order: Number(i.chapter.slice(1)) + (i.chapter[0] === "m" ? 100 : 0) } as ChapterInfo);
  }
  answer(id: string, rating: Rating, now: number, mode: Mode = "daily", extra: Partial<ReviewLog> = {}) {
    this.cards.set(id, applyReview(this.cards.get(id), id, rating, now, scheduler));
    this.logs.push({ id, ts: now, day: localDay(now), mode, format: "flip", correct: rating > 1, ms: 5000, unsure: false, rating, retry: false, ...extra });
  }
  plan(now: number): ExamPlan {
    return buildExamPlan({ items: this.items, cards: this.cards, logs: this.logs, chapters: this.chapters, now, examDate: EXAM, scheduler })!;
  }
}

const level = (from: number, to: number, section: string) => Array.from({ length: to - from + 1 }, (_, k) => fakeItem(from + k, { section }));
const mocks = (sets: number, size = 3) =>
  Array.from({ length: sets * size }, (_, k) => fakeDeruItem(500 + k, { chapter: `m${String(Math.floor(k / size) + 1).padStart(2, "0")}`, section: "テスト分野X" }));

describe("新しい語の割り方", () => {
  it("試験の前々日までに終わるように割り、v0.18〜 860点・990点レベルは出さない。Supplement は決めた順", () => {
    const w = new World([...level(1, 10, "600点レベル 架空"), ...level(401, 440, "730点レベル 架空"), ...level(701, 740, "860点レベル 架空"), ...level(901, 910, "990点レベル 架空"), ...supp("s03", 30, 5000), ...supp("s01", 60, 6000)]);
    const p = w.plan(at(11)); // 新しい語を進める日は10日
    expect(p.phase).toBe("build");
    expect(p.words.supp).toHaveLength(9); // 90 ÷ 10
    expect(p.words.main).toHaveLength(5); // 本編は 600 と 730 の50語 ÷ 10
    expect(p.words.supp.every((i) => i.deck === "kinfre" && i.part === "s01")).toBe(true); // s01 は s03 より先
    expect(p.words.main.map((i) => i.no)).toEqual([1, 2, 3, 4, 5]);
    for (const i of w.items.filter((i) => i.no <= 440)) w.answer(i.id, 4, at(11, 9)); // 600・730 を全部やると、本編の新しい語は無くなる
    expect(w.plan(at(10)).words.main).toEqual([]);
    expect(p.missingSupp).toEqual(["c02", "s02", "s04", "s05", "s06", "s07"]);
  });

  it("v0.17〜 Supplement 2（パート1の語）をいちばん先に出し、終われば次の Supplement へ", () => {
    const w = new World([...supp("s01", 30, 10000), ...supp("s04", 30, 40000), ...supp("s02", 60, 20000)]);
    const p = w.plan(at(11)); // 120 ÷ 10 = 12
    expect(p.words.supp).toHaveLength(12);
    expect(p.words.supp.every((i) => i.deck === "kinfre" && i.part === "s02")).toBe(true); // s02 は s01 より先
    expect(p.words.supp.map((i) => i.id)[0]).toBe("kinfre-s02-0001"); // Supplement の中は本の順
    for (const i of supp("s02", 60, 20000)) w.answer(i.id, 4, at(11, 9));
    const next = w.plan(at(10));
    expect(next.words.supp.every((i) => i.deck === "kinfre" && i.part === "s01")).toBe(true);
  });

  it("今日やった分は引き、終われば0。やらなかった日の分は、次の日からに割り直す", () => {
    const w = new World(supp("s01", 50, 1));
    for (const i of w.plan(at(11)).words.supp) w.answer(i.id, 4, at(11)); // 5語
    expect(w.plan(at(11, 9)).words.supp).toHaveLength(0);
    expect(w.plan(at(10)).words.supp).toHaveLength(5); // 45 ÷ 9
    expect(w.plan(at(6)).words.supp).toHaveLength(9); // 4日休むと 45 ÷ 5
  });

  it("日数が少なくても、1日の上限を超えない", () => {
    const w = new World([...supp("s01", 900, 1), ...level(1, 300, "730点レベル 架空")]);
    const p = w.plan(at(3));
    expect(p.words.supp).toHaveLength(PLAN_NEW_MAX.supp);
    expect(p.words.main).toHaveLength(PLAN_NEW_MAX.main);
  });
});

describe("復習", () => {
  it("試験の日に忘れていそうな語から、1日の上限まで。今日答えた語は、間違えたときだけ最後にもう1回", () => {
    const w = new World(level(1, 300, "600点レベル 架空"));
    for (const i of w.items) w.answer(i.id, i.no <= 5 ? 1 : 3, at(12));
    const p = w.plan(at(10));
    expect(p.words.review).toHaveLength(PLAN_REVIEW_MAX);
    expect(p.words.review.slice(0, 5).map((i) => i.no).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]); // 間違えた語が先
    const [a, b] = p.words.review;
    w.answer(a.id, 1, at(10, 9));
    w.answer(b.id, 3, at(10, 9));
    const q = w.plan(at(10, 10));
    expect(q.words.review.map((i) => i.id)).not.toContain(a.id);
    expect(q.words.again.map((i) => i.id)).toEqual([a.id]);
    expect(q.words.review).toHaveLength(PLAN_REVIEW_MAX - 2);
    w.answer(a.id, 1, at(10, 11)); // もう1回やったら、また間違えても今日は出さない
    expect(w.plan(at(10, 12)).words.again).toEqual([]);
    expect(w.plan(at(10, 12)).words.done).toBe(3);
  });

  it("v0.18〜 860点レベルの語は、もう覚えはじめていても、復習・最後のもう1回・前日・追加・聞く範囲に出さない", () => {
    const w = new World([...level(1, 10, "600点レベル 架空"), ...level(401, 410, "730点レベル 架空"), ...level(701, 720, "860点レベル 架空"), ...supp("s01", 5, 5000)]);
    for (const i of w.items) w.answer(i.id, 1, at(12)); // 全部まちがえた（860点レベルも）
    const is860 = (i: Item) => i.no >= 701;
    const p = w.plan(at(10));
    expect(p.words.review).toHaveLength(25); // 600・730・Supplement だけ
    expect(p.words.review.some(is860)).toBe(false);
    expect(p.listen).toEqual(listenRange(10, 410)); // 聞く範囲も 730点レベルの最後の番号まで
    w.answer("kinfre-0701", 1, at(10, 9), "round"); // 計画の外で 860点レベルの語をまちがえても
    expect(w.plan(at(10, 10)).words.again).toEqual([]);
    expect(w.plan(at(10, 10)).words.done).toBe(0);
    expect(w.plan(at(1)).words.review.some(is860)).toBe(false);
    const qs = buildPlanExtraSet({ cards: w.cards, now: at(2), examDate: EXAM, scheduler }, w.items, 100, "flip", rng);
    expect(qs).toHaveLength(25);
    expect(qs.some((q) => is860(q.item))).toBe(false);
  });

  it("前日は新しい語を出さず、ミスした語・あやふやな語だけ。当日は少しだけ", () => {
    const w = new World([...level(1, 600, "600点レベル 架空"), ...supp("s01", 20, 5000)]);
    for (const i of w.items.slice(0, 600)) w.answer(i.id, i.no <= 280 ? 1 : i.no <= 300 ? 2 : 3, at(5));
    const eve = w.plan(at(1));
    expect(eve.phase).toBe("eve");
    expect(eve.words.supp).toEqual([]);
    expect(eve.words.review).toHaveLength(PLAN_EVE_WORDS);
    expect(eve.words.review.every((i) => i.no <= 300)).toBe(true);
    const day = w.plan(at(0));
    expect(day.phase).toBe("day");
    expect(day.words.review).toHaveLength(PLAN_DAY_WORDS);
    expect(day.listen).toBeUndefined();
  });

  it("試験日を過ぎたら計画は無し（教材ごとの今日の学習に戻る）", () => {
    const w = new World(level(1, 5, "600点レベル 架空"));
    expect(buildExamPlan({ items: w.items, cards: w.cards, logs: w.logs, chapters: w.chapters, now: at(-1), examDate: EXAM, scheduler })).toBeNull();
  });
});

describe("1セットの組み立て", () => {
  it("残りの数の割合でまぜ、無くなったら今日間違えた語", () => {
    const w = { review: level(1, 50, "a"), supp: supp("s01", 40, 1000), main: level(101, 110, "b"), again: level(201, 203, "c"), done: 0, left: 103 };
    const set = pickPlanWords(w, 10);
    expect(set).toHaveLength(10);
    expect(set.filter((x) => x.source === "due")).toHaveLength(5);
    expect(set.filter((x) => x.item.deck === "kinfre" && x.item.part === "s01")).toHaveLength(4);
    const last = pickPlanWords({ ...w, review: w.review.slice(0, 1), supp: [], main: [] }, 10);
    expect(last.map((x) => x.item.no)).toEqual([1, 201, 202, 203]);
    expect(pickPlanWords({ ...w, review: [], supp: [], main: [], again: [] }, 10)).toEqual([]);
  });

  it("Supplement の語の4択は、誤答も同じ Supplement から", () => {
    const pool = [...level(1, 30, "600点レベル 架空"), ...supp("s01", 10, 1000)];
    const qs = buildPlanWordSet({ review: [], supp: pool.slice(30, 31), main: [], again: [], done: 0, left: 1 }, pool, 10, "mc", rng);
    expect(qs[0].choices).toHaveLength(4);
    expect(qs[0].choices!.every((c) => c.startsWith("s01の意味"))).toBe(true);
  });

  it("追加で回す：試験の日に忘れていそうな語から。直前の1時間に答えた語は出さない", () => {
    const w = new World(level(1, 20, "600点レベル 架空"));
    for (const i of w.items) w.answer(i.id, i.no === 7 ? 1 : 3, at(5));
    w.answer(w.items[0].id, 1, at(2));
    const qs = buildPlanExtraSet({ cards: w.cards, now: at(2) + 60000, examDate: EXAM, scheduler }, w.items, 5, "flip", rng);
    expect(qs).toHaveLength(5);
    expect(qs.map((q) => q.item.no)).toContain(7);
    expect(qs.map((q) => q.item.no)).not.toContain(1);
  });
});

describe("タイマー模試と文法の復習", () => {
  const run = (w: World, key: string, now: number, wrong: number[] = [], upTo = 99) =>
    w.items
      .filter((i) => i.deck === "deru1000" && i.chapter === key)
      .slice(0, upTo)
      .forEach((i, k) => w.answer(i.id, wrong.includes(k) ? 1 : 3, now + k, "exam", { exam: `e-${key}-${now}` }));

  it("残りのセットを前々日までに割る。最後まで解いたセットだけを数える", () => {
    const w = new World(mocks(13));
    expect(w.plan(at(10)).mocks).toMatchObject({ total: 13, finished: 0, left: 2 }); // 13 ÷ 9日
    run(w, "m01", at(10), [], 2); // 途中でやめた
    expect(w.plan(at(10, 9)).mocks).toMatchObject({ finished: 0, left: 2 });
    run(w, "m01", at(10, 10));
    expect(w.plan(at(10, 11)).mocks).toMatchObject({ finished: 1, doneToday: 1, left: 1 });
    expect(w.plan(at(10, 11)).mocks.next?.key).toBe("m02");
    run(w, "m02", at(10, 12));
    expect(w.plan(at(10, 13)).mocks.left).toBe(0);
    expect(w.plan(at(9)).mocks.left).toBe(2); // 11 ÷ 8日
    expect(w.plan(at(1)).mocks.left).toBe(0); // 前日は復習だけ
  });

  it("v0.19〜 日ごとの重みで模試を割る（解けなかった日を0にし、土日に寄せる）。重みが無ければ今までどおり", () => {
    const day = (n: number) => localDay(at(n));
    const wts = { [day(9)]: 0, [day(8)]: 2, [day(7)]: 3, [day(6)]: 2 };
    expect(mockQuotaLeft(11, 0, at(9), 8, wts)).toBe(0); // 解けなかった日
    // 次の日から 2・3・2・1・1・1・1 で前々日に終わる
    const per: number[] = [];
    let left = 11;
    for (let n = 8; n >= 2; n--) {
      const q = mockQuotaLeft(left, 0, at(n), n - 1, wts);
      per.push(q);
      left -= q;
    }
    expect(per).toEqual([2, 3, 2, 1, 1, 1, 1]);
    expect(mockQuotaLeft(10, 1, at(8), 7, wts)).toBe(1); // 1つ解いたら、今日はあと1
    expect(mockQuotaLeft(13, 0, at(8), 7, wts)).toBe(3); // 残りが多ければ割合で増える
    expect(mockQuotaLeft(11, 0, at(8), 8, {})).toBe(2); // 重みが無ければ 11 ÷ 8日
  });

  it("v0.20〜 ①単語・③文法の重み：試験日 12/19 のときだけ効く（新しい語は割合で、上限は重みを掛ける）", () => {
    const d = (s: string) => new Date(`${s}T08:00:00`).getTime();
    expect(studyWeight("2026-12-19", d("2026-12-11"))).toBe(0);
    expect(studyWeight("2026-12-19", d("2026-12-13"))).toBe(0);
    expect(studyWeight("2026-12-19", d("2026-12-18"))).toBe(1);
    expect(studyWeight(EXAM, d("2026-12-13"))).toBe(1); // ほかの試験日には効かない
    const wts = { "2026-12-11": 0, "2026-12-12": 1.5, "2026-12-13": 1.5 };
    // 残り70語を 12/11〜17 の7日で：0・15・15・10・10・10・10（均等なら 10ずつ）
    const per: number[] = [];
    let left = 70;
    for (let k = 0; k < 7; k++) {
      const q = mockQuotaLeft(left, 0, d(`2026-12-${11 + k}`), 7 - k, wts, Math.round(130 * (k === 0 ? 0 : k <= 2 ? 1.5 : 1)));
      per.push(q);
      left -= q;
    }
    expect(per).toEqual([0, 15, 15, 10, 10, 10, 10]);
    expect(mockQuotaLeft(70, 0, d("2026-12-12"), 6, wts, 12)).toBe(12); // 上限は超えない
  });

  it("v0.24〜 12/14・15 は0：残り9セットは 12/16・17 に4つ、前日 12/18 に1つ。③文法は 12/16・17 が4倍、前日は総復習に25問足す", () => {
    const d = (s: string) => new Date(`${s}T08:00:00`).getTime();
    expect(mockOnEve("2026-12-19")).toBe(true);
    expect(mockOnEve(EXAM)).toBe(false); // ほかの試験日は、いままでどおり前々日まで
    const per: number[] = [];
    let left = 9;
    for (let k = 0; k < 5; k++) {
      const q = mockQuotaLeft(left, 0, d(`2026-12-${14 + k}`), 5 - k, PLAN_MOCK_WEIGHTS["2026-12-19"]);
      per.push(q);
      left -= q;
    }
    expect(per).toEqual([0, 0, 4, 4, 1]);
    for (const x of [11, 12, 13, 14, 15]) expect(studyWeight("2026-12-19", d(`2026-12-${x}`))).toBe(0);
    for (const x of [16, 17]) expect(studyWeight("2026-12-19", d(`2026-12-${x}`))).toBe(4);
    expect(eveGrammarExtra("2026-12-19")).toBe(25);
    expect(eveGrammarExtra(EXAM)).toBe(0);
    expect(studyWeight(EXAM, d("2026-12-15"))).toBe(1);
  });

  it("v0.23〜 単語を止めるのは 12/14 から試験日まで。ほかの試験日には効かない", () => {
    const d = (s: string) => new Date(`${s}T08:00:00`).getTime();
    const off = (s: string, exam = "2026-12-19") => isWordsOff(exam, d(s));
    expect(["2026-12-13", "2026-12-14", "2026-12-18", "2026-12-19", "2026-12-20"].map((x) => off(x))).toEqual([false, true, true, true, false]);
    expect(off("2026-12-15", EXAM)).toBe(false);
  });

  it("v0.23〜 試験日 12/19 の計画：今日は全部0、12/15〜17 は文法だけ、前日は文法の総復習、当日は文法を少し。12/20 は計画なし", () => {
    const chapter = Array.from({ length: 60 }, (_, k) => fakeDeruItem(k + 1, { chapter: "c01", section: "テスト分野X" }));
    const w = new World([...supp("s01", 300, 0), ...level(1, 50, "600点レベル 架空"), ...chapter, ...mocks(9, 15)]);
    const d = (day: string) => new Date(`2026-12-${day}T08:00:00`).getTime();
    const plan = (day: string) => buildExamPlan({ items: w.items, cards: w.cards, logs: w.logs, chapters: w.chapters, now: d(day), examDate: "2026-12-19", scheduler });
    for (const i of w.items.filter((i) => i.deck === "kinfre" && i.part === "main")) w.answer(i.id, 1, d("09")); // 復習の時期が来ている単語
    for (const i of w.items.filter((i) => i.deck === "deru1000" && ["m01", "m02", "m03", "m04", "m05", "m06"].includes(i.chapter))) w.answer(i.id, 1, d("10")); // 90問まちがえた
    const mon = plan("14")!;
    expect([mon.wordsOff, mon.words.left, mon.mocks.left, mon.grammar.left]).toEqual([true, 0, 0, 0]);
    const tue = plan("15")!; // v0.24〜 12/15 も文法を解けないので0
    expect([tue.wordsOff, tue.words.left, tue.mocks.left, tue.grammar.left]).toEqual([true, 0, 0, 0]);
    const wed = plan("16")!;
    expect(wed.words.left).toBe(0);
    expect(wed.mocks.left).toBe(4);
    expect(wed.grammar.review).toHaveLength(90); // 上限100。間違えた問題は90だけ
    expect(wed.grammar.similar).toHaveLength(20);
    const eve = plan("18")!; // 前日：模試が残っていれば解き、総復習は 120＋25問まで
    expect([eve.phase, eve.words.left, eve.mocks.left, eve.grammar.review.length]).toEqual(["eve", 0, 9, 90]);
    const day = plan("19")!;
    expect([day.phase, day.words.left, day.grammar.left]).toEqual(["day", 0, PLAN_DAY_GRAMMAR]);
    expect(plan("20")).toBeNull();
    expect(w.plan(at(0)).grammar.left).toBe(0); // ほかの試験日の当日は、いままでどおり文法を出さない
  });

  it("模試で間違えた問題は、その日のうちに1回解き直す。類題は章の問題から（模試の問題は使わない）", () => {
    const chapter = Array.from({ length: 20 }, (_, k) => fakeDeruItem(k + 1, { chapter: "c01", section: "テスト分野X" }));
    const w = new World([...chapter, ...mocks(3)]);
    expect(w.plan(at(10)).grammar).toMatchObject({ review: [], similar: [], left: 0 });
    run(w, "m01", at(10), [0]);
    const g = w.plan(at(10, 9)).grammar;
    expect(g.review.map((i) => i.no)).toEqual([500]);
    expect(g.similar).toHaveLength(PLAN_SIMILAR_PER_DAY);
    expect(g.similar.every((i) => i.deck === "deru1000" && i.chapter === "c01")).toBe(true);
    const set = buildPlanGrammarSet(g, 10, rng);
    expect(set.map((q) => q.source).sort()).toEqual(["due", ...Array(PLAN_SIMILAR_PER_DAY).fill("similar")]);
    for (const q of set) w.answer(q.item.id, q.source === "due" ? 1 : 3, at(10, 10));
    expect(w.plan(at(10, 11)).grammar.left).toBe(0); // また間違えても、今日はもう出さない
    expect(w.plan(at(9)).grammar.review.map((i) => i.no)).toEqual([500]); // 次の日に出る
    expect(w.plan(at(9)).grammar.similar).toHaveLength(PLAN_SIMILAR_PER_DAY);
    w.answer("deru1000-0500", 3, at(9));
    expect(w.plan(at(1)).grammar.review.map((i) => i.no)).toEqual([500]); // 一度ミスした問題は、前日の総復習に入る
    expect(w.plan(at(1)).grammar.similar).toEqual([]);
  });
});

describe("聞く範囲", () => {
  it("200語ずつ回し、前々日と前日で全部", () => {
    const r = (n: number) => {
      const x = listenRange(n, 1000)!;
      return `${x.from}-${x.to}`;
    };
    expect([10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(r)).toEqual(["401-600", "601-800", "801-1000", "1-200", "201-400", "401-600", "601-800", "801-1000", "1-400", "401-1000"]);
    expect(listenRange(0, 1000)).toBeUndefined();
    expect(listenRange(5, 30)).toEqual({ from: 1, to: 30 });
  });

  it("音声ファイルの番号と長さを、時間の表から出す", () => {
    const segs = new Map<string, AudioSeg>();
    for (let n = 1; n <= 200; n++) segs.set(`kinfre-${String(n).padStart(4, "0")}`, { id: "", key: `kinfre-en-${n <= 100 ? "01" : "02"}`, word: [n, n + 1], example: [n + 1, n <= 100 ? 600 : 300] });
    expect(listenFiles({ from: 1, to: 200 }, segs)).toEqual({ files: ["01", "02"], minutes: 15 });
    expect(listenFiles({ from: 1, to: 200 }, new Map())).toEqual({ files: [], minutes: 0 });
  });
});

describe("習得率と時間の目安", () => {
  it("習得は、最後の回答が迷わず○のときだけ（難しい・もう一度は入れない）", () => {
    const log = (rating: Rating) => ({ correct: rating > 1, rating }) as ReviewLog;
    expect([1, 2, 3, 4].map((r) => isMastered(log(r as Rating)))).toEqual([false, false, true, true]);
    expect(isMastered(undefined)).toBe(false);
    const w = new World([...level(1, 10, "600点レベル 架空"), ...level(401, 410, "730点レベル 架空"), ...level(701, 705, "860点レベル 架空"), ...level(901, 905, "990点レベル 架空"), ...supp("s01", 4, 5000)]);
    w.answer("kinfre-0001", 3, at(5));
    w.answer("kinfre-0002", 2, at(5));
    w.answer("kinfre-s01-0001", 4, at(5));
    expect(planGauges(w.items, w.logs)).toEqual([
      { label: "600点まで", total: 10, mastered: 1 },
      { label: "Supplement・Column", total: 4, mastered: 1 },
      { label: "730点レベル", total: 10, mastered: 0 },
    ]);
    expect(planGauges([fakeItem(1)], [])).toEqual([{ label: "本編", total: 1, mastered: 0 }]);
  });

  it("1問の秒数は、直近7日の学習時間から。記録が少なければ決めた秒数", () => {
    const w = new World(level(1, 40, "600点レベル 架空"));
    expect(secPerAnswer([], "kinfre", at(5))).toBe(15);
    w.items.forEach((i, k) => w.answer(i.id, 3, at(5) + k * 20000));
    expect(secPerAnswer(w.logs, "kinfre", at(5, 20))).toBeCloseTo((39 * 20 + 5) / 40, 5);
  });
});
