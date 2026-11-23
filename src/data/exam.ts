// Part 5 タイマー模試（v0.11〜）
// 文法の模試セットを、本番のように1問ごとの正誤を出さずに時間を計って解き、最後にまとめて答え合わせする
// 回答は1問ずつ今までどおり記録する（mode "exam"・同じ回に同じ exam の印）。回の結果は回答の記録から計算するので、別の保存場所は持たない
import { isMockChapter, part5Question } from "../srs/session";
import type { ChapterInfo, DeruItem, Item, Question, ReviewLog } from "../types";

/** 1問あたりの時間（30問で10分。Part 5 の練習でよく使う目安） */
export const EXAM_SEC_PER_QUESTION = 20;

export function examLimitMs(questions: number): number {
  return questions * EXAM_SEC_PER_QUESTION * 1000;
}

export type MockSet = { key: string; label: string; ids: string[] };

/** 模試セットの一覧（章ファイルの順） */
export function mockSets(items: Item[], chapters: Map<string, ChapterInfo>): MockSet[] {
  const byKey = new Map<string, DeruItem[]>();
  for (const i of items) {
    if (i.deck !== "deru1000" || !isMockChapter(i.chapter)) continue;
    byKey.set(i.chapter, [...(byKey.get(i.chapter) ?? []), i]);
  }
  return [...byKey.entries()]
    .map(([key, list]) => ({
      key,
      label: chapters.get(key)?.label ?? key,
      ids: list.sort((a, b) => a.order - b.order).map((i) => i.id),
      order: chapters.get(key)?.order ?? 999,
    }))
    .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key))
    .map(({ order: _o, ...s }) => s);
}

/** タイマー模試の問題（本の順のまま） */
export function buildExamSet(set: MockSet, itemsById: Map<string, Item>): Question[] {
  return set.ids
    .map((id) => itemsById.get(id))
    .filter((i): i is DeruItem => i?.deck === "deru1000")
    .map((i) => part5Question(i, "round"));
}

export function newExamId(now: number): string {
  return `exam-${now.toString(36)}`;
}

export type ExamRun = {
  id: string;
  setKey: string;
  total: number; // セットの問題数
  startedAt: number; // 最初の回答の時刻
  answered: number;
  correct: number;
  usedMs: number; // 回答にかかった時間の合計（正誤を出さないので、ほぼ解いていた時間）
  limitMs: number;
  inTime: number; // 制限時間の中で答えた問題の数
  inTimeCorrect: number; // そのうち正解
};

/** 回答の記録から、タイマー模試の回ごとの結果を作る（新しい順） */
export function examRuns(logs: ReviewLog[], items: Item[]): ExamRun[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const setSize = new Map<string, number>();
  for (const i of items) if (i.deck === "deru1000" && isMockChapter(i.chapter)) setSize.set(i.chapter, (setSize.get(i.chapter) ?? 0) + 1);
  const groups = new Map<string, ReviewLog[]>();
  for (const l of logs) {
    if (l.mode !== "exam" || !l.exam || l.retry) continue;
    groups.set(l.exam, [...(groups.get(l.exam) ?? []), l]);
  }
  const runs: ExamRun[] = [];
  for (const [id, list] of groups) {
    list.sort((a, b) => a.ts - b.ts);
    const first = byId.get(list[0].id);
    const setKey = first?.deck === "deru1000" ? first.chapter : "?";
    const total = setSize.get(setKey) ?? list.length;
    const limitMs = examLimitMs(total);
    let used = 0;
    let inTime = 0;
    let inTimeCorrect = 0;
    for (const l of list) {
      used += l.ms;
      if (used <= limitMs) {
        inTime++;
        if (l.correct) inTimeCorrect++;
      }
    }
    runs.push({
      id,
      setKey,
      total,
      startedAt: list[0].ts,
      answered: list.length,
      correct: list.filter((l) => l.correct).length,
      usedMs: used,
      limitMs,
      inTime,
      inTimeCorrect,
    });
  }
  return runs.sort((a, b) => b.startedAt - a.startedAt);
}

/** "9分40秒" */
export function formatMinSec(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m === 0) return `${s}秒`;
  return s === 0 ? `${m}分` : `${m}分${String(s).padStart(2, "0")}秒`;
}

/** "9:32"（タイマーの表示） */
export function formatClock(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

/** 30問中の正答数に直す（答えていない問題は×として数える） */
export function per30(correct: number, total: number): number {
  return total > 0 ? Math.round((correct / total) * 30) : 0;
}
