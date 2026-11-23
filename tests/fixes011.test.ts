// v0.11 の小さな直し（点検 AUDIT_2026-11 の見送り分）。架空のデータだけで確かめる
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { buildBackup, parseBackup, restoreBackup } from "../src/data/backup";
import { db, getSettings, saveSettings, TrainerDB, useDatabase } from "../src/data/db";
import { recordAnswer } from "../src/data/record";
import { pickEnglishVoice } from "../src/lib/speech";
import { makeScheduler } from "../src/srs/scheduler";
import { DEFAULT_SETTINGS } from "../src/types";
import { fakeItem } from "./helpers";

const voice = (name: string, lang = "en-US", localService = true) => ({ name, lang, localService });

describe("A3 合成音声の声", () => {
  it("遊びの声（効果音のような声）は使わず、聞き取りやすい米国英語の声を選ぶ", () => {
    const v = pickEnglishVoice([voice("Albert"), voice("Bad News"), voice("Zarvox"), voice("Daniel", "en-GB"), voice("Samantha")]);
    expect(v?.name).toBe("Samantha");
  });

  it("同じ名前なら高音質版を先に。好きな名前が無ければ端末の中の米国英語の声", () => {
    expect(pickEnglishVoice([voice("Ava"), voice("Ava (Premium)")])?.name).toBe("Ava (Premium)");
    expect(pickEnglishVoice([voice("Bells"), voice("Someone", "en-US", false), voice("Other", "en_US", true)])?.name).toBe("Other");
  });

  it("米国英語が無ければ、ほかの英語の声。遊びの声しか無ければ使わない", () => {
    expect(pickEnglishVoice([voice("Daniel", "en-GB"), voice("Kyoko", "ja-JP")])?.name).toBe("Daniel");
    expect(pickEnglishVoice([voice("Whisper"), voice("Kyoko", "ja-JP")])).toBeUndefined();
  });
});

let n = 0;
const T0 = new Date(2026, 10, 23, 9, 0).getTime();

describe("S13・S14 バックアップから戻す", () => {
  beforeEach(async () => {
    useDatabase(new TrainerDB(`fix011-${++n}`));
    await recordAnswer(
      { id: fakeItem(1).id, mode: "daily", format: "mc", correct: true, ms: 1000, unsure: false, rating: 3, retry: false, now: T0 },
      makeScheduler(0.9),
    );
  });

  it("壊れた行があれば、何行目かを伝えて戻さない", async () => {
    const b = await buildBackup(T0);
    const json = JSON.parse(JSON.stringify(b));
    json.logs[0].rating = 7;
    expect(() => parseBackup(JSON.stringify(json))).toThrow("「logs」の1行目が壊れています");
    const json2 = JSON.parse(JSON.stringify(b));
    json2.cards.push({ id: "kinfre-0009" });
    expect(() => parseBackup(JSON.stringify(json2))).toThrow("「cards」の2行目が壊れています");
    expect(parseBackup(JSON.stringify(b)).logs).toHaveLength(1); // 正しいバックアップは読める
  });

  it("設定はいまのままにも、バックアップの時点にも戻せる", async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, newPerDay: 10 });
    const old = parseBackup(JSON.stringify(await buildBackup(T0)));
    await saveSettings({ ...DEFAULT_SETTINGS, newPerDay: 30 });

    await restoreBackup(old, { keepSettings: true });
    expect((await getSettings()).newPerDay).toBe(30);
    expect(await db.logs.count()).toBe(1);

    await restoreBackup(old);
    expect((await getSettings()).newPerDay).toBe(10);
  });
});
