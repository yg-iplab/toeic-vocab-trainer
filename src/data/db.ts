// 端末内データベース（IndexedDB）。Dexie は IndexedDB を使いやすくする道具
import Dexie, { type Table } from "dexie";
import type { AudioRow, AudioSeg, CardState, ChapterInfo, Item, ReviewLog, Round, Settings, TipsDoc, UserNote } from "../types";
import { DEFAULT_SETTINGS, DEFAULT_TRIALS, SETTINGS_REV, V025_TRIALS, type Trial } from "../types";
import { mergeChapters } from "./parseDeru";

export type MetaRow = { key: string; value: unknown };

/** DB の名前は変えない（変えると、これまでの記録が見えなくなる） */
export const DB_NAME = "kinfre-trainer";

export class TrainerDB extends Dexie {
  items!: Table<Item, string>;
  cards!: Table<CardState, string>;
  logs!: Table<ReviewLog, number>;
  notes!: Table<UserNote, string>;
  rounds!: Table<Round, number>;
  meta!: Table<MetaRow, string>;
  chapters!: Table<ChapterInfo, string>;
  tips!: Table<TipsDoc, string>;
  audio!: Table<AudioRow, string>;
  audioSegs!: Table<AudioSeg, string>;

  constructor(name = DB_NAME) {
    super(name);
    // 版1（Phase 1・単語だけ）
    this.version(1).stores({
      items: "id, order, section, part",
      cards: "id, due, status, miss_count",
      logs: "++seq, id, ts, day, round",
      notes: "id",
      rounds: "++rid, no, finishedAt",
      meta: "key",
    });
    // 版2（Phase 2・文法を追加）。記録（cards・logs・notes）はそのまま引き継ぐ
    this.version(2)
      .stores({
        items: "id, deck, order, section, part",
        rounds: "++rid, deck, no, finishedAt",
        chapters: "key, deck",
      })
      .upgrade(async (tx) => {
        await tx
          .table("items")
          .toCollection()
          .modify((i: Partial<Item>) => {
            if (!i.deck) i.deck = "kinfre";
          });
        await tx
          .table("rounds")
          .toCollection()
          .modify((r: Partial<Round>) => {
            if (!r.deck) r.deck = "kinfre";
          });
      });
    // 版3（Phase 2b・文法の解き方の全文を章ごとに）。表を1つ足すだけで、版2までの表には触らない
    this.version(3).stores({
      tips: "key",
    });
    // 版4（公式音声）。音声の表と時間の表を足すだけで、版3までの表には触らない。バックアップには入れない
    this.version(4).stores({
      audio: "key, deck",
      audioSegs: "id, key",
    });
  }
}

export let db = new TrainerDB();

/** テスト用に別名のDBへ切り替える */
export function useDatabase(next: TrainerDB) {
  db = next;
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key);
  return row === undefined ? fallback : (row.value as T);
}

export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value });
}

export async function getSettings(): Promise<Settings> {
  const saved = await getMeta<Partial<Settings>>("settings", {});
  return migrateSettings({ ...DEFAULT_SETTINGS, ...saved }, saved.settingsRev ?? 0);
}

const sameTrials = (a: Trial[], b: Trial[]) => a.length === b.length && a.every((t, k) => t.label === b[k].label && t.date === b[k].date);

/**
 * 保存した設定が古い版のとき、古い既定のままの日付だけを新しい既定へ移す（自分で変えた日付はそのまま）。
 * v0.26（2026-12-22）：コースの開始日 12/21 → 12/26、実力試し 2/6・3/13・4/17 → 3/6・4/10・5/15
 */
export function migrateSettings(s: Settings, rev: number): Settings {
  if (rev >= SETTINGS_REV) return s;
  const out = { ...s, settingsRev: SETTINGS_REV };
  if (rev < 26) {
    if (out.courseStart === "2026-12-21") out.courseStart = DEFAULT_SETTINGS.courseStart;
    if (sameTrials(out.trials, V025_TRIALS)) out.trials = DEFAULT_TRIALS;
  }
  return out;
}

export async function saveSettings(s: Settings) {
  await setMeta("settings", s);
}

/** 教材を取り込む。学習記録（cards・logs・notes）には触らない（v0.14〜 Supplement で見出し語が変わった番号の cards だけは消す） */
export async function upsertItems(items: Item[], chapters: ChapterInfo[] = []) {
  await db.transaction("rw", db.items, db.cards, db.chapters, db.meta, async () => {
    // v0.14〜 Supplement・Column の章ファイルは1本で1つの Supplement 全部。読み込んだ Supplement は、新しいファイルに無い古い語を消す
    // （2026-12-03 に写真から作り直したとき、番号の振り方が変わったため。本編は track ごとの分割ファイルなので消さない）
    // 同じ番号で見出し語が変わった語は、前の語の覚え具合（cards）を消して新しい語として出す。解いた記録（logs）とメモ（notes）は残す
    const parts = new Set(items.filter((i) => i.deck === "kinfre" && i.part !== "main" && i.dataVersion).map((i) => (i as { part: string }).part));
    if (parts.size) {
      const incoming = new Map(items.map((i) => [i.id, i]));
      const old = (await db.items.toArray()).filter((i) => i.deck === "kinfre" && parts.has(i.part));
      const stale = old.filter((i) => !incoming.has(i.id)).map((i) => i.id);
      if (stale.length) await db.items.bulkDelete(stale);
      const changed = old
        .filter((i) => {
          const n = incoming.get(i.id);
          return i.deck === "kinfre" && n?.deck === "kinfre" && n.word.trim() !== i.word.trim();
        })
        .map((i) => i.id);
      if (changed.length) await db.cards.bulkDelete(changed);
    }
    await db.items.bulkPut(items);
    if (chapters.length) {
      // 分割ファイルを別々に読み込んでも、章の要点が消えないようにまとめる
      const prev = await db.chapters.bulkGet(chapters.map((c) => c.key));
      await db.chapters.bulkPut(mergeChapters(prev.filter((c) => c !== undefined), chapters));
    }
    await setMeta("itemsImportedAt", Date.now());
  });
}

/** 文法の解き方を取り込む（同じ章は新しいファイルで置き換える）。学習記録には触らない */
export async function upsertTips(docs: TipsDoc[]) {
  await db.tips.bulkPut(docs);
}
