// v0.15：試験日までの計画で出す「今日の学習」を、実際の画面で確かめる（教材の文は使わず、架空の語と問題だけ）
import { expect, test, type Page } from "@playwright/test";

const LETTERS = "ABCD";
const answerOf = (n: number) => LETTERS[n % 4];
const file = (name: string, lines: string[]) => ({ name, mimeType: "text/markdown", buffer: Buffer.from(lines.join("\n"), "utf-8") });

function words(level: string, from: number, to: number): string[] {
  const out = [`# ${level} / test`, "", "- 版: 20261202", ""];
  for (let n = from; n <= to; n++) {
    out.push(`## ${n} word${n}`, `- 番号: kinfre-${String(n).padStart(4, "0")}`, `- 章: ${level} / track 1`, "- 品詞: 名", `- 日本語訳: 意味${n}`, "");
  }
  return out;
}

function supplement(part: string, n: number): string[] {
  const out = [`# 架空の Supplement ${part} / ${part}_test`, "", "- 版: 20261203", ""];
  for (let k = 1; k <= n; k++) {
    out.push(`## ${part}-${k} ${part}word${k}`, `- 番号: kinfre-${part}-${String(k).padStart(4, "0")}`, `- 章: 架空の Supplement ${part}`, "- 品詞: 名", `- 日本語訳: ${part}の意味${k}`, "");
  }
  return out;
}

function grammar(heading: string, from: number, to: number): string[] {
  const out = [`# ${heading}`, "", "- 出典: テスト用の架空データ", "", "---"];
  for (let n = from; n <= to; n++) {
    const no = String(n).padStart(4, "0");
    out.push(
      `## ${no}`,
      `- id: deru1000-${no}`,
      "- section: テスト分野X",
      `- block: 練習（ローカル${n - from + 1}）`,
      `- stem: Q${n} The fictional ------- is here.`,
      "- choices:",
      ...["alpha", "beta", "gamma", "delta"].map((w, k) => `  - (${LETTERS[k]}) ${w}${n}`),
      `- answer: ${answerOf(n)}`,
      `- explanation: 架空の解説${n}`,
      `- translation: 架空の訳${n}`,
      "- quality: ok",
      "---",
    );
  }
  return out;
}

const FILES = [
  file("01_test.md", words("600点レベル 架空", 1, 20)),
  file("03_test.md", words("730点レベル 架空", 401, 410)),
  file("04_test.md", words("860点レベル 架空", 701, 710)),
  file("s01_test.md", supplement("s01", 18)),
  file("01_testA_1.md", grammar("第1章 テスト用の章A", 1, 12)),
  file("08_testmock_1.md", grammar("テスト模試 セット1", 13, 15)),
  file("08_testmock_2.md", grammar("テスト模試 セット2", 16, 18)),
];

/** 端末の日付から n 日後（YYYY-MM-DD） */
function dayAfter(n: number): string {
  const d = new Date(Date.now() + n * 86400000);
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(d);
}

async function setExamDate(page: Page, days: number) {
  await page.getByRole("button", { name: "設定", exact: true }).click();
  // v0.25〜 基礎固めコースのお休み・コースの日付に当たると試験日までの計画が出ないので、このテストではコースを切る
  const course = page.getByLabel("基礎固めコースで「今日の学習」を組む");
  if (await course.isChecked()) await course.click();
  await page.getByLabel("試験日", { exact: true }).fill(dayAfter(days));
  await page.getByRole("button", { name: "ホーム", exact: true }).click();
}

test("試験日までの計画：単語・タイマー模試・文法の復習・聞く を1枚で進め、前日はミスだけになる", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await page.goto("./");
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page.locator("label", { hasText: "教材データを読み込む" }).locator("input[type=file]").setInputFiles(FILES);
  await expect(page.getByText("58語を読み込みました")).toBeVisible();
  await setExamDate(page, 7); // 新しい語を進める日は6日：Supplement 18÷6＝3、本編（600・730。v0.18〜 860 は出さない）30÷6＝5、模試 2÷6→1

  const card = page.locator(".plan-card");
  await expect(card).toContainText("試験まで あと7日");
  await expect(card).toContainText("Supplement・Column 3・600点レベル 5");
  await expect(card).toContainText("0 / 8語");
  await expect(card).toContainText("全2セットのうち 0セット済み");
  await expect(card).toContainText("まだ読み込んでいない章ファイル：c02・s02・s03・s04・s05・s06・s07");
  await expect(card.locator(".plan-gauge")).toHaveCount(3);
  await expect(page.getByRole("button", { name: /今日の学習（/ })).toBeHidden(); // 教材ごとの今日の学習は出さない
  await page.screenshot({ path: "test-results/plan_01_home.png", fullPage: true });

  // 単語：めくるで8語。1語だけ「もう一度」
  await card.getByRole("button", { name: "めくる" }).click();
  await card.getByRole("button", { name: "単語をやる（8語）" }).click();
  let missed = "";
  for (let k = 0; k < 9; k++) {
    const word = (await page.locator(".word").innerText()).trim();
    expect(word).not.toMatch(/^word7/); // v0.18〜 860点レベルは出さない
    if (!missed) missed = word;
    await page.getByRole("button", { name: "答えを見る" }).click();
    const retry = await page.locator(".retry-tag").isVisible();
    await page.locator(word === missed && !retry ? ".rate-1" : ".rate-3").click();
    if (k < 8) await expect(page.locator(".study-count")).toHaveText(`${k + 2} / 9`);
  }
  await expect(page.locator(".plan-left")).toHaveText("今日の単語 あと1語"); // 間違えた語を、最後にもう1回
  await page.getByRole("button", { name: "もう1セット" }).click();
  await expect(page.locator(".word")).toHaveText(missed);
  await page.getByRole("button", { name: "答えを見る" }).click();
  await page.locator(".rate-3").click();
  await expect(page.locator(".plan-left")).toHaveText("✅ 今日の単語は終わりました");
  await expect(page.getByRole("button", { name: "もう1セット" })).toBeHidden();
  await page.getByRole("button", { name: "ホームへ" }).click();
  await expect(card).toContainText("✅ 単語");

  // タイマー模試 → 間違えた1問を、その場で解き直す（類題も続く）
  await card.getByRole("button", { name: "テスト模試 セット1をはじめる（3問）" }).click();
  for (let n = 13; n <= 15; n++) {
    await expect(page.locator(".p5-head .no")).toHaveText(String(n).padStart(4, "0"));
    const right = `(${answerOf(n)}) `;
    if (n === 13) await page.locator(".choice").filter({ hasNotText: right }).first().click();
    else await page.locator(".choice", { hasText: right }).click();
  }
  await page.getByRole("button", { name: "間違えた問題を解き直す（解説つき・1問）" }).click();
  const nos: number[] = [];
  for (let k = 0; k < 6; k++) {
    const n = Number((await page.locator(".p5-head .no").innerText()).trim());
    nos.push(n);
    await page.locator(".choice", { hasText: `(${answerOf(n)}) ` }).click();
    await expect(page.getByText(`架空の解説${n}`)).toBeVisible();
    await page.getByRole("button", { name: "次へ" }).click();
    await expect(page.locator(".feedback")).toBeHidden();
  }
  expect(nos).toContain(13);
  expect(nos.filter((n) => n <= 12)).toHaveLength(5); // 類題は章の問題から（模試セット2は、とっておく）
  await expect(page.locator(".plan-left")).toHaveText("✅ 文法の復習は終わりました");
  await page.getByRole("button", { name: "ホームへ" }).click();

  // 聞く：「聞いた」を押すと、今日の分は終わり。開き直しても残る
  await expect(card.getByText("✅ 今日の分は終わりました")).toBeHidden();
  await card.getByRole("button", { name: "聞いた", exact: true }).click();
  await expect(card.getByText("✅ 今日の分は終わりました")).toBeVisible();
  await page.reload();
  await expect(card.getByText("✅ 今日の分は終わりました")).toBeVisible();
  await expect(card).toContainText("全2セットのうち 1セット済み");
  await page.screenshot({ path: "test-results/plan_02_done.png", fullPage: true });

  // 習得率のゲージ：レベルごとと Supplement ごと
  await expect(page.locator(".gauge-list").first().locator("li")).toHaveCount(3);
  await expect(page.locator(".gauge-list").nth(1)).toContainText("架空の Supplement s01");

  // 前日：新しい語は出さず、ミスの総復習
  await setExamDate(page, 1);
  await expect(card).toContainText("前日：ミスの総復習");
  await expect(card).not.toContainText("600点レベル 5");
  await expect(card).toContainText("② タイマー模試"); // まだ1セット残っているので ✅ は付けない
  // 試験日を過ぎたら、教材ごとの今日の学習に戻る
  await setExamDate(page, -1);
  await expect(card).toBeHidden();
  await expect(page.getByRole("button", { name: /今日の学習（/ })).toBeVisible();

  // 横にはみ出さない
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("v0.23〜 試験日 12/19：12/14 から単語を止めて文法だけにし、12/20 に単語が戻る（v0.24〜 12/15 も0・前日に模試）", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  const go = async (day: string) => {
    await page.clock.setFixedTime(new Date(`2026-12-${day}T09:00:00+09:00`));
    await page.reload();
  };
  await page.clock.setFixedTime(new Date("2026-12-14T09:00:00+09:00"));
  await page.goto("./");
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await expect(page.getByLabel("試験日", { exact: true })).toHaveValue("2026-12-19");
  // v0.25〜 既定では 12/16 から基礎固めコースのお休みになる（course.spec.ts）。ここでは試験日までの計画を確かめるので切る
  await page.getByLabel("基礎固めコースで「今日の学習」を組む").click();
  await page.locator("label", { hasText: "教材データを読み込む" }).locator("input[type=file]").setInputFiles(FILES);
  await expect(page.getByText("58語を読み込みました")).toBeVisible();
  await page.getByRole("button", { name: "ホーム", exact: true }).click();

  const card = page.locator(".plan-card");
  const wordButton = card.getByRole("button", { name: /単語をやる|追加で回す/ });
  // 12/14：単語は無く、模試も0
  await expect(card).toContainText("単語は 12/20 から再開します");
  await expect(card).toContainText("✅ タイマー模試");
  await expect(wordButton).toBeHidden();
  await expect(card.locator(".plan-gauge")).toHaveCount(0);

  // v0.24〜 12/15 も文法を解けないので0（12/16・17・18 に分ける）
  await go("15");
  await expect(card).toContainText("単語は 12/20 から再開します");
  await expect(card).toContainText("✅ タイマー模試");
  await expect(card.getByRole("button", { name: /文法の復習をやる/ })).toBeHidden();

  // 12/16：①タイマー模試 → ②文法の復習
  await go("16");
  await expect(card).toContainText("① タイマー模試");
  await expect(card).toContainText("② 文法の復習");
  await expect(wordButton).toBeHidden();
  await page.screenshot({ path: "test-results/plan_03_words_off.png", fullPage: true });
  await card.getByRole("button", { name: "テスト模試 セット1をはじめる（3問）" }).click();
  for (let n = 13; n <= 15; n++) {
    await expect(page.locator(".p5-head .no")).toHaveText(String(n).padStart(4, "0"));
    await page.locator(".choice").filter({ hasNotText: `(${answerOf(n)}) ` }).first().click();
  }
  await page.getByRole("button", { name: "ホームへ" }).click();
  await expect(card).toContainText("間違えた・遅かった問題 3・類題 12");

  // v0.24〜 前日（12/18）：残りの模試（12/15 の分）を先に解き、そのあと総復習
  await go("18");
  await expect(card).toContainText("前日：ミスの総復習");
  await expect(card.getByRole("button", { name: "テスト模試 セット2をはじめる（3問）" })).toHaveClass(/big/);
  await expect(card).not.toContainText("今日は復習を先に");
  await expect(card).toContainText("先にタイマー模試を解くと");
  await page.screenshot({ path: "test-results/plan_05_eve_mock.png", fullPage: true });

  // 当日：文法を少しだけ
  await go("19");
  await expect(card).toContainText("当日：軽く確かめる");
  await expect(card.getByRole("button", { name: "文法の復習をやる（3問）" })).toBeVisible();
  await expect(wordButton).toBeHidden();
  await page.screenshot({ path: "test-results/plan_04_exam_day.png", fullPage: true });

  // 12/20：計画が終わり、教材ごとの今日の学習で単語が出る
  await go("20");
  await expect(card).toBeHidden();
  await expect(page.getByRole("button", { name: /今日の学習（/ })).toBeVisible();
  await page.getByRole("button", { name: /今日の学習（/ }).click();
  await expect(page.locator(".word")).toBeVisible();
});
