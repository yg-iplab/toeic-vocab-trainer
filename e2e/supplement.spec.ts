// v0.14：Supplement・Column の語が本編と同じ形で出て、本編の周回とは別に回せることを、画面で確かめる（教材の文は使わず、架空の語だけ）
import { expect, test, type Page } from "@playwright/test";

function mainMd(): string {
  const lines = ["# テスト用レベル / 01_test_track01", "", "- 版: 20261202", ""];
  for (let n = 1; n <= 12; n++) {
    lines.push(
      `## ${String(n).padStart(3, "0")} mainword${n}`,
      `- 番号: kinfre-${String(n).padStart(4, "0")}`,
      "- 章: テスト用レベル / track 1",
      "- 品詞: 名",
      `- 日本語訳: 本編の意味${n}`,
      "",
    );
  }
  return lines.join("\n");
}

/** 架空の多義語の Supplement（意味ごとに1問。出題句・例文2・出るパートつき） */
function suppMd(): string {
  const lines = ["# テスト用 Supplement / s06_test", "", "- 版: 20261203", ""];
  const senses: [string, string, string][] = [
    ["fictverb", "架空の意味A", "fictverb a plan"],
    ["fictverb", "架空の意味B", "fictverb the room"],
    ["fictnoun", "架空の意味C", "a fictnoun of tea"],
    ["fictnoun", "架空の意味D", "the fictnoun report"],
    ["fictadj", "架空の意味E", "a fictadj idea"],
  ];
  senses.forEach(([w, ja, phrase], k) => {
    const no = k + 1;
    lines.push(
      `## S6-00${no} ${w}`,
      `- 番号: kinfre-s06-${String(no).padStart(4, "0")}`,
      `- 本の番号: S6-00${no}`,
      "- 章: テスト用 Supplement",
      "- 品詞: 動",
      `- 日本語訳: ${ja}`,
      `- 出題句: ${phrase}`,
      "- 出るパート: 1・5",
      `- 例文EN: ${phrase}`,
      `- 例文JA: ${ja}の句の訳`,
      ...(no === 1 ? ["- 例文EN2: They fictverb it again.", "- 例文JA2: 2つ目の例文の訳"] : []),
      "- 右欄補足: ※ほかの意味：架空の別の意味（fictverb something）",
      "",
    );
  });
  return lines.join("\n");
}

async function importFiles(page: Page) {
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page
    .locator("label", { hasText: "教材データを読み込む" })
    .locator("input[type=file]")
    .setInputFiles([
      { name: "01_test_track01.md", mimeType: "text/markdown", buffer: Buffer.from(mainMd(), "utf-8") },
      { name: "s06_test.md", mimeType: "text/markdown", buffer: Buffer.from(suppMd(), "utf-8") },
    ]);
  await expect(page.getByText("17語を読み込みました")).toBeVisible();
}

test("Supplement：出題句・2つ目の例文・出るパート・本の番号が出て、本編の周回を閉じずに回せる", async ({ page }) => {
  page.on("dialog", (d) => d.accept()); // 「やめますか？」の確かめ
  await page.goto("./");
  await importFiles(page);

  // 本編の周回を始めて1問だけ答える
  await page.getByRole("button", { name: "ホーム", exact: true }).click();
  await page.getByRole("button", { name: "周回を始める" }).click();
  await page.getByRole("button", { name: /1周目を始める（12語）/ }).click();
  await expect(page.locator(".word")).toHaveText("mainword1");
  await page.locator(".choice", { hasText: /^本編の意味1$/ }).click();
  await page.getByRole("button", { name: "次へ" }).click();
  await page.getByRole("button", { name: "✕ やめる" }).click();
  await page.getByRole("button", { name: "ホームへ" }).click();
  await expect(page.getByRole("button", { name: /^続きから/ })).toBeVisible();

  // Supplement・Column すべての周回を始める（本編の周回は閉じない）
  await page.getByRole("button", { name: "別の周回を始める" }).click();
  await page.getByText(/Supplement・Column すべて（5問）/).click();
  await expect(page.getByText("本編の周回とは別に進みます（本編の周回は閉じません）。")).toBeVisible();
  await page.getByRole("button", { name: /1周目を始める（5語）/ }).click();

  // 1問目：見出し語の下に本のフレーズ（出題句）。見出し語は太字
  await expect(page.locator(".word")).toHaveText("fictverb");
  await expect(page.locator(".word-head .no")).toHaveText("S6-001");
  await expect(page.locator(".word-prompt")).toHaveText("fictverb a plan");
  await expect(page.locator(".word-prompt .hl")).toHaveText("fictverb");
  // 同じ語のほかの意味（架空の意味B）が、ひっかけの選択肢に入る
  await expect(page.locator(".choice", { hasText: /^架空の意味B$/ })).toBeVisible();
  await page.locator(".choice", { hasText: /^架空の意味A$/ }).click();
  await expect(page.getByText("○ 正解")).toBeVisible();
  await expect(page.locator(".example-en").nth(1)).toHaveText("They fictverb it again.");
  await expect(page.getByText("2つ目の例文の訳")).toBeVisible();
  await expect(page.locator(".appear")).toHaveText("出るパート：1・5");
  await page.screenshot({ path: "test-results/supp_01_answer.png", fullPage: true });
  await page.getByRole("button", { name: "次へ" }).click();

  // ホーム：本編の周回と Supplement の周回が両方残る
  await page.getByRole("button", { name: "✕ やめる" }).click();
  await page.getByRole("button", { name: "ホームへ" }).click();
  await expect(page.getByRole("button", { name: /^続きから/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Supplement の続きから/ })).toBeVisible();
  await page.screenshot({ path: "test-results/supp_02_home.png", fullPage: true });

  // ホームの進み具合：Supplement・Column は本編の％とは別の表
  await expect(page.locator(".supp-head")).toContainText("Supplement・Column（5問。上の本編の％には入れていません）");
});
