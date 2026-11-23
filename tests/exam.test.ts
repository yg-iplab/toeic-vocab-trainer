// Part 5 タイマー模試（v0.11）。架空のデータだけで確かめる
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, TrainerDB, useDatabase } from "../src/data/db";
import { buildExamSet, examLimitMs, examRuns, formatClock, formatMinSec, mockSets, per30 } from "../src/data/exam";
import { part5Estimate } from "../src/data/progress";
import { recordAnswer } from "../src/data/record";
import { newIntroducedOn } from "../src/data/stats";
import { makeScheduler } from "../src/srs/scheduler";
import type { ChapterInfo, DeruItem, ReviewLog } from "../src/types";
import { fakeDeruItem } from "./helpers";

const T0 = new Date(2026, 10, 28, 9, 0).getTime();

/** 架空の文法：1〜10 は章 c01、11〜40 は模試 m01、41〜70 は模試 m02（並び順は m02 を先に置いて、章ファイルの順で並べ直すかを見る） */
const items: DeruItem[] = Array.from({ length: 70 }, (_, k) => {
  const no = k + 1;
  return fakeDeruItem(no, { chapter: no <= 10 ? "c01" : no <= 40 ? "m01" : "m02" });
});
const chapters = new Map<string, ChapterInfo>([
  ["c01", { key: "c01", deck: "deru1000", label: "第1章 テスト", order: 1, tips: [] }],
  ["m01", { key: "m01", deck: "deru1000", label: "テスト模試 1", order: 101, tips: [] }],
  ["m02", { key: "m02", deck: "deru1000", label: "テスト模試 2", order: 102, tips: [] }],
]);

function examLog(no: number, ts: number, correct: boolean, ms: number, exam = "exam-a", over: Partial<ReviewLog> = {}): ReviewLog {
  return {
    id: fakeDeruItem(no).id,
    ts,
    day: "2026-11-28",
    mode: "exam",
    format: "part5",
    correct,
    ms,
    unsure: false,
    rating: correct ? 3 : 1,
    retry: false,
    exam,
    ...over,
  };
}

describe("タイマー模試のセットと問題", () => {
  it("模試セットだけを、章ファイルの順で。問題は本の順のまま", () => {
    const sets = mockSets([...items].reverse(), chapters);
    expect(sets.map((s) => [s.key, s.label, s.ids.length])).toEqual([
      ["m01", "テスト模試 1", 30],
      ["m02", "テスト模試 2", 30],
    ]);
    const qs = buildExamSet(sets[0], new Map(items.map((i) => [i.id, i])));
    expect(qs.map((q) => q.item.no)).toEqual(Array.from({ length: 30 }, (_, k) => k + 11));
    expect(qs[0].choices).toHaveLength(4);
    expect(qs[0].retry).toBe(false);
  });

  it("30問で10分（1問20秒）", () => {
    expect(examLimitMs(30)).toBe(600_000);
    expect(formatClock(570_000)).toBe("9:30");
    expect(formatClock(400)).toBe("0:01");
    expect(formatMinSec(580_000)).toBe("9分40秒");
    expect(formatMinSec(9_000)).toBe("9秒");
    expect(formatMinSec(600_000)).toBe("10分");
    expect(formatMinSec(100_000)).toBe("1分40秒");
    expect(per30(24, 30)).toBe(24);
    expect(per30(10, 20)).toBe(15);
  });
});

describe("回答の記録から、回ごとの結果を作る", () => {
  it("同じ回の回答をまとめ、時間内に解けた数を数える", () => {
    const logs: ReviewLog[] = [];
    // 30問を1問22秒で解く（合計11分）。正解は奇数番だけ
    for (let k = 0; k < 30; k++) logs.push(examLog(11 + k, T0 + k * 22_000, k % 2 === 0, 22_000));
    const [r] = examRuns(logs, items);
    expect(r.setKey).toBe("m01");
    expect(r.total).toBe(30);
    expect(r.answered).toBe(30);
    expect(r.correct).toBe(15);
    expect(r.usedMs).toBe(660_000);
    expect(r.inTime).toBe(27); // 22秒×27＝594秒 ≤ 600秒
    expect(r.inTimeCorrect).toBe(14);
  });

  it("回ごとに分け、新しい回から。ほかの出し方の回答と、その場のもう一度は入れない", () => {
    const logs: ReviewLog[] = [
      examLog(11, T0, true, 10_000, "exam-a"),
      examLog(41, T0 + 86400_000, false, 10_000, "exam-b"),
      examLog(42, T0 + 86400_000 + 1, true, 10_000, "exam-b"),
      { ...examLog(12, T0 + 5, true, 1000), mode: "round", exam: undefined },
      examLog(11, T0 + 6, true, 1000, "exam-a", { retry: true }),
    ];
    const runs = examRuns(logs, items);
    expect(runs.map((r) => [r.id, r.setKey, r.answered, r.correct])).toEqual([
      ["exam-b", "m02", 2, 1],
      ["exam-a", "m01", 1, 1],
    ]);
  });

  it("タイマー模試で初めて解いた問題は「今日の新しい問題」に数えないが、Part 5 の目安には入る", () => {
    const logs: ReviewLog[] = [];
    for (let k = 0; k < 30; k++) logs.push(examLog(11 + k, T0 + k * 1000, k < 24, 15_000));
    expect(newIntroducedOn(logs, "2026-11-28")).toBe(0);
    const e = part5Estimate(items, logs);
    expect(e.basis).toBe("mock");
    expect(e.per30).toBe(24);
  });
});

let n = 0;
describe("記録", () => {
  beforeEach(() => useDatabase(new TrainerDB(`exam-${++n}`)));

  it("回答にタイマー模試の印が付き、復習の予定も今までどおり更新される", async () => {
    const scheduler = makeScheduler(0.9);
    const id = fakeDeruItem(11).id;
    const card = await recordAnswer(
      { id, mode: "exam", format: "part5", correct: false, ms: 18_000, unsure: false, rating: 1, retry: false, now: T0, exam: "exam-x" },
      scheduler,
    );
    const [log] = await db.logs.toArray();
    expect(log.mode).toBe("exam");
    expect(log.exam).toBe("exam-x");
    expect(card.status).toBe("missed");
    expect((await db.cards.get(id))?.miss_count).toBe(1);
  });

  it("ほかの出し方の回答には印を付けない（バックアップの形を変えない）", async () => {
    const scheduler = makeScheduler(0.9);
    await recordAnswer(
      { id: fakeDeruItem(1).id, mode: "daily", format: "part5", correct: true, ms: 9000, unsure: false, rating: 3, retry: false, now: T0 },
      scheduler,
    );
    const [log] = await db.logs.toArray();
    expect("exam" in log).toBe(false);
  });
});
