import { expect, test } from '@playwright/test';
import { clickDrawingNode, createStandardViews, openApp, waitForFeature } from './helpers';

test('fills the GB signature roles and a second change row', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
  await createStandardViews(page);
  await clickDrawingNode(page, 'Title Block');

  const enter = async (label: string, value: string) => {
    await page.getByLabel(label, { exact: true }).fill(value);
    await page.keyboard.press('Tab');
  };
  await enter('Checked by', 'Chen');
  await enter('Processed by', 'Li');
  await enter('Standardized by', 'Zhao');
  await enter('Approved by', 'Sun');
  await enter('STAGE', 'A1');
  await enter('WEIGHT (kg)', '2.53');
  await clickDrawingNode(page, 'Change Table');
  await enter('MARK 2', 'R3');
  await enter('COUNT 2', '2');
  await enter('ZONE 2', 'B3');
  await enter('CHANGE NO 2', 'ECN-7');
  await enter('SIGN 2', 'Wang');
  await enter('DATE 2', '2026-05-06');

  for (const value of ['Chen', 'Li', 'Zhao', 'Sun', 'A1', '2.53', 'R3', 'B3', 'ECN-7', 'Wang', '2026-05-06']) {
    await expect(page.locator('.paper text').filter({ hasText: value })).toHaveCount(1);
  }
  expect(errors).toEqual([]);
});
