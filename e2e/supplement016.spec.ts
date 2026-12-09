// v0.16：本に品詞・例文が無い Supplement の語に足した 用法・例文・解説・覚え方 が、回答後のカードに出ることを画面で確かめる（架空の語だけ）
import { expect, test } from "@playwright/test";
import { planOff } from "./planOff";

function suppMd(): string {
  const lines = ["# テスト用 Supplement 4 / s04_test", "", "- 版: 20261210", ""];
  for (let no = 1; no <= 5; no++) {
    lines.push(
      `## 00${no} fictlink${no}`,
      `- 番号: kinfre-s04-${String(no).padStart(4, "0")}`,
      "- 章: テスト用 Supplement 4 / 架空の接続副詞",
      "- 品詞: 接副",
      `- 日本語訳: 架空のつなぎ${no}`,
      ...(no === 1
        ? [
            "- 例文EN: Sales did not fall. Fictlink1, they rose sharply.",
            "- 例文JA: 架空の例文の訳",
            "- 強調: Fictlink1",
            "- 右欄補足: —",
            "- 用法: S V. Fictlink1, S V.（架空の用法）",
            "- 解説: 架空の解説（TOEIC）",
            "- AI補足: 用法・例文・解説・覚え方（2026-12-10）",
            "- 覚え方: 架空の覚え方",
          ]
        : ["- 例文EN: —", "- 例文JA: —", "- 右欄補足: —", "- 覚え方: （未記入）"]),
      "",
    );
  }
  return lines.join("\n");
}

test("Supplement：AI の補足（用法・例文・解説・覚え方）が回答後に出る", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await page.goto("./");
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page
    .locator("label", { hasText: "教材データを読み込む" })
    .locator("input[type=file]")
    .setInputFiles([{ name: "s04_test.md", mimeType: "text/markdown", buffer: Buffer.from(suppMd(), "utf-8") }]);
  await expect(page.getByText("5語を読み込みました")).toBeVisible();
  await planOff(page);

  await page.getByRole("button", { name: "ホーム", exact: true }).click();
  await page.getByRole("button", { name: /周回を始める/ }).first().click();
  await page.getByText(/Supplement・Column すべて（5問）/).click();
  await page.getByRole("button", { name: /1周目を始める（5語）/ }).click();
  await expect(page.locator(".word")).toHaveText("fictlink1");
  await expect(page.locator(".word-head .pos")).toHaveText("接続副詞");
  // 回答前は用法・解説を出さない（答えのヒントになるので）
  await expect(page.locator(".usage")).toHaveCount(0);
  await page.locator(".choice", { hasText: /^架空のつなぎ1$/ }).click();
  await expect(page.getByText("○ 正解")).toBeVisible();
  await expect(page.locator(".example-en .hl")).toHaveText("Fictlink1");
  await expect(page.locator(".example-warn")).toHaveCount(0);
  await expect(page.locator(".example-note")).toContainText("本の例文ではありません");
  await expect(page.locator(".usage")).toHaveText("用法 S V. Fictlink1, S V.（架空の用法）");
  await expect(page.locator(".commentary")).toContainText("解説（TOEICでの出方）");
  await expect(page.locator(".commentary")).toContainText("架空の解説（TOEIC）");
  await expect(page.locator(".memo", { hasText: "架空の覚え方" })).toContainText("覚え方");
  await expect(page.locator(".memo", { hasText: "架空の覚え方" })).not.toContainText("（DB）");
  await expect(page.locator(".ai-note")).toHaveText("✍ 用法・例文・解説・覚え方は本に無いため、AI が補ったものです（辞書の語法に沿って作成）");
  await page.screenshot({ path: "test-results/supp016_answer.png", fullPage: true });
});
