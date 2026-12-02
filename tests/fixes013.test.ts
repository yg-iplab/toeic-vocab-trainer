// v0.13：章ファイルの版（古い章ファイルを読み込んだ端末に知らせる）と、品詞の札。教材の文は使わず、架空の文だけで確かめる
import { describe, expect, it } from "vitest";
import { KINFRE_DATA_VERSION, latestKinfreVersion, posLabel, staleKinfreCount, versionLabel } from "../src/data/dataVersion";
import { parseKinfreMarkdown } from "../src/data/parseKinfre";

const entry = (n: number) => [
  `## ${String(n).padStart(3, "0")} fictword${n}`,
  `- 番号: kinfre-${String(n).padStart(4, "0")}`,
  "- 章: テスト用レベル / track 1",
  "- 品詞: 前 / 形",
  `- 日本語訳: 架空の意味${n}／架空の形${n}`,
  "",
];

describe("章ファイルの版", () => {
  it("ファイルの頭の「- 版:」を、そのファイルの語に付ける", () => {
    const md = ["# テスト用レベル / 01_test_track01", "", "- 件数: 2", "- 版: 20261202", "", ...entry(1), ...entry(2)].join("\n");
    const { items } = parseKinfreMarkdown(md);
    expect(items.map((i) => i.dataVersion)).toEqual(["20261202", "20261202"]);
    expect(staleKinfreCount(items)).toBe(0);
    expect(latestKinfreVersion(items)).toBe("20261202");
  });

  it("版の無い（古い）章ファイルの語を数える", () => {
    const { items } = parseKinfreMarkdown(["# テスト用レベル", "", ...entry(1), ...entry(2)].join("\n"));
    expect(items.every((i) => i.dataVersion === undefined)).toBe(true);
    expect(staleKinfreCount(items)).toBe(2);
    expect(latestKinfreVersion(items)).toBeUndefined();
  });

  it("前の版の語は古い扱い、今の版より新しい語は古い扱いにしない", () => {
    const old = parseKinfreMarkdown(["- 版: 20261201", ...entry(1)].join("\n")).items;
    const next = parseKinfreMarkdown(["- 版: 20991231", ...entry(2)].join("\n")).items;
    expect(staleKinfreCount([...old, ...next])).toBe(1);
  });

  it("語の中の「版」という行は、ファイルの版にしない", () => {
    const md = ["# テスト", ...entry(1).slice(0, 5), "- 版: 20991231", ""].join("\n");
    expect(parseKinfreMarkdown(md).items[0].dataVersion).toBeUndefined();
  });

  it("版の見せ方", () => {
    expect(versionLabel("20261202")).toBe("2026-12-02");
    expect(KINFRE_DATA_VERSION).toMatch(/^\d{8}$/);
  });
});

describe("品詞の札", () => {
  it("本のアイコンの1字を品詞の名前にする", () => {
    expect(["名", "動", "形", "副", "前", "接"].map(posLabel)).toEqual(["名詞", "動詞", "形容詞", "副詞", "前置詞", "接続詞"]);
  });

  it("知らない字はそのまま", () => {
    expect(posLabel("熟")).toBe("熟");
  });
});

describe("最初のタップで音声を使える状態にする（iPhone）", () => {
  it("最初のタップで1回だけ、無音の読み上げをする", async () => {
    const { unlockAudioOnFirstTap } = await import("../src/lib/speech");
    const spoken: string[] = [];
    const g = globalThis as unknown as { window?: unknown; document?: unknown; SpeechSynthesisUtterance?: unknown };
    const listeners = new Map<string, Set<() => void>>();
    const doc = {
      addEventListener: (t: string, f: () => void) => (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(f),
      removeEventListener: (t: string, f: () => void) => listeners.get(t)?.delete(f),
    };
    const fire = (t: string) => [...(listeners.get(t) ?? [])].forEach((f) => f());
    const saved = { window: g.window, document: g.document, U: g.SpeechSynthesisUtterance };
    g.document = doc;
    g.window = { speechSynthesis: { speak: (u: { text: string }) => spoken.push(u.text), cancel() {} } };
    g.SpeechSynthesisUtterance = class {
      volume = 1;
      constructor(public text: string) {}
    };
    try {
      unlockAudioOnFirstTap();
      fire("click");
      fire("click");
      fire("touchend");
      expect(spoken).toEqual([""]);
    } finally {
      g.window = saved.window;
      g.document = saved.document;
      g.SpeechSynthesisUtterance = saved.U;
    }
  });
});
