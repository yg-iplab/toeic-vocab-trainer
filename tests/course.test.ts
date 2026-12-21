// v0.25〜 基礎固めコース（srs/course.ts）。架空の教材と記録だけで確かめる
import { describe, expect, it } from "vitest";
import { addMonths } from "../src/data/pace";
import { localDay } from "../src/lib/date";
import {
  buildCoursePlan,
  buildCourseGrammarSet,
  COURSE_PACES,
  courseDayKind,
  courseExtraGrammar,
  courseExtraWords,
  courseFinish,
  courseState,
  courseWordOrder,
  nextTrial,
  paceOn,
  trialKey,
  trialRows,
  type CoursePlan,
} from "../src/srs/course";
import { applyReview, makeScheduler } from "../src/srs/scheduler";
import { DEFAULT_SETTINGS, DEFAULT_TRIALS, V025_TRIALS, type CardState, type ChapterInfo, type Item, type MockScore, type Mode, type Rating, type ReviewLog } from "../src/types";
import { fakeDeruItem, fakeItem } from "./helpers";

const scheduler = makeScheduler(0.9);
const d = (day: string, hour = 8) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`).getTime();
const SETTINGS = { courseStart: "2026-12-21", coursePause: "2026-12-16", trials: V025_TRIALS }; // v0.25 の動き（集中期間なし）

const level = (from: number, to: number, section: string) => Array.from({ length: to - from + 1 }, (_, k) => fakeItem(from + k, { section }));
const supp = (part: string, n: number, base: number) =>
  Array.from({ length: n }, (_, k) =>
    fakeItem(k + 1, { id: `kinfre-${part}-${String(k + 1).padStart(4, "0")}`, part, order: base + k, section: `架空 ${part}`, word: `${part}w${k}`, ja: `${part}の意味${k}` }),
  );
const chapter = (key: string, from: number, n: number) => Array.from({ length: n }, (_, k) => fakeDeruItem(from + k, { chapter: key, section: "テスト分野X" }));
const mocks = (sets: number, size = 3) =>
  Array.from({ length: sets * size }, (_, k) => fakeDeruItem(900 + k, { chapter: `m${String(Math.floor(k / size) + 1).padStart(2, "0")}`, section: "テスト分野X" }));

class World {
  cards = new Map<string, CardState>();
  logs: ReviewLog[] = [];
  chapters = new Map<string, ChapterInfo>();
  scores: MockScore[] = [];
  constructor(public items: Item[]) {
    for (const i of items)
      if (i.deck === "deru1000")
        this.chapters.set(i.chapter, { key: i.chapter, deck: "deru1000", label: `架空${i.chapter}`, order: Number(i.chapter.slice(1)) + (i.chapter[0] === "m" ? 100 : 0), tips: [] });
  }
  answer(id: string, rating: Rating, now: number, mode: Mode = "daily", extra: Partial<ReviewLog> = {}) {
    this.cards.set(id, applyReview(this.cards.get(id), id, rating, now, scheduler));
    this.logs.push({ id, ts: now, day: localDay(now), mode, format: "flip", correct: rating > 1, ms: 5000, unsure: false, rating, retry: false, ...extra });
  }
  /** 今日の分を全部答える（wrong に入れた語・問題は間違える） */
  doAll(list: Item[], now: number, wrong: Set<string> = new Set()) {
    list.forEach((i, k) => this.answer(i.id, wrong.has(i.id) ? 1 : 3, now + k * 1000));
  }
  plan(now: number, settings = SETTINGS): CoursePlan {
    return buildCoursePlan({ items: this.items, cards: this.cards, logs: this.logs, chapters: this.chapters, mocks: this.scores, settings, now, scheduler });
  }
}

describe("コースの期間", () => {
  it("v0.26 の既定：12/16〜12/25 はお休み、12/26 からコース。目標日は 2/27、実力試しは 3/6 から", () => {
    const s = { ...DEFAULT_SETTINGS };
    expect(["2026-12-21", "2026-12-25", "2026-12-26"].map((x) => courseState(s, d(x)))).toEqual(["pause", "pause", "course"]);
    expect(s.inputGoal).toBe("2027-02-27");
    expect(DEFAULT_TRIALS.map((t) => t.date)).toEqual(["2027-03-06", "2027-04-10", "2027-05-15"]);
  });

  it("12/16〜12/20 はお休み、12/21 からコース。切ったら使わない", () => {
    const s = { ...DEFAULT_SETTINGS, courseStart: "2026-12-21" };
    expect(["2026-12-15", "2026-12-16", "2026-12-20", "2026-12-21", "2027-03-01"].map((x) => courseState(s, d(x)))).toEqual([null, "pause", "pause", "course", "course"]);
    expect(courseState({ ...s, course: false }, d("2026-12-21"))).toBeNull();
    expect(courseState({ ...s, coursePause: "" }, d("2026-12-18"))).toBeNull(); // お休みの日を空にしたら、開始日まで前のまま
  });

  it("1日の量は期間ごと（12/21〜 20・10、2/6〜 30・15、4月 15・8、5月〜 25・12）", () => {
    expect(COURSE_PACES[0].from).toBe("2026-12-21");
    expect([paceOn("2026-12-21"), paceOn("2027-02-05"), paceOn("2027-02-06"), paceOn("2027-04-15"), paceOn("2027-06-01")].map((p) => [p.words, p.grammar])).toEqual([
      [20, 10],
      [20, 10],
      [30, 15],
      [15, 8],
      [25, 12],
    ]);
  });
});

describe("単語", () => {
  it("出す順：730点レベルまでの本編 → Supplement・Column（s02 が先）→ 860点・990点", () => {
    const items = [...level(901, 902, "990点レベル 架空"), ...supp("s01", 2, 6000), ...level(701, 702, "860点レベル 架空"), ...supp("s02", 2, 5000), ...level(401, 402, "730点レベル 架空"), ...level(1, 2, "600点レベル 架空")];
    expect(courseWordOrder(items).map((i) => i.id)).toEqual([
      "kinfre-0001",
      "kinfre-0002",
      "kinfre-0401",
      "kinfre-0402",
      "kinfre-s02-0001",
      "kinfre-s02-0002",
      "kinfre-s01-0001",
      "kinfre-s01-0002",
      "kinfre-0701",
      "kinfre-0702",
      "kinfre-0901",
      "kinfre-0902",
    ]);
  });

  it("1日目は1番から20語。コースの前に解いた語も、順番が来たら「コースで初めて」として出す", () => {
    const w = new World(level(1, 100, "600点レベル 架空"));
    for (let n = 1; n <= 50; n++) w.answer(`kinfre-${String(n).padStart(4, "0")}`, 3, d("2026-12-10")); // 前に解いた
    const p = w.plan(d("2026-12-21"));
    expect(p.day).toBe("study");
    expect(p.dayNo).toBe(1);
    expect(p.words.main.map((i) => i.no)).toEqual(Array.from({ length: 20 }, (_, k) => k + 1));
    expect(p.words.review).toEqual([]); // コースで出していない語は、時期が来ていても復習に出さない
    expect(p.progress.words).toEqual({ done: 0, total: 100 });
  });

  it("今日の分を答えたら、間違えた語だけ最後にもう1回。もう少し進めるは次の10語", () => {
    const w = new World(level(1, 100, "600点レベル 架空"));
    const p = w.plan(d("2026-12-21"));
    w.doAll(p.words.main, d("2026-12-21"), new Set(["kinfre-0003", "kinfre-0007"]));
    const after = w.plan(d("2026-12-21", 9));
    expect(after.words.main).toEqual([]);
    expect(after.words.again.map((i) => i.no)).toEqual([3, 7]);
    expect(after.words.done).toBe(20);
    expect(courseExtraWords({ items: w.items, logs: w.logs, settings: SETTINGS }).map((i) => i.no)).toEqual(Array.from({ length: 10 }, (_, k) => k + 21));
  });

  it("やらなかった日の分は次の日に足さない（終わる日が後ろへずれるだけ）", () => {
    const w = new World(level(1, 100, "600点レベル 架空"));
    w.doAll(w.plan(d("2026-12-21")).words.main, d("2026-12-21"));
    const wed = w.plan(d("2026-12-23")); // 12/22 は休んだ
    expect(wed.words.main.map((i) => i.no)).toEqual(Array.from({ length: 20 }, (_, k) => k + 21));
    expect(wed.words.review.length).toBeLessThanOrEqual(30); // 復習は 20 × 1.5 まで
  });

  it("復習は、コースで出した語のうち時期が来た語を、上限まで", () => {
    const w = new World(level(1, 200, "600点レベル 架空"));
    // 12/21 に 60 語を全部まちがえておく（次の日に時期が来る）
    for (let n = 1; n <= 60; n++) w.answer(`kinfre-${String(n).padStart(4, "0")}`, 1, d("2026-12-21") + n);
    const p = w.plan(d("2026-12-23"));
    expect(p.words.review).toHaveLength(30);
    expect(p.words.main).toHaveLength(20);
  });

  it("日曜は新しい語を出さず、この1週間に間違えた語を総復習（時期が来ていなくても）", () => {
    const w = new World(level(1, 100, "600点レベル 架空"));
    w.doAll(w.plan(d("2026-12-21")).words.main, d("2026-12-21"), new Set(["kinfre-0005"]));
    w.answer("kinfre-0005", 4, d("2026-12-21", 9)); // その日のもう1回で「簡単」→ 時期はずっと先
    const sun = w.plan(d("2026-12-27"));
    expect(sun.day).toBe("rest");
    expect(sun.words.main).toEqual([]);
    expect(sun.words.review.map((i) => i.no)).toContain(5);
    expect(sun.grammar.fresh).toEqual([]);
  });
});

describe("文法", () => {
  it("章の問題を本の順に1日10問。章に入る日は解き方を先に。章が全部終わってから、タイマー模試を1日1セット", () => {
    const w = new World([...chapter("c01", 1, 12), ...chapter("c02", 101, 8), ...mocks(3)]);
    const mon = w.plan(d("2026-12-21"));
    expect(mon.grammar.fresh.map((i) => i.no)).toEqual(Array.from({ length: 10 }, (_, k) => k + 1));
    expect(mon.startsChapter?.key).toBe("c01");
    expect(mon.mocks.left).toBe(0);
    w.doAll(mon.grammar.fresh, d("2026-12-21"));
    const tue = w.plan(d("2026-12-22"));
    expect(tue.grammar.fresh.map((i) => i.no)).toEqual([11, 12, 101, 102, 103, 104, 105, 106, 107, 108]);
    expect(tue.startsChapter?.key).toBe("c02"); // 第1章の残りのあとに第2章へ入る日
    w.doAll(tue.grammar.fresh, d("2026-12-22"));
    const wed = w.plan(d("2026-12-23"));
    expect(wed.grammar.fresh).toEqual([]);
    expect(wed.mocks).toMatchObject({ left: 1, total: 3 });
    expect(wed.mocks.next?.key).toBe("m01");
    expect(courseExtraGrammar({ items: w.items, logs: w.logs, settings: SETTINGS })).toEqual([]); // 章の問題は全部出した
  });

  it("タイマー模試は章が終わったら1日1セット。模試で間違えた問題は、上限に関係なく、その日のうちに解き直す", () => {
    const w = new World([...chapter("c01", 1, 4), ...mocks(2, 30)]);
    w.doAll(w.plan(d("2026-12-21")).grammar.fresh, d("2026-12-21"));
    const tue = w.plan(d("2026-12-22"));
    expect(tue.mocks).toMatchObject({ left: 1, finished: 0, total: 2 });
    expect(tue.mocks.next?.key).toBe("m01");
    // 模試で 15 問まちがえる
    tue.mocks.next!.ids.forEach((id, k) => w.answer(id, k < 15 ? 1 : 3, d("2026-12-22") + k, "exam", { exam: "e1" }));
    const after = w.plan(d("2026-12-22", 9));
    expect(after.mocks).toMatchObject({ left: 0, doneToday: 1, finished: 1 });
    expect(after.grammar.review).toHaveLength(15);
    const set = buildCourseGrammarSet(after.grammar, 10, () => 0.5);
    expect(set.every((q) => q.source === "due")).toBe(true);
  });

  it("1セットは解き直しが先、新しい問題は本の順", () => {
    const w = new World(chapter("c01", 1, 30));
    w.doAll(w.plan(d("2026-12-21")).grammar.fresh, d("2026-12-21"), new Set(["deru1000-0002"]));
    const p = w.plan(d("2026-12-22"));
    expect(p.grammar.review.map((i) => i.no)).toEqual([2]);
    const set = buildCourseGrammarSet(p.grammar, 10, () => 0.5);
    expect(set.map((q) => q.item.no)).toEqual([2, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect(set.map((q) => q.source)).toEqual(["due", ...Array(9).fill("new")]);
  });
});

describe("実力試し", () => {
  const score = (label: string, date: string, kind: MockScore["kind"] = "official"): MockScore => ({ id: label + date, date, kind, label, l: [300, 350], r: [250, 300], updatedAt: 1 });

  it("回の名前は書き方がちがっても同じ回（TEST・T・テスト・空白・全角）", () => {
    expect(new Set(["公式13 TEST2", "公式13 T2", "公式１３テスト2", "公式13　test 2"].map(trialKey)).size).toBe(1);
    expect(trialKey("公式12 TEST1")).not.toBe(trialKey("公式12 TEST2"));
  });

  it("既定は 2/6・3/13・4/17。点を入れたら ✅、前の回が遅れたら、次は1か月あけて後ろへ", () => {
    const rows = trialRows(V025_TRIALS, [], "2026-12-16");
    expect(rows.map((r) => r.date)).toEqual(["2027-02-06", "2027-03-13", "2027-04-17"]);
    expect(nextTrial(rows)?.trial.label).toBe("公式13 TEST2");
    const late = trialRows(V025_TRIALS, [score("公式13 T2", "2027-02-20")], "2026-12-16");
    expect(late.map((r) => [r.date, r.doneOn ?? "", r.shifted])).toEqual([
      ["2027-02-06", "2027-02-20", false],
      ["2027-03-20", "", true],
      ["2027-04-20", "", true],
    ]);
    expect(nextTrial(late)?.trial.label).toBe("公式12 TEST1");
  });

  it("お休みの前の点（11/24 の途中まで）と IP は、終わった印にしない", () => {
    const rows = trialRows(V025_TRIALS, [score("公式12 TEST1", "2026-11-24"), score("公式13 TEST2", "2027-02-06", "ip")], "2026-12-16");
    expect(rows.every((r) => !r.doneOn)).toBe(true);
  });

  it("実力試しの日は、新しい語・問題を出さない", () => {
    const w = new World([...level(1, 100, "600点レベル 架空"), ...chapter("c01", 1, 20)]);
    const p = w.plan(d("2027-02-06"));
    expect(p.day).toBe("trial");
    expect(p.trialToday?.trial.label).toBe("公式13 TEST2");
    expect([p.words.main.length, p.grammar.fresh.length]).toEqual([0, 0]);
    expect(courseDayKind("2027-02-08", p.trials).kind).toBe("study");
  });
});

describe("終わる見込み", () => {
  it("今日の残りを今日に、そのあとは学習日（日曜・実力試しの日を除く）ごとに1日の量ずつ", () => {
    const rows = trialRows(V025_TRIALS, [], "2026-12-16");
    // 12/21（月）に 20、のこり 100 → 火〜土で 100（12/26）
    expect(courseFinish("2026-12-21", { words: 120, grammar: 0, mocks: 0 }, { words: 20, grammar: 0, mocks: 0 }, rows).words).toBe("2026-12-26");
    // 120 なら日曜をとばして 12/28（月）
    expect(courseFinish("2026-12-21", { words: 140, grammar: 0, mocks: 0 }, { words: 20, grammar: 0, mocks: 0 }, rows).words).toBe("2026-12-28");
    // 文法は章のあとに模試を1日1セット
    expect(courseFinish("2026-12-21", { words: 0, grammar: 20, mocks: 2 }, { words: 0, grammar: 10, mocks: 0 }, rows)).toEqual({ grammar: "2026-12-24" });
  });

  it("1か月後は、月の終わりで止める", () => {
    expect([addMonths("2027-01-31", 1), addMonths("2027-02-06", 1), addMonths("2026-12-19", 1)]).toEqual(["2027-02-28", "2027-03-06", "2027-01-19"]);
  });
});
