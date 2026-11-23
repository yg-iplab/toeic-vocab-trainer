// 教材の進み具合（％）と、いまの実力の目安（v0.10）。架空のデータだけで確かめる
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { buildBackup, parseBackup, restoreBackup } from "../src/data/backup";
import { TrainerDB, useDatabase } from "../src/data/db";
import { applyMerge, backupRecords, localRecords, mergeRecords } from "../src/data/merge";
import {
  deleteMock,
  latestFullOfficial,
  loadMocks,
  mergeMocks,
  parseRange,
  rangeText,
  saveMock,
  totalRange,
  validSectionScore,
  visibleMocks,
} from "../src/data/mocks";
import { deckProgress, levelName, part5Estimate, pct, vocabLevel } from "../src/data/progress";
import { resetRecords } from "../src/data/reset";
import { applyReview, makeScheduler } from "../src/srs/scheduler";
import type { CardState, DeruItem, KinfreItem, MockScore, ReviewLog } from "../src/types";
import { fakeDeruItem, fakeItem } from "./helpers";

const scheduler = makeScheduler(0.9);
const T0 = new Date(2026, 10, 17, 9, 0).getTime();
const DAY = 86400_000;

function log(id: string, ts: number, correct: boolean, over: Partial<ReviewLog> = {}): ReviewLog {
  return {
    id,
    ts,
    day: "2026-11-17",
    mode: "daily",
    format: id.startsWith("deru") ? "part5" : "mc",
    correct,
    ms: 1500,
    unsure: false,
    rating: correct ? 3 : 1,
    retry: false,
    ...over,
  };
}

/** 回答の記録から、復習の予定（cards）を作る（記録するときと同じ計算） */
function cardsOf(logs: ReviewLog[]): Map<string, CardState> {
  const m = new Map<string, CardState>();
  for (const l of logs.slice().sort((a, b) => a.ts - b.ts)) m.set(l.id, applyReview(m.get(l.id), l.id, l.rating, l.ts, scheduler));
  return m;
}

/** 架空の単語40語：1〜20 が「600点レベル テスト」、21〜30 が「730点レベル テスト」、31〜40 が「860点レベル テスト」。ほかに Supplement 5語 */
function kinfreSet(): KinfreItem[] {
  const main = Array.from({ length: 40 }, (_, k) => {
    const no = k + 1;
    const section = no <= 20 ? "600点レベル テスト" : no <= 30 ? "730点レベル テスト" : "860点レベル テスト";
    return fakeItem(no, { section });
  });
  const sup = Array.from({ length: 5 }, (_, k) =>
    fakeItem(k + 1, { id: `kinfre-s01-${String(k + 1).padStart(4, "0")}`, part: "s01", section: "テスト補足", order: 1000 + k }),
  );
  return [...main, ...sup];
}

describe("教材の進み具合", () => {
  it("単語は本編だけを数え、レベルごとに 解いた・いま解ける・定着 を出す", () => {
    const items = kinfreSet();
    const logs: ReviewLog[] = [];
    // 600点：20語すべて解いて、18語○（2語×）
    for (let no = 1; no <= 20; no++) logs.push(log(fakeItem(no).id, T0 + no, no > 2));
    // 730点：5語だけ解いて全部○
    for (let no = 21; no <= 25; no++) logs.push(log(fakeItem(no).id, T0 + no, true));
    // Supplement を解いても本編の数には入らない
    logs.push(log("kinfre-s01-0001", T0 + 100, true));
    const p = deckProgress(items, cardsOf(logs), logs);
    expect(p.total).toBe(40);
    expect(p.solved).toBe(25);
    expect(p.correct).toBe(23);
    expect(p.bands.map((b) => [b.label, b.total, b.solved, b.correct])).toEqual([
      ["600点レベル", 20, 20, 18],
      ["730点レベル", 10, 5, 5],
      ["860点レベル", 10, 0, 0],
    ]);
    expect(pct(p.solved, p.total)).toBe(63);
  });

  it("いま解けるは最後の回答（その場のもう一度は除く）で決める", () => {
    const items = kinfreSet();
    const id = fakeItem(1).id;
    const logs = [
      log(id, T0, false),
      log(id, T0 + 60_000, true, { retry: true }), // セット内のもう一度で○ → 数えない
    ];
    const p = deckProgress(items, cardsOf(logs), logs);
    expect(p.solved).toBe(1);
    expect(p.correct).toBe(0);
    const later = [...logs, log(id, T0 + DAY, true)];
    expect(deckProgress(items, cardsOf(later), later).correct).toBe(1);
  });

  it("定着は、間隔をあけて何度か○にした語だけ（アプリの「覚えた」）", () => {
    const items = kinfreSet();
    const id = fakeItem(1).id;
    const once = [log(id, T0, true)];
    expect(deckProgress(items, cardsOf(once), once).known).toBe(0);
    // 1日後・6日後・20日後に○ → 次の復習まで3週間以上もつ見込み
    const many = [log(id, T0, true), log(id, T0 + DAY, true), log(id, T0 + 6 * DAY, true), log(id, T0 + 20 * DAY, true)];
    const p = deckProgress(items, cardsOf(many), many);
    expect(p.known).toBe(1);
    expect(p.bands[0].known).toBe(1);
  });

  it("文法は「章の問題」→「文法模試」の2つに分ける", () => {
    const items: DeruItem[] = Array.from({ length: 40 }, (_, k) => fakeDeruItem(k + 1)); // 1〜30 は章、31〜40 は模試
    const logs = [log(fakeDeruItem(1).id, T0, true), log(fakeDeruItem(35).id, T0 + 1, false)];
    const p = deckProgress(items, cardsOf(logs), logs);
    expect(p.bands.map((b) => [b.label, b.total, b.solved, b.correct])).toEqual([
      ["章の問題", 30, 1, 1],
      ["文法模試", 10, 1, 0],
    ]);
  });

  it("レベルの名前は分野の名前の「◯点」から。無ければ分野の名前のまま", () => {
    expect(levelName("730点レベル 何かの語")).toBe("730点レベル");
    expect(levelName("テストA")).toBe("テストA");
  });
});

describe("単語のレベル（いま解ける割合が8割以上のレベル）", () => {
  it("下のレベルから続けて8割以上のところまで。次のレベルまであと何語かも出す", () => {
    const items = kinfreSet();
    const logs: ReviewLog[] = [];
    for (let no = 1; no <= 20; no++) logs.push(log(fakeItem(no).id, T0 + no, no > 3)); // 600点 17/20＝85%
    for (let no = 21; no <= 30; no++) logs.push(log(fakeItem(no).id, T0 + no, no <= 26)); // 730点 6/10＝60%
    for (let no = 31; no <= 40; no++) logs.push(log(fakeItem(no).id, T0 + no, true)); // 860点 10/10（730が未達なので数えない）
    const v = vocabLevel(deckProgress(items, cardsOf(logs), logs));
    expect(v.reached?.label).toBe("600点レベル");
    expect(v.next?.label).toBe("730点レベル");
    expect(v.nextShort).toBe(2); // 10語の8割＝8語。いま6語
  });

  it("いちばん下のレベルが8割に届かなければ、届いたレベルは無し", () => {
    const items = kinfreSet();
    const logs = [log(fakeItem(1).id, T0, true)];
    const v = vocabLevel(deckProgress(items, cardsOf(logs), logs));
    expect(v.reached).toBeUndefined();
    expect(v.next?.label).toBe("600点レベル");
    expect(v.nextShort).toBe(15);
  });

  it("全部のレベルが8割以上なら、次は無し", () => {
    const items = kinfreSet();
    const logs = Array.from({ length: 40 }, (_, k) => log(fakeItem(k + 1).id, T0 + k, true));
    const v = vocabLevel(deckProgress(items, cardsOf(logs), logs));
    expect(v.reached?.label).toBe("860点レベル");
    expect(v.next).toBeUndefined();
  });
});

describe("Part 5 の目安（初めて解いたときの正答率 → 30問中）", () => {
  /** 架空の文法：1〜60 は章（c01）、61〜180 は模試（m01〜m04） */
  const items: DeruItem[] = Array.from({ length: 180 }, (_, k) => {
    const no = k + 1;
    return fakeDeruItem(no, { chapter: no <= 60 ? "c01" : `m0${Math.ceil((no - 60) / 30)}` });
  });
  const id = (no: number) => fakeDeruItem(no).id;

  it("初めて解いた問題が30問に満たなければ、まだ出さない", () => {
    const logs = Array.from({ length: 29 }, (_, k) => log(id(k + 1), T0 + k, true));
    const e = part5Estimate(items, logs);
    expect(e.basis).toBe("none");
    expect(e.totalFirst).toBe(29);
    expect(e.reached).toBeUndefined();
  });

  it("章の問題だけなら、章の問題の全部で見る。2回目からの○は数えない", () => {
    const logs: ReviewLog[] = [];
    for (let no = 1; no <= 40; no++) logs.push(log(id(no), T0 + no, no <= 30)); // 初回 30/40＝75%
    for (let no = 31; no <= 40; no++) logs.push(log(id(no), T0 + DAY + no, true)); // 2回目の○は入れない
    const e = part5Estimate(items, logs);
    expect(e.basis).toBe("chapter");
    expect(e.answered).toBe(40);
    expect(e.correct).toBe(30);
    expect(e.per30).toBe(23); // 22.5 → 23
    expect(e.reached).toEqual({ score: 700, correct: 22 });
    expect(e.next).toEqual({ score: 800, correct: 25, gap: 2 });
  });

  it("模試セットを初めて30問以上解いたら、模試セットの新しい90問で見る", () => {
    const logs: ReviewLog[] = [];
    for (let no = 1; no <= 60; no++) logs.push(log(id(no), T0 + no, false)); // 章は全部×（模試があれば使わない）
    // 模試4セット（120問）：最初のセットは全部×、あとの3セットは各27/30
    for (let no = 61; no <= 180; no++) {
      const inSet = (no - 61) % 30;
      logs.push(log(id(no), T0 + DAY + no, no > 90 && inSet >= 3));
    }
    const e = part5Estimate(items, logs);
    expect(e.basis).toBe("mock");
    expect(e.answered).toBe(90);
    expect(e.correct).toBe(81);
    expect(e.per30).toBe(27);
    expect(e.reached).toEqual({ score: 860, correct: 27 });
    expect(e.next).toEqual({ score: 900, correct: 28, gap: 1 });
  });

  it("その場のもう一度は初回に数えない", () => {
    const logs: ReviewLog[] = [];
    for (let no = 1; no <= 30; no++) {
      logs.push(log(id(no), T0 + no * 10, false));
      logs.push(log(id(no), T0 + no * 10 + 1, true, { retry: true }));
    }
    const e = part5Estimate(items, logs);
    expect(e.correct).toBe(0);
    expect(e.reached).toBeUndefined();
    expect(e.next).toEqual({ score: 650, correct: 21, gap: 21 });
  });
});

const mock = (over: Partial<MockScore>): MockScore => ({
  id: "m1",
  date: "2026-11-23",
  kind: "official",
  label: "架空の模試1",
  l: [330, 390],
  r: [300, 360],
  updatedAt: T0,
  ...over,
});

describe("模試・IPの点", () => {
  it("点は5〜495・5点きざみ。範囲は下限・上限から（片方だけなら幅なし）", () => {
    expect(validSectionScore(495)).toBe(true);
    expect(validSectionScore(500)).toBe(false);
    expect(validSectionScore(333)).toBe(false);
    expect(parseRange("", "")).toBeUndefined();
    expect(parseRange("330", "390")).toEqual([330, 390]);
    expect(parseRange("350", "")).toEqual([350, 350]);
    expect(parseRange("390", "330")).toBe("error");
    expect(parseRange("abc", "")).toBe("error");
    expect(rangeText([350, 350])).toBe("350");
    expect(rangeText([330, 390])).toBe("330–390");
  });

  it("合計の範囲は L と R の両方があるときだけ", () => {
    expect(totalRange(mock({}))).toEqual([630, 750]);
    expect(totalRange(mock({ l: undefined }))).toBeUndefined();
  });

  it("合計の目安は、いちばん新しい「公式問題集を L・R とも通した回」。消した回・Rだけの回・IP は使わない", () => {
    const list = [
      mock({ id: "a", date: "2026-11-23" }),
      mock({ id: "b", date: "2026-11-29", l: [380, 420], r: [350, 400] }),
      mock({ id: "c", date: "2026-12-12", l: undefined, r: [380, 420] }),
      mock({ id: "d", date: "2026-12-13", kind: "ip", l: [400, 400], r: [370, 370] }),
      mock({ id: "e", date: "2026-12-06", deletedAt: T0 }),
    ];
    expect(latestFullOfficial(list)?.id).toBe("b");
    expect(visibleMocks(list).map((m) => m.id)).toEqual(["d", "c", "b", "a"]);
  });

  it("2台の端末を合わせると、同じ点はあとで直した方（消した印を含む）が残る", () => {
    const local = [mock({ id: "a" }), mock({ id: "b", updatedAt: T0 + 5 })];
    const incoming = [mock({ id: "a", deletedAt: T0 + 9, updatedAt: T0 + 9 }), mock({ id: "b", label: "古い名前", updatedAt: T0 + 1 }), mock({ id: "c" })];
    const m = mergeMocks(local, incoming);
    expect(m.added).toBe(2);
    expect(new Map(m.mocks.map((x) => [x.id, x])).get("a")?.deletedAt).toBe(T0 + 9);
    expect(m.mocks.find((x) => x.id === "b")?.label).toBe("架空の模試1");
    expect(m.mocks.map((x) => x.id).sort()).toEqual(["a", "b", "c"]);
  });
});

let n = 0;
describe("模試の点の保存（バックアップ・合わせる・やり直す）", () => {
  beforeEach(() => {
    useDatabase(new TrainerDB(`progress-${++n}`));
  });

  it("足す・直す・消すができ、消した点は消した印で残る", async () => {
    await saveMock(mock({ id: "a" }));
    await saveMock(mock({ id: "b", date: "2026-11-29" }));
    await saveMock(mock({ id: "a", label: "直した名前", updatedAt: T0 + 1 }));
    await deleteMock("b", T0 + 2);
    const list = await loadMocks();
    expect(list).toHaveLength(2);
    expect(visibleMocks(list).map((m) => m.label)).toEqual(["直した名前"]);
    expect(list.find((m) => m.id === "b")?.deletedAt).toBe(T0 + 2);
  });

  it("バックアップに入り、戻すと戻る", async () => {
    await saveMock(mock({ id: "a" }));
    const b = parseBackup(JSON.stringify(await buildBackup(T0)));
    useDatabase(new TrainerDB(`progress-${++n}`));
    await restoreBackup(b);
    expect((await loadMocks()).map((m) => m.id)).toEqual(["a"]);
  });

  it("ほかの端末のバックアップと合わせると、両方の点がそろう", async () => {
    await saveMock(mock({ id: "a" }));
    const other = parseBackup(JSON.stringify(await buildBackup(T0)));
    useDatabase(new TrainerDB(`progress-${++n}`));
    await saveMock(mock({ id: "b", date: "2026-11-29" }));
    const m = mergeRecords(await localRecords(), backupRecords(other), scheduler);
    expect(m.summary.addedMocks).toBe(1);
    await applyMerge(m);
    expect((await loadMocks()).map((x) => x.id).sort()).toEqual(["a", "b"]);
  });

  it("模試の点が無い古いバックアップと合わせても、この端末の点は消えない", async () => {
    const old = parseBackup(JSON.stringify(await buildBackup(T0))); // 点なし
    await saveMock(mock({ id: "a" }));
    const m = mergeRecords(await localRecords(), backupRecords(old), scheduler);
    expect(m.summary.addedMocks).toBe(0);
    await applyMerge(m);
    expect((await loadMocks()).map((x) => x.id)).toEqual(["a"]);
  });

  it("「学習記録をやり直す」では模試の点は消えない", async () => {
    await saveMock(mock({ id: "a" }));
    await resetRecords(["kinfre", "deru1000"], T0);
    expect((await loadMocks()).map((x) => x.id)).toEqual(["a"]);
  });
});
