// 試験日までのペースと学習時間（v0.11〜）
// - ペース：直近7日に初めて解いた語・問題の数から1日の平均を出し、このままなら いつ全部解き終わるか／試験日に何％か
// - 学習時間：回答と回答のあいだの時間（5分以上あいたら休みとみなして、その回答の秒数だけ）を日ごとに足す。解説を読む時間も入る
import { daysUntil, localDay } from "../lib/date";
import { deckOf, type Deck, type ReviewLog } from "../types";

/** ペースを見る日数 */
export const PACE_DAYS = 7;
/** これ以上あいたら休みとみなす */
export const BREAK_MS = 5 * 60 * 1000;

/** "YYYY-MM-DD" に日数を足す */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return localDay(new Date(y, m - 1, d + n, 12).getTime());
}

/** "YYYY-MM-DD" に月を足す（1/31 の1か月後は 2/28 のように、その月の終わりで止める）。v0.25〜 */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(y, m - 1 + n + 1, 0, 12).getDate();
  return localDay(new Date(y, m - 1 + n, Math.min(d, last), 12).getTime());
}

/** from から to まで何日か（同じ日は0） */
export function dayDiff(from: string, to: string): number {
  const t = (d: string) => {
    const [y, m, dd] = d.split("-").map(Number);
    return new Date(y, m - 1, dd, 12).getTime();
  };
  return Math.round((t(to) - t(from)) / 86400000);
}

export type Pace = {
  total: number;
  perDay: number; // 直近の1日あたりの「初めて解いた数」（小数1桁）
  days: number; // 平均に使った日数（使い始めて7日未満なら、その日数）
  unsolved: number;
  daysLeft: number; // 今日から試験の前日まで（今日を含む）
  finishDay?: string; // このままなら全部解き終わる日（解き終わっていれば undefined）
  atExam: number; // このままなら試験の前日までに解いている数（total まで）
  needPerDay: number; // 試験の前日までに全部解くには1日いくつ
};

/**
 * ペース。logs はその教材の回答だけを渡す
 * solved・total は deckProgress と同じ数（解いた・全体）
 */
export function deckPace(logs: ReviewLog[], solved: number, total: number, now: number, examDate: string): Pace {
  const today = localDay(now);
  const since = addDays(today, -(PACE_DAYS - 1));
  const firstDay = new Map<string, string>();
  let earliest: string | undefined;
  for (const l of logs.slice().sort((a, b) => a.ts - b.ts)) {
    if (!firstDay.has(l.id)) firstDay.set(l.id, l.day);
    if (!earliest || l.day < earliest) earliest = l.day;
  }
  const recent = [...firstDay.values()].filter((d) => d >= since && d <= today).length;
  // 使い始めて7日たっていなければ、使い始めた日からの日数で割る
  const startDay = earliest && earliest > since ? earliest : since;
  const days = earliest ? Math.max(1, dayDiff(startDay, today) + 1) : PACE_DAYS;
  const perDay = Math.round((recent / days) * 10) / 10;
  const unsolved = Math.max(0, total - solved);
  const daysLeft = Math.max(0, daysUntil(examDate, now));
  const out: Pace = {
    total,
    perDay,
    days,
    unsolved,
    daysLeft,
    atExam: Math.min(total, Math.round(solved + perDay * daysLeft)),
    needPerDay: daysLeft > 0 ? Math.ceil(unsolved / daysLeft) : unsolved,
  };
  if (unsolved > 0 && perDay > 0) out.finishDay = addDays(today, Math.ceil(unsolved / perDay) - 1);
  return out;
}

export type DayTime = { day: string; kinfre: number; deru1000: number };

/** 日ごとの学習時間（ミリ秒。教材ごと） */
export function studyTimeByDay(logs: ReviewLog[]): Map<string, DayTime> {
  const out = new Map<string, DayTime>();
  let prev: ReviewLog | undefined;
  for (const l of logs.slice().sort((a, b) => a.ts - b.ts)) {
    const gap = prev && prev.day === l.day ? l.ts - prev.ts : Infinity;
    const add = gap <= BREAK_MS ? gap : Math.min(l.ms, BREAK_MS);
    const t = out.get(l.day) ?? { day: l.day, kinfre: 0, deru1000: 0 };
    t[deckOf(l.id) as Deck] += add;
    out.set(l.day, t);
    prev = l;
  }
  return out;
}

export function dayTotal(t?: DayTime): number {
  return t ? t.kinfre + t.deru1000 : 0;
}

/** 今日・直近7日・全部の学習時間 */
export function studyTimeSummary(logs: ReviewLog[], now: number): { today: number; week: number; all: number; days: DayTime[] } {
  const by = studyTimeByDay(logs);
  const today = localDay(now);
  const days: DayTime[] = [];
  for (let k = PACE_DAYS - 1; k >= 0; k--) {
    const d = addDays(today, -k);
    days.push(by.get(d) ?? { day: d, kinfre: 0, deru1000: 0 });
  }
  let all = 0;
  for (const t of by.values()) all += dayTotal(t);
  return { today: dayTotal(by.get(today)), week: days.reduce((s, t) => s + dayTotal(t), 0), all, days };
}

/** "42分" / "1時間05分" */
export function formatDuration(ms: number): string {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${min}分`;
  return `${Math.floor(min / 60)}時間${String(min % 60).padStart(2, "0")}分`;
}
