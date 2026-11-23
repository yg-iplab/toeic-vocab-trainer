// 試験日までのペースと学習時間（v0.11）。架空のデータだけで確かめる
import { describe, expect, it } from "vitest";
import { addDays, BREAK_MS, dayDiff, deckPace, formatDuration, studyTimeByDay, studyTimeSummary } from "../src/data/pace";
import { localDay } from "../src/lib/date";
import type { ReviewLog } from "../src/types";

const MIN = 60_000;
const at = (day: string, h: number, m = 0) => {
  const [y, mo, d] = day.split("-").map(Number);
  return new Date(y, mo - 1, d, h, m).getTime();
};

function log(id: string, ts: number, ms = 3000, over: Partial<ReviewLog> = {}): ReviewLog {
  return { id, ts, day: localDay(ts), mode: "daily", format: "mc", correct: true, ms, unsure: false, rating: 3, retry: false, ...over };
}
const w = (n: number) => `kinfre-${String(n).padStart(4, "0")}`;
const g = (n: number) => `deru1000-${String(n).padStart(4, "0")}`;

describe("日付", () => {
  it("日数の足し算と差", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-11-23", -6)).toBe("2026-11-17");
    expect(dayDiff("2026-11-23", "2026-12-19")).toBe(26);
  });
});

describe("試験日までのペース", () => {
  const now = at("2026-11-23", 20);

  it("直近7日に初めて解いた数の平均から、全部解き終わる日を出す", () => {
    const logs: ReviewLog[] = [];
    // 11/17〜11/23 の7日で、毎日50語ずつ初めて解く（同じ語の2回目は数えない）
    for (let k = 0; k < 7; k++) {
      const day = addDays("2026-11-17", k);
      for (let i = 0; i < 50; i++) logs.push(log(w(k * 50 + i + 1), at(day, 9) + i * 1000));
      logs.push(log(w(1), at(day, 21))); // 2回目
    }
    const p = deckPace(logs, 350, 1000, now, "2026-12-19");
    expect(p.perDay).toBe(50);
    expect(p.days).toBe(7);
    expect(p.unsolved).toBe(650);
    expect(p.daysLeft).toBe(26);
    expect(p.finishDay).toBe("2026-12-05"); // 650÷50＝13日（今日を含む）
    expect(p.needPerDay).toBe(25);
  });

  it("使い始めて7日たっていなければ、使い始めた日からの日数で割る", () => {
    const logs = [log(w(1), at("2026-11-22", 9)), log(w(2), at("2026-11-22", 9, 1)), log(w(3), at("2026-11-23", 9))];
    const p = deckPace(logs, 3, 10, now, "2026-12-19");
    expect(p.days).toBe(2);
    expect(p.perDay).toBe(1.5);
  });

  it("7日より前に解いた語は平均に入れない。間に合わないときは試験の前日までの数と、必要な1日の数", () => {
    const logs = [log(w(1), at("2026-11-01", 9)), log(w(2), at("2026-11-20", 9)), log(w(3), at("2026-11-21", 9))];
    const p = deckPace(logs, 3, 100, now, "2026-12-19");
    expect(p.days).toBe(7);
    expect(p.perDay).toBe(0.3); // 2語÷7日
    expect(p.atExam).toBe(11); // 3＋0.3×26＝10.8
    expect(p.needPerDay).toBe(4); // 97÷26
  });

  it("全部解いていれば、終わる日は無し", () => {
    const p = deckPace([log(w(1), at("2026-11-23", 9))], 10, 10, now, "2026-12-19");
    expect(p.unsolved).toBe(0);
    expect(p.finishDay).toBeUndefined();
  });
});

describe("学習時間", () => {
  it("回答と回答のあいだの時間を足す。5分以上あいたら、その回答の秒数だけ", () => {
    const t0 = at("2026-11-23", 9);
    const logs = [
      log(w(1), t0, 4000), // 最初の1問：4秒
      log(w(2), t0 + 1 * MIN), // ＋1分
      log(g(1), t0 + 3 * MIN, 25_000), // ＋2分（文法）
      log(w(3), t0 + 60 * MIN, 5000), // 57分あいた → 休み：5秒だけ
      log(w(4), t0 + 60 * MIN + 30_000), // ＋30秒
    ];
    const t = studyTimeByDay(logs).get("2026-11-23")!;
    expect(t.kinfre).toBe(4000 + MIN + 5000 + 30_000);
    expect(t.deru1000).toBe(2 * MIN);
  });

  it("日をまたいだら前の日の回答とはつなげない。休みの前の回答の秒数も5分まで", () => {
    const logs = [log(w(1), at("2026-11-22", 23, 59)), log(w(2), at("2026-11-23", 0, 1), 9 * MIN)];
    const by = studyTimeByDay(logs);
    expect(by.get("2026-11-23")!.kinfre).toBe(BREAK_MS);
  });

  it("今日・直近7日・これまで", () => {
    const logs = [log(w(1), at("2026-11-23", 9), 60_000), log(w(2), at("2026-11-20", 9), 120_000), log(w(3), at("2026-11-01", 9), 180_000)];
    const s = studyTimeSummary(logs, at("2026-11-23", 20));
    expect(s.today).toBe(60_000);
    expect(s.week).toBe(180_000);
    expect(s.all).toBe(360_000);
    expect(s.days.map((d) => d.day)).toEqual(["2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23"]);
    expect(formatDuration(42 * MIN)).toBe("42分");
    expect(formatDuration(65 * MIN)).toBe("1時間05分");
  });
});
