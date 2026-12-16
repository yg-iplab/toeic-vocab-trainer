import { expect, type Page } from "@playwright/test";

/** 設定の画面で「基礎固めコース」を切る（v0.25〜。試験日までの計画・教材ごとの今日の学習を確かめるテスト用。コースの画面は course.spec.ts） */
export async function courseOff(page: Page) {
  const box = page.getByLabel("基礎固めコースで「今日の学習」を組む");
  await box.click();
  await expect(box).not.toBeChecked();
}

/** 設定の画面で「試験日までの計画」と「基礎固めコース」を切る（教材ごとの「今日の学習」を確かめるテスト用。計画の画面は plan.spec.ts） */
export async function planOff(page: Page) {
  const box = page.getByLabel(/^試験日までの計画で「今日の学習」を組む/);
  await box.click();
  await expect(box).not.toBeChecked();
  await courseOff(page);
}
