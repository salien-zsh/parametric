import { expect, test } from '@playwright/test';
import { createStandardViews, openApp, waitForFeature } from './helpers';

type W = { __parametric: any };

test('a drawing command opens only its own right palette', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await createStandardViews(page);

  const panel = page.locator('.tp-panel');
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:dimension'));
  await expect(panel).toContainText('Dimension');
  await expect(panel).toContainText('Click the geometry, then place the dimension');
  await expect(panel).not.toContainText('Sheet size');
  await panel.getByRole('button', { name: 'Done' }).click();
  await expect(panel).toContainText('Sheet size');

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:centermark'));
  await expect(panel).toContainText('Centre Mark');
  await expect(panel).toContainText('Mark every hole');
  await expect(panel).not.toContainText('Sheet size');
  await panel.getByRole('button', { name: 'Done' }).click();

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:base'));
  await expect(panel).toContainText('Create View');
  await expect(panel).toContainText('Orientation');
  await expect(panel).not.toContainText('Sheet size');
  expect(errors).toEqual([]);
});
