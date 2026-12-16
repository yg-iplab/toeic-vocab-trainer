// v0.25：基礎固めコースを実際の画面で（12/16〜12/20 のお休み → 12/21 から本の順に1から → 日曜は総復習・実力試しの予定）
// 教材の文は使わず、架空の語と問題と解き方だけ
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

const tips = (heading: string) => [`# ${heading}`, "", "---", "", "## 架空の手順", "", "1. 架空の一歩目", "2. 架空の二歩目", ""];

const FILES = [
  file("01_test.md", words("600点レベル 架空", 1, 30)),
  file("03_test.md", words("730点レベル 架空", 401, 410)),
  file("01_testA_1.md", grammar("第1章 テスト用の章A", 1, 12)),
  file("08_testmock_1.md", grammar("テスト模試 セット1", 13, 15)),
  file("01_test_tips.md", tips("第1章《テスト》の架空の解き方")),
];

async function go(page: Page, day: string) {
  await page.clock.setFixedTime(new Date(`${day}T09:00:00+09:00`));
  await page.reload();
}

/** 文法の1セットを解く（wrongNo の問題だけ、はじめの1回は間違える）。解いた番号を返す */
async function solveGrammar(page: Page, wrongNo?: number): Promise<number[]> {
  const nos: number[] = [];
  for (let k = 0; k < 20; k++) {
    if (await page.getByRole("button", { name: "ホームへ" }).isVisible()) break;
    const n = Number((await page.locator(".p5-head .no").innerText()).trim());
    const right = `(${answerOf(n)}) `;
    if (n === wrongNo && !nos.includes(n)) await page.locator(".choice").filter({ hasNotText: right }).first().click();
    else await page.locator(".choice", { hasText: right }).click();
    nos.push(n);
    await expect(page.getByText(`架空の解説${n}`)).toBeVisible();
    await page.getByRole("button", { name: "次へ" }).click();
    await expect(page.locator(".feedback")).toBeHidden();
  }
  return nos;
}

/** 単語の1セットを「めくる」で全部「正解」にする。答えた数を返す */
async function solveWords(page: Page): Promise<number> {
  const total = Number((await page.locator(".study-count").innerText()).split("/")[1].trim());
  for (let k = 0; k < total; k++) {
    await page.getByRole("button", { name: "答えを見る" }).click();
    await page.locator(".rate-3").click();
    if (k < total - 1) await expect(page.locator(".study-count")).toHaveText(`${k + 2} / ${total}`);
  }
  await expect(page.getByRole("button", { name: "ホームへ" })).toBeVisible();
  return total;
}

test("v0.25 基礎固めコース：12/16〜20 はお休み、12/21 から本の順に1から。日曜は総復習。実力試しの予定", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await page.clock.setFixedTime(new Date("2026-12-16T09:00:00+09:00"));
  await page.goto("./");
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await expect(page.getByLabel("基礎固めコースで「今日の学習」を組む")).toBeChecked();
  await expect(page.getByLabel("コースの開始日")).toHaveValue("2026-12-21");
  await page.locator("label", { hasText: "教材データを読み込む" }).locator("input[type=file]").setInputFiles(FILES);
  await expect(page.getByText("40語を読み込みました")).toBeVisible();
  await page.getByRole("button", { name: "ホーム", exact: true }).click();

  // 12/16：お休み。教材ごとの今日の学習も、試験日までの計画も出さない
  const card = page.locator(".plan-card");
  await expect(card).toContainText("アプリの演習はお休みです");
  await expect(card).toContainText("12/21（月） から「基礎固めコース」");
  await expect(page.getByRole("button", { name: /今日の学習（/ })).toBeHidden();
  await expect(page.getByRole("button", { name: /単語をやる|文法の復習をやる/ })).toHaveCount(0);
  await expect(page.locator(".exam")).toContainText("TOEIC 12/19（土）");
  const trials = page.locator(".trial-card li");
  await expect(trials).toHaveCount(3);
  await expect(trials.first()).toContainText("公式13 TEST2");
  await expect(trials.first()).toContainText("2027年2/6（土）・あと52日");
  await page.screenshot({ path: "test-results/course_01_pause.png", fullPage: true });

  // 12/21：1日目。単語は1番から20語、文法は第1章の1問目から10問（先に解き方を読む）
  await go(page, "2026-12-21");
  await expect(page.locator(".exam")).toContainText("次の実力試し：公式13 TEST2・2/6（土）");
  await expect(card).toContainText("基礎固め 1日目");
  await expect(card).toContainText("単語 第1周 0 / 40語");
  await expect(card).toContainText("600点レベル 20");
  await expect(card).toContainText("新しい問題 10");
  await expect(card).toContainText("今日から 第1章 テスト用の章A");
  await card.getByRole("button", { name: "📖 解き方を読む" }).click();
  await expect(page.getByRole("dialog", { name: /第1章《テスト》/ })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "✕ 閉じる" }).click();
  await page.screenshot({ path: "test-results/course_02_day1.png", fullPage: true });

  // 文法：1問だけ間違える → 新しい問題は本の順
  await card.getByRole("button", { name: "文法をやる（10問）" }).click();
  const nos = await solveGrammar(page, 3);
  expect(nos.slice(0, 10)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  await page.getByRole("button", { name: "ホームへ" }).click();
  await expect(card).toContainText("✅ 文法");
  await expect(card.getByRole("button", { name: "余裕があれば、もう少し進める（新しい問題5）" })).toBeVisible();

  // 単語：めくるで20語
  await card.getByRole("button", { name: "めくる" }).click();
  for (let set = 0; set < 2; set++) {
    await card.getByRole("button", { name: "単語をやる（10語）" }).click();
    expect(await solveWords(page)).toBe(10);
    await page.getByRole("button", { name: "ホームへ" }).click();
  }
  await expect(card.getByText("✅ 今日の分は終わりました")).toBeVisible();
  await expect(card).toContainText("単語 第1周 20 / 40語");
  await expect(card).toContainText("ごろ終わる見込み");

  // 12/22（火）：昨日の分は足さない。単語は21番から、文法は昨日間違えた1問の解き直しが先
  await go(page, "2026-12-22");
  await expect(card).toContainText("基礎固め 2日目");
  await expect(card).toContainText("新しい語 20"); // 600点 10・730点 10 なので「新しい語」
  await expect(card).toContainText("解き直し 1・新しい問題 2");
  await card.getByRole("button", { name: "文法をやる（3問）" }).click();
  expect(await solveGrammar(page)).toEqual([3, 11, 12]);
  await page.getByRole("button", { name: "ホームへ" }).click();

  // 12/23（水）：章の問題が終わったので、タイマー模試を1セット
  await go(page, "2026-12-23");
  await expect(card).toContainText("タイマー模試");
  await expect(card.getByRole("button", { name: "テスト模試 セット1をはじめる（3問）" })).toBeVisible();

  // 12/27（日）：新しい語・問題は出さず、この週のミスの総復習
  await go(page, "2026-12-27");
  await expect(card).toContainText("日曜：今週のミスの総復習");
  await expect(card.locator(".plan-steps")).not.toContainText(/新しい語 \d|新しい問題 \d/);
  await expect(card).toContainText("新しい語・問題は出ません");
  await page.screenshot({ path: "test-results/course_03_sunday.png", fullPage: true });

  // 設定：実力試しの日付を変えるとホームも変わる。コースを切ると、教材ごとの今日の学習に戻る
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page.getByLabel("実力試し1の日付").fill("2027-01-30");
  await page.getByRole("button", { name: "ホーム", exact: true }).click();
  await expect(page.locator(".exam")).toContainText("次の実力試し：公式13 TEST2・1/30（土）");
  await expect(trials.nth(1)).toContainText("2027年3/13（土）");
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page.getByLabel("基礎固めコースで「今日の学習」を組む").click();
  await page.getByRole("button", { name: "ホーム", exact: true }).click();
  await expect(card).toBeHidden();
  await expect(page.getByRole("button", { name: /今日の学習（/ })).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
