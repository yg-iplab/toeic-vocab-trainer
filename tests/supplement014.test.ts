// v0.14：Supplement 1〜7 と Column 2 を写真から作り直して入れた。教材の文は使わず、架空の語だけで確かめる
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, TrainerDB, upsertItems, useDatabase } from "../src/data/db";
import { orderOf, parseId, parseKinfreMarkdown, partName } from "../src/data/parseKinfre";
import { suppProgress, deckProgress } from "../src/data/progress";
import { pickActiveRound, startMissedRound, startRound } from "../src/data/rounds";
import { noLabel } from "../src/data/stats";
import { exampleMissesWord, highlightParts } from "../src/lib/itemText";
import { seededRng } from "../src/lib/random";
import { applyReview, makeScheduler } from "../src/srs/scheduler";
import { isSuppScope, pickDistractors, roundItemIds } from "../src/srs/session";
import type { KinfreItem } from "../src/types";
import { fakeItem, fakeItems } from "./helpers";

const NOW = new Date(2026, 11, 3, 9, 0).getTime();

/** 架空の Supplement の語 */
function supp(part: string, no: number, over: Partial<KinfreItem> = {}): KinfreItem {
  return {
    ...fakeItem(no),
    id: `kinfre-${part}-${String(no).padStart(4, "0")}`,
    part,
    no,
    order: orderOf(part, no),
    section: `${partName(part)} 架空の題 / 架空の枠`,
    word: `${part}word${no}`,
    ja: `${part}の意味${no}`,
    pos: [],
    ...over,
  };
}

describe("番号と並び順", () => {
  it("Column 2 の番号を読み、Supplement 2 と 3 のあいだに並べる", () => {
    expect(parseId("kinfre-c02-0005")).toEqual({ part: "c02", no: 5 });
    expect(parseId("kinfre-s07-0150")).toEqual({ part: "s07", no: 150 });
    expect(parseId("kinfre-x02-0005")).toBeNull();
    const s2 = orderOf("s02", 150);
    const c2 = orderOf("c02", 1);
    const s3 = orderOf("s03", 1);
    expect(s2).toBeLessThan(c2);
    expect(c2).toBeLessThan(s3);
    expect(orderOf("main", 1000)).toBeLessThan(orderOf("s01", 1));
  });

  it("Supplement・Column の名前", () => {
    expect(partName("s01")).toBe("Supplement 1");
    expect(partName("c02")).toBe("Column 2");
    expect(partName("main")).toBe("本編");
  });

  it("本の番号が無いときは S1-001 の形、あるときは本の番号を出す", () => {
    expect(noLabel(supp("s03", 7))).toBe("S3-007");
    expect(noLabel(supp("c02", 12))).toBe("C2-012");
    expect(noLabel(supp("s01", 25, { no_label: "S1 選択肢-3" }))).toBe("S1 選択肢-3");
    expect(noLabel(fakeItem(32))).toBe("032");
  });
});

describe("章ファイルの新しい欄（v0.14）", () => {
  const md = [
    "# Supplement 6 架空の題",
    "",
    "- 件数: 2",
    "- 版: 20261203",
    "",
    "## S6-001 fictword",
    "- 番号: kinfre-s06-0001",
    "- 本の番号: S6-001",
    "- 章: Supplement 6 架空の題 / track 17",
    "- 品詞: 動",
    "- 日本語訳: 架空の意味A",
    "- 出題句: fictword the plan",
    "- 出るパート: 1・5",
    "- 例文EN: We fictword the plan.",
    "- 例文JA: 私たちは計画を架空の意味Aする。",
    "- 例文EN2: They fictword it again.",
    "- 例文JA2: 彼らはまたそれを架空の意味Aする。",
    "- 右欄補足: ※ほかの意味：架空の意味B（fictword a ticket）",
    "- 品質: ok",
    "",
    "## C2-001 fictnoun",
    "- 番号: kinfre-c02-0001",
    "- 章: Column 2 架空の題 / 架空の枠 / track 8",
    "- 品詞: ",
    "- 日本語訳: 架空の物",
    "",
  ].join("\n");

  it("本の番号・出題句・例文2・出るパートを読む", () => {
    const { items, skipped } = parseKinfreMarkdown(md);
    expect(skipped).toEqual([]);
    const [a, b] = items;
    expect(a).toMatchObject({
      id: "kinfre-s06-0001",
      part: "s06",
      no: 1,
      no_label: "S6-001",
      prompt_en: "fictword the plan",
      example_en2: "They fictword it again.",
      example_ja2: "彼らはまたそれを架空の意味Aする。",
      appear_parts: ["1", "5"],
      appear_text: "1・5",
      section: "Supplement 6 架空の題",
      track: 17,
      dataVersion: "20261203",
    });
    expect(b).toMatchObject({ id: "kinfre-c02-0001", part: "c02", pos: [], section: "Column 2 架空の題 / 架空の枠", track: 8 });
    expect(b.order).toBe(orderOf("c02", 1));
  });
});

describe("4択の誤答（v0.14）", () => {
  const rng = () => seededRng(7);

  it("同じ見出し語の別の意味は誤答にしない（本編と Supplement で同じ語がある）", () => {
    const item = supp("s05", 1, { word: "Fictword", ja: "架空の意味X" });
    const main = fakeItem(10, { word: "fictword", ja: "まったく別の訳" });
    const pool = [item, main, ...Array.from({ length: 8 }, (_, k) => supp("s05", k + 2))];
    for (let seed = 1; seed <= 20; seed++) {
      const ds = pickDistractors(item, pool, seededRng(seed));
      expect(ds).toHaveLength(3);
      expect(ds.map((d) => d.id)).not.toContain(main.id);
    }
  });

  it("Supplement の語は、同じ Supplement の語を本編より先に誤答にする", () => {
    const item = supp("s03", 1);
    const pool = [item, ...fakeItems(40), ...Array.from({ length: 5 }, (_, k) => supp("s03", k + 2))];
    const ds = pickDistractors(item, pool, rng());
    expect(ds.every((d) => d.part === "s03")).toBe(true);
  });

  it("多義語（出題句つき）は、同じ Supplement の同じ語のほかの意味を2つまでひっかけにする。本編の同じ語は使わない", () => {
    const sense = (no: number, ja: string) => supp("s06", no, { word: "fictword", ja, prompt_en: `fictword phrase${no}`, pos: ["動"] });
    const item = sense(1, "架空の意味A");
    const pool = [
      item,
      sense(2, "架空の意味B"),
      sense(3, "架空の意味C"),
      sense(4, "架空の意味D"),
      fakeItem(10, { word: "fictword", ja: "本編の架空の訳" }),
      ...Array.from({ length: 6 }, (_, k) => supp("s06", 10 + k, { pos: ["動"] })),
    ];
    for (let seed = 1; seed <= 20; seed++) {
      const ds = pickDistractors(item, pool, seededRng(seed));
      expect(ds).toHaveLength(3);
      expect(ds.filter((d) => d.word === "fictword")).toHaveLength(2);
      expect(ds.every((d) => d.part === "s06")).toBe(true);
    }
  });
});

describe("Supplement・Column の周回", () => {
  const items = [...fakeItems(5), supp("s01", 1), supp("s01", 2), supp("c02", 1), supp("s03", 1)];

  it("範囲：Supplement 1つ／すべて（本編は入らない）", () => {
    expect(roundItemIds(items, { kind: "part", part: "s01" }, "seq", seededRng(1))).toEqual(["kinfre-s01-0001", "kinfre-s01-0002"]);
    expect(roundItemIds(items, { kind: "supp" }, "seq", seededRng(1))).toEqual([
      "kinfre-s01-0001",
      "kinfre-s01-0002",
      "kinfre-c02-0001",
      "kinfre-s03-0001",
    ]);
    expect(roundItemIds(items, { kind: "all" }, "seq", seededRng(1))).toHaveLength(5);
    expect(isSuppScope({ kind: "part", part: "s01" })).toBe(true);
    expect(isSuppScope({ kind: "supp" })).toBe(true);
    expect(isSuppScope({ kind: "all" })).toBe(false);
  });

  let n = 0;
  beforeEach(() => {
    useDatabase(new TrainerDB(`supp014-${++n}`));
  });

  it("Supplement の周回を始めても、本編の周回は閉じない（別の枠で進む）", async () => {
    const main = await startRound(items, { kind: "all" }, "本編", "seq", seededRng(1), NOW);
    const sup = await startRound(items, { kind: "supp" }, "Supplement・Column", "seq", seededRng(1), NOW + 1, "kinfre", "supp");
    const rounds = await db.rounds.toArray();
    expect(rounds.find((r) => r.rid === main.rid)?.finishedAt).toBeUndefined();
    expect(sup.lane).toBe("supp");
    expect(sup.no).toBe(1);
    expect(pickActiveRound(rounds, "kinfre")?.rid).toBe(main.rid);
    expect(pickActiveRound(rounds, "kinfre", "supp")?.rid).toBe(sup.rid);

    // Supplement の2周目は、Supplement の1周目だけを閉じる
    const sup2 = await startRound(items, { kind: "part", part: "s01" }, "Supplement 1", "seq", seededRng(1), NOW + 2, "kinfre", "supp");
    const after = await db.rounds.toArray();
    expect(sup2.no).toBe(2);
    expect(after.find((r) => r.rid === sup.rid)?.finishedAt).toBe(NOW + 2);
    expect(after.find((r) => r.rid === main.rid)?.finishedAt).toBeUndefined();

    // ミスだけもう1周も Supplement の枠のまま
    const missed = await startMissedRound(sup2, ["kinfre-s01-0002"], NOW + 3);
    expect(missed.lane).toBe("supp");
    const last = await db.rounds.toArray();
    expect(last.find((r) => r.rid === main.rid)?.finishedAt).toBeUndefined();
  });

  it("本編の周回を始めても、Supplement の周回は閉じない", async () => {
    const sup = await startRound(items, { kind: "supp" }, "Supplement・Column", "seq", seededRng(1), NOW, "kinfre", "supp");
    await startRound(items, { kind: "all" }, "本編", "seq", seededRng(1), NOW + 1);
    const rounds = await db.rounds.toArray();
    expect(rounds.find((r) => r.rid === sup.rid)?.finishedAt).toBeUndefined();
  });
});

describe("Supplement の章ファイルを読み込み直す", () => {
  let n = 0;
  beforeEach(() => {
    useDatabase(new TrainerDB(`supp014-up-${++n}`));
  });

  it("新しいファイルに無い古い Supplement の語を消し、本編とほかの Supplement は残す", async () => {
    const old = [supp("s02", 1), supp("s02", 2), supp("s02", 3), supp("s03", 1), ...fakeItems(3)];
    await upsertItems(old);
    const fresh = [supp("s02", 1, { dataVersion: "20261203" }), supp("s02", 2, { dataVersion: "20261203" })];
    await upsertItems(fresh);
    const ids = (await db.items.toArray()).map((i) => i.id).sort();
    expect(ids).toEqual(["kinfre-0001", "kinfre-0002", "kinfre-0003", "kinfre-s02-0001", "kinfre-s02-0002", "kinfre-s03-0001"]);
  });

  it("同じ番号で見出し語が変わった語だけ、覚え具合を消して新しい語に戻す", async () => {
    const scheduler = makeScheduler(0.9);
    await upsertItems([supp("s02", 1), supp("s02", 2)]);
    await db.cards.bulkPut([
      applyReview(undefined, "kinfre-s02-0001", 3, NOW, scheduler),
      applyReview(undefined, "kinfre-s02-0002", 3, NOW, scheduler),
    ]);
    await upsertItems([
      supp("s02", 1, { dataVersion: "20261203" }), // 同じ語
      supp("s02", 2, { dataVersion: "20261203", word: "otherword" }), // 語が変わった
    ]);
    expect(await db.cards.get("kinfre-s02-0001")).toBeDefined();
    expect(await db.cards.get("kinfre-s02-0002")).toBeUndefined();
  });

  it("版の無い（古い形の）ファイルを読み込んでも、何も消さない", async () => {
    await upsertItems([supp("s02", 1), supp("s02", 2)]);
    await upsertItems([supp("s02", 1)]);
    expect(await db.items.count()).toBe(2);
  });
});

describe("Supplement・Column の進み具合", () => {
  it("本編の％とは別に、Supplement・Column ごとに本の順で数える", () => {
    const scheduler = makeScheduler(0.9);
    const items = [...fakeItems(4), supp("s03", 1), supp("s03", 2), supp("c02", 1), supp("s01", 1)];
    const cards = new Map([["kinfre-s03-0001", applyReview(undefined, "kinfre-s03-0001", 3, NOW, scheduler)]]);
    const p = suppProgress(items, cards, []);
    expect(p.total).toBe(4);
    expect(p.solved).toBe(1);
    expect(p.bands.map((b) => b.key)).toEqual(["s01", "c02", "s03"]);
    expect(p.bands[0].label).toBe("Supplement 1 架空の題");
    expect(deckProgress(items, cards, []).total).toBe(4); // 本編の％は本編の語だけ
  });
});

describe("例文の中の不規則な活用（v0.14）", () => {
  it("原形の見出し語が、例文で不規則な過去形になっていても見つける（太字・⚠ を出さない）", () => {
    expect(exampleMissesWord({ word: "fictfoo", example_en: "Nothing here." })).toBe(true);
    expect(exampleMissesWord({ word: "bring up", example_en: "She brought up a new idea." })).toBe(false);
    expect(highlightParts("She brought up a new idea.", "bring up")).toEqual([
      { text: "She ", hit: false },
      { text: "brought up", hit: true },
      { text: " a new idea.", hit: false },
    ]);
    expect(highlightParts("They held a meeting.", "hold").find((p) => p.hit)?.text).toBe("held");
    // ふつうの活用はこれまでどおり
    expect(highlightParts("We are holding a meeting.", "hold").find((p) => p.hit)?.text).toBe("holding");
  });
});
