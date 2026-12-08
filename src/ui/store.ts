// 画面で使うデータをまとめて読み込む
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FSRS } from "ts-fsrs";
import { db, getMeta, getSettings } from "../data/db";
import { loadMocks } from "../data/mocks";
import { sectionChapterIndex } from "../data/tips";
import { makeScheduler } from "../srs/scheduler";
import type { AudioSeg, CardState, ChapterInfo, Item, MockScore, ReviewLog, Round, Settings, TipsDoc, UserNote } from "../types";
import { DEFAULT_SETTINGS } from "../types";

/** 「聞いた」を押した日を置く meta の名前（バックアップにも入る） */
export const LISTENED_META_KEY = "planListened";

export type StoreData = {
  loaded: boolean;
  items: Item[];
  itemsById: Map<string, Item>;
  chapters: Map<string, ChapterInfo>; // 文法の章・模試セット
  tips: Map<string, TipsDoc>; // 文法の解き方（章ごと・巻頭）
  cards: Map<string, CardState>;
  notes: Map<string, UserNote>;
  logs: ReviewLog[];
  rounds: Round[];
  settings: Settings;
  lastBackupAt?: number;
  audioKeys: Set<string>; // 端末に入っている公式音声（key だけ。音声そのものは鳴らすときに読む）
  audioSegs: Map<string, AudioSeg>; // 単語の音声の「何秒〜何秒」
  mocks: MockScore[]; // 模試・IPの点（消した印のあるものも含む。表示は visibleMocks で）
  listened: string[]; // 今日の学習の「聞いた」を押した日（YYYY-MM-DD）。v0.15〜
  error?: unknown; // データベースを開けなかったとき（「読み込み中…」のまま止めずに理由を出す）
};

const EMPTY: StoreData = {
  loaded: false,
  items: [],
  itemsById: new Map(),
  chapters: new Map(),
  tips: new Map(),
  cards: new Map(),
  notes: new Map(),
  logs: [],
  rounds: [],
  settings: DEFAULT_SETTINGS,
  audioKeys: new Set(),
  audioSegs: new Map(),
  mocks: [],
  listened: [],
};

export type Store = StoreData & {
  reload: () => Promise<void>;
  scheduler: FSRS;
  chapterOfSection: (section: string) => string | undefined; // 分野 → いちばん問題の多い章
};

/** 端末内のデータベースから全部読む */
async function loadAll(): Promise<StoreData> {
  const [items, chapters, tips, cards, notes, logs, rounds, settings, lastBackupAt, audioKeys, audioSegs, mocks, listened] = await Promise.all([
    db.items.orderBy("order").toArray(),
    db.chapters.orderBy("key").toArray(),
    db.tips.toArray(),
    db.cards.toArray(),
    db.notes.toArray(),
    db.logs.orderBy("ts").toArray(),
    db.rounds.toArray(),
    getSettings(),
    getMeta<number | undefined>("lastBackupAt", undefined),
    db.audio.toCollection().primaryKeys(),
    db.audioSegs.toArray(),
    loadMocks(),
    getMeta<string[]>(LISTENED_META_KEY, []),
  ]);
  return {
    loaded: true,
    items,
    itemsById: new Map(items.map((i) => [i.id, i])),
    chapters: new Map(chapters.sort((a, b) => a.order - b.order).map((c) => [c.key, c])),
    tips: new Map(tips.map((t) => [t.key, t])),
    cards: new Map(cards.map((c) => [c.id, c])),
    notes: new Map(notes.map((n) => [n.id, n])),
    logs,
    rounds,
    settings,
    lastBackupAt,
    audioKeys: new Set(audioKeys),
    audioSegs: new Map(audioSegs.map((s) => [s.id, s])),
    mocks,
    listened,
  };
}

export function useStore(): Store {
  const [data, setData] = useState<StoreData>(EMPTY);

  const reload = useCallback(async () => {
    try {
      setData(await loadAll());
    } catch (e) {
      // 開けなかった理由を画面に出す（それまでに読めた分はそのまま）
      setData((d) => ({ ...d, error: e }));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const scheduler = useMemo(() => makeScheduler(data.settings.retention), [data.settings.retention]);
  const chapterOfSection = useMemo(() => sectionChapterIndex(data.items), [data.items]);
  return { ...data, reload, scheduler, chapterOfSection };
}
