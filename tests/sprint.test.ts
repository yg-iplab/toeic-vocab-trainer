// v0.26〜 インプットの集中期間（srs/course.ts の周）。架空の教材と記録だけで確かめる
import { describe, expect, it } from "vitest";
import { migrateSettings } from "../src/data/db";
import { localDay } from "../src/lib/date";
import { buildCoursePlan, cycleEnd, sprintQuota, studyDaysUntil, trialRows, walkCycles, type CoursePlan } from "../src/srs/course";
import { applyReview, makeScheduler } from "../src/srs/scheduler";
import { DEFAULT_SETTINGS, DEFAULT_TRIALS, V025_TRIALS, type CardState, type ChapterInfo, type Item, type Rating, type ReviewLog } from "../src/types";
import { fakeDeruItem, fakeItem } from "./helpers";

const scheduler = makeScheduler(0.9);
const d = (day: string, hour = 8) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`).getTime();
const GOAL = "2027-02-27";
const SETTINGS = { courseStart: "2026-12-26", coursePause: "2026-12-16", trials: DEFAULT_TRIALS, inputGoal: GOAL };
const level = (from: number, to: number, section: string) => Array.from({ length: to - from + 1 }, (_, k) => fakeItem(from + k, { section }));
const chapter = (key: string, from: number, n: number) => Array.from({ length: n }, (_, k) => fakeDeruItem(from + k, { chapter: key, section: "テスト分野X" }));
const mocks = (sets: number, size = 3) =>
  Array.from({ length: sets * size }, (_, k) => fakeDeruItem(900 + k, { chapter: `m${String(Math.floor(k / size) + 1).padStart(2, "0")}`, section: "テスト分野X" }));
const ids = (list: Item[]) => list.map((i) => i.id);

class World {
  cards = new Map<string, CardState>();
  logs: ReviewLog[] = [];
  chapters = new Map<string, ChapterInfo>();
  constructor(public items: Item[]) {
    for (const i of items)
      if (i.deck === "deru1000")
        this.chapters.set(i.chapter, { key: i.chapter, deck: "deru1000", label: `架空${i.chapter}`, order: Number(i.chapter.slice(1)) + (i.chapter[0] === "m" ? 100 : 0), tips: [] });
  }
  answer(id: string, rating: Rating, now: number) {
    this.cards.set(id, applyReview(this.cards.get(id), id, rating, now, scheduler));
    this.logs.push({ id, ts: now, day: localDay(now), mode: "daily", format: "flip", correct: rating > 1, ms: 5000, unsure: false, rating, retry: false });
  }
  /** 今日の分（新しい語・復習・文法）を全部答える。rate で判定を決める */
  doDay(p: CoursePlan, now: number, rate: (i: Item) => Rating = () => 3) {
    [...p.words.review, ...p.words.main, ...p.grammar.review, ...p.grammar.fresh].forEach((i, k) => this.answer(i.id, rate(i), now + k * 1000));
  }
  plan(now: number, settings = SETTINGS): CoursePlan {
    return buildCoursePlan({ items: this.items, cards: this.cards, logs: this.logs, chapters: this.chapters, mocks: [], settings, now, scheduler });
  }
}

describe("周の数え方", () => {
  const order = level(1, 5, "600点レベル 架空");
  const log = (id: string, day: string, rating: Rating, ts: number): ReviewLog => ({ id, ts, day, mode: "daily", format: "flip", correct: rating > 1, ms: 1, unsure: false, rating, retry: false });

  it("1周目は全部。全部答えた時点で、×と「難しい」だけが2周目。2周目を全部覚えたらインプット完了", () => {
    const L = [log("kinfre-0001", "2026-12-26", 3, 1), log("kinfre-0002", "2026-12-26", 1, 2), log("kinfre-0003", "2026-12-26", 2, 3), log("kinfre-0004", "2026-12-28", 3, 4)];
    const w1 = walkCycles(order, L, "2026-12-28");
    expect([w1.no, ids(w1.left)]).toEqual([1, ["kinfre-0005"]]);
    expect([w1.startNo, w1.startLeft, w1.introducedToday]).toEqual([1, 2, 1]); // 今朝は残り2（0004・0005）

    const L2 = [...L, log("kinfre-0005", "2026-12-28", 3, 5)];
    const w2 = walkCycles(order, L2, "2026-12-28");
    expect([w2.no, ids(w2.target)]).toEqual([2, ["kinfre-0002", "kinfre-0003"]]);
    expect(w2.ended).toEqual([{ no: 1, size: 5, day: "2026-12-28" }]);

    const L3 = [...L2, log("kinfre-0002", "2026-12-29", 3, 6), log("kinfre-0003", "2026-12-29", 4, 7)];
    const w3 = walkCycles(order, L3, "2026-12-30");
    expect([w3.complete, w3.left.length, w3.startLeft]).toEqual([true, 0, 0]);
  });

  it("周のあいだに一度でも×か「難しい」だったものは、あとの復習で正解していても次の周に入る", () => {
    const L = [
      log("kinfre-0001", "2026-12-26", 1, 1),
      log("kinfre-0001", "2026-12-28", 3, 2), // 復習で正解
      ...["kinfre-0002", "kinfre-0003", "kinfre-0004", "kinfre-0005"].map((id, k) => log(id, "2026-12-28", 3, 3 + k)),
    ];
    const w = walkCycles(order, L, "2026-12-29");
    expect([w.no, ids(w.target)]).toEqual([2, ["kinfre-0001"]]);
  });

  it("周の目標日は目標日の21日前・7日前・当日。過ぎたら次の目標日", () => {
    expect([1, 2, 3, 4].map((n) => cycleEnd(n, "2026-12-26", GOAL))).toEqual(["2027-02-06", "2027-02-20", GOAL, GOAL]);
    expect(cycleEnd(1, "2027-02-08", GOAL)).toBe("2027-02-20");
    expect(cycleEnd(2, "2027-02-22", GOAL)).toBe(GOAL);
  });

  it("学習日は日曜と実力試しの日を除く（12/26〜2/13 は43日）", () => {
    const rows = trialRows(DEFAULT_TRIALS, [], "2026-12-16");
    expect(studyDaysUntil("2026-12-26", "2027-02-13", rows)).toBe(43);
    const old = trialRows(V025_TRIALS, [], "2026-12-16"); // 2/6 に実力試しがあれば1日へる
    expect(studyDaysUntil("2026-12-26", "2027-02-13", old)).toBe(42);
  });

  it("1日の量は 残り ÷ 学習日 の切り上げ。下限と上限がある", () => {
    const cap = { min: 10, max: 80 };
    expect([sprintQuota(1776, 43, cap), sprintQuota(100, 43, cap), sprintQuota(4, 43, cap), sprintQuota(5000, 43, cap), sprintQuota(0, 43, cap)]).toEqual([42, 10, 4, 80, 0]);
  });
});

describe("集中期間の今日の学習", () => {
  it("12/26：単語は 990点レベルを除いて本の順に、残り ÷ 2/6 までの学習日（37日）。文法も同じ。タイマー模試は出さない", () => {
    const w = new World([...level(1, 430, "600点レベル 架空"), ...level(901, 950, "990点レベル 架空"), ...chapter("c01", 1, 172), ...mocks(2)]);
    const p = w.plan(d("2026-12-26"));
    expect(p.sprint?.words).toMatchObject({ no: 1, done: 0, total: 430, end: "2027-02-06", quota: 12, days: 37 });
    expect(p.words.main.map((i) => i.no)).toEqual(Array.from({ length: 12 }, (_, k) => k + 1));
    expect(p.sprint?.grammar).toMatchObject({ total: 172, quota: 5 });
    expect(p.mocks.left).toBe(0);
    expect(p.startsChapter?.key).toBe("c01");
    expect(ids(p.extra.words)).toEqual(Array.from({ length: 10 }, (_, k) => `kinfre-${String(k + 13).padStart(4, "0")}`));
  });

  it("やらなかった日の分は、残りの学習日に割り振る（1日の量が増える）", () => {
    const w = new World(level(1, 860, "600点レベル 架空"));
    const first = w.plan(d("2026-12-26")).sprint!.words.quota; // 860 ÷ 37 → 24
    const later = w.plan(d("2027-01-20")).sprint!.words.quota; // 1/20〜2/6 は16学習日 → 54
    expect([first, later]).toEqual([24, 54]);
  });

  it("今日の分を終えると、間違えた語だけ最後にもう1回。1周目が終わったら、次の日から覚えていない語だけの2周目", () => {
    const w = new World(level(1, 30, "600点レベル 架空"));
    const settings = { ...SETTINGS, inputGoal: "2027-01-23" }; // 1周目の目標 1/2（12/26〜1/2 は7学習日）→ 30 ÷ 7 は下限の 10
    let p = w.plan(d("2026-12-26"), settings);
    expect(p.sprint?.words.quota).toBe(10);
    const hard = new Set(["kinfre-0002", "kinfre-0013", "kinfre-0025"]);
    w.doDay(p, d("2026-12-26"), (i) => (hard.has(i.id) ? 2 : 3));
    for (const day of ["2026-12-28", "2026-12-29"]) w.doDay(w.plan(d(day), settings), d(day), (i) => (hard.has(i.id) ? 2 : 3));
    p = w.plan(d("2026-12-30"), settings);
    expect(p.sprint?.words).toMatchObject({ no: 2, total: 3, done: 0, ended: [{ no: 1, size: 30, day: "2026-12-29" }] });
    expect(ids(p.words.main)).toEqual(["kinfre-0002", "kinfre-0013", "kinfre-0025"]);
    expect(p.words.review.some((i) => hard.has(i.id))).toBe(false); // 周で出す語は復習に重ねない
    w.doDay(p, d("2026-12-30"));
    expect(w.plan(d("2026-12-31"), settings).sprint?.words.complete).toBe(true);
  });

  it("日曜は新しいものを出さず総復習。目標日を過ぎたら前のコース（990点レベル・タイマー模試）に戻る", () => {
    const w = new World([...level(1, 20, "600点レベル 架空"), ...level(901, 905, "990点レベル 架空"), ...chapter("c01", 1, 10), ...mocks(1)]);
    const sun = w.plan(d("2026-12-27"));
    expect([sun.day, sun.words.main.length, sun.grammar.fresh.length]).toEqual(["rest", 0, 0]);
    for (const i of w.items.filter((i) => i.deck === "kinfre" ? i.no <= 20 : i.chapter === "c01")) w.answer(i.id, 3, d("2027-01-05"));
    const after = w.plan(d("2027-03-01"));
    expect(after.sprint).toBeUndefined();
    expect(after.words.main.map((i) => i.no)).toEqual([901, 902, 903, 904, 905]);
    expect(after.mocks.left).toBe(1);
  });

  it("目標日を空にすると v0.25 のコース（期間ごとの決まった量）", () => {
    const w = new World(level(1, 100, "600点レベル 架空"));
    const p = w.plan(d("2026-12-26"), { ...SETTINGS, inputGoal: "" });
    expect(p.sprint).toBeUndefined();
    expect(p.words.main).toHaveLength(20);
  });
});

describe("保存した設定の移し方", () => {
  it("v0.25 の既定のままの日付だけ新しい既定へ。自分で変えた日付と、新しい版の設定はそのまま", () => {
    const old = { ...DEFAULT_SETTINGS, courseStart: "2026-12-21", trials: V025_TRIALS, settingsRev: undefined };
    const m = migrateSettings(old, 0);
    expect([m.courseStart, m.trials, m.settingsRev, m.inputGoal]).toEqual(["2026-12-26", DEFAULT_TRIALS, 26, GOAL]);
    const mine = migrateSettings({ ...old, courseStart: "2026-12-23", trials: [{ label: "公式13 TEST2", date: "2027-02-07" }] }, 0);
    expect([mine.courseStart, mine.trials[0].date]).toEqual(["2026-12-23", "2027-02-07"]);
    expect(migrateSettings({ ...DEFAULT_SETTINGS, courseStart: "2026-12-21" }, 26).courseStart).toBe("2026-12-21");
  });
});
