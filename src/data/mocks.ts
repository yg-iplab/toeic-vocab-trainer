// 模試・IPの点（v0.10〜）。自分で入れた点を meta に置く（バックアップ・ほかの端末と合わせる、にも入る）
// 合計点の目安はここから出す。アプリの回答の記録から合計点は作らない（IIBC は換算表を公開していないため）
import type { MockKind, MockScore } from "../types";
import { getMeta, setMeta } from "./db";

export const MOCK_META_KEY = "mockScores";

export const MOCK_KIND_LABEL: Record<MockKind, string> = {
  official: "公式問題集",
  ip: "IPテスト",
  other: "そのほかの模試",
};

/** 1セクションの点として入れられるか（5〜495点・5点きざみ） */
export function validSectionScore(n: number): boolean {
  return Number.isInteger(n) && n >= 5 && n <= 495 && n % 5 === 0;
}

/**
 * 入力欄の「下限」「上限」から範囲を作る
 * - 両方空 → undefined（そのセクションは解いていない）
 * - 片方だけ → その点だけ（IP など幅の無い点）
 * - 点として正しくない・下限が上限より大きい → "error"
 */
export function parseRange(minText: string, maxText: string): [number, number] | undefined | "error" {
  const a = minText.trim();
  const b = maxText.trim();
  if (!a && !b) return undefined;
  const lo = Number(a || b);
  const hi = Number(b || a);
  if (!validSectionScore(lo) || !validSectionScore(hi) || lo > hi) return "error";
  return [lo, hi];
}

/** 範囲の書き方（幅が無ければ1つの数） */
export function rangeText(r?: [number, number]): string {
  if (!r) return "—";
  return r[0] === r[1] ? String(r[0]) : `${r[0]}–${r[1]}`;
}

/** L と R の両方があるときの合計の範囲 */
export function totalRange(m: Pick<MockScore, "l" | "r">): [number, number] | undefined {
  if (!m.l || !m.r) return undefined;
  return [m.l[0] + m.r[0], m.l[1] + m.r[1]];
}

/** 表示する点（消したものを除き、新しい日付から） */
export function visibleMocks(list: MockScore[]): MockScore[] {
  return list.filter((m) => m.deletedAt === undefined).sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);
}

/** いちばん新しい、公式問題集を L・R とも通した回（合計の目安に使う） */
export function latestFullOfficial(list: MockScore[]): MockScore | undefined {
  return visibleMocks(list).find((m) => m.kind === "official" && m.l && m.r);
}

/** 目標の点（合計の目安の下に「あと何点」を出す。目標が変わったらここを変える） */
export const GOAL_SCORE = 800;

/**
 * 2台の端末の点を合わせる。同じ id は、あとで直した方（updatedAt が新しい方）を残す。消した印も直したうちに入る
 * 戻り値の added は、この端末に無かった点・直した点の数
 */
export function mergeMocks(local: MockScore[], incoming: MockScore[]): { mocks: MockScore[]; added: number } {
  const byId = new Map(local.map((m) => [m.id, m]));
  let added = 0;
  for (const m of incoming) {
    const mine = byId.get(m.id);
    if (!mine || m.updatedAt > mine.updatedAt) {
      if (!mine || JSON.stringify(mine) !== JSON.stringify(m)) added++;
      byId.set(m.id, m);
    }
  }
  return { mocks: [...byId.values()], added };
}

export async function loadMocks(): Promise<MockScore[]> {
  const v = await getMeta<unknown>(MOCK_META_KEY, []);
  return Array.isArray(v) ? (v as MockScore[]) : [];
}

export function newMockId(now: number): string {
  return `mock-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** 点を足す・直す（同じ id は置き換え） */
export async function saveMock(m: MockScore): Promise<void> {
  const list = (await loadMocks()).filter((x) => x.id !== m.id);
  await setMeta(MOCK_META_KEY, [...list, m]);
}

/** 点を消す（消した印を付ける。ほかの端末と合わせたときに戻ってこないように） */
export async function deleteMock(id: string, now = Date.now()): Promise<void> {
  const list = await loadMocks();
  await setMeta(
    MOCK_META_KEY,
    list.map((m) => (m.id === id ? { ...m, deletedAt: now, updatedAt: now } : m)),
  );
}
