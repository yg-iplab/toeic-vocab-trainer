import { expect, type Page } from "@playwright/test";

/** 設定の画面で「試験日までの計画」を切る（教材ごとの「今日の学習」を確かめるテスト用。計画の画面は plan.spec.ts） */
export async function planOff(page: Page) {
  const box = page.getByLabel("試験日までの計画で「今日の学習」を組む");
  await box.click();
  await expect(box).not.toBeChecked();
}
