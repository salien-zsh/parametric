import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { createStandardViews, openApp, waitForFeature } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

test('drawings have several sheets and export one PDF page each', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await createStandardViews(page);

  // A second sheet starts empty and becomes the active one.
  await page.getByRole('button', { name: 'Add sheet' }).click();
  await expect(page.getByRole('dialog', { name: 'Add Sheet' })).toBeVisible();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  const sheetTabs = page.locator('.drawing-sheetbar');
  await expect(sheetTabs.getByRole('tab', { name: 'Sheet 2', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.paper g[data-view]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.sheets?.length ?? 0)).toBe(1);

  // Put a front view on it by picking the orientation and clicking the sheet.
  await page.evaluate(() => (window as unknown as W).__parametric.drawing.startView('front', true));
  const paper = await page.locator('.paper').boundingBox();
  await page.mouse.click(paper!.x + paper!.width * 0.55, paper!.y + paper!.height * 0.45);
  await expect(page.locator('.paper g[data-view]')).toHaveCount(1, { timeout: 30_000 });

  // Switching back to the first sheet shows its four views again.
  await sheetTabs.getByRole('tab', { name: 'Sheet 1', exact: true }).click();
  await createStandardViews(page);

  // The PDF has both sheets.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click();
  const file = await download;
  const bytes = await readFile((await file.path())!);
  const text = new TextDecoder('latin1').decode(bytes);
  expect(text).toContain('/Count 2');
  expect(text.split('\n').filter((line) => line === 'stream').length).toBe(2);
  expect(errors).toEqual([]);
});

test('a sheet can be added at a custom width and height', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await createStandardViews(page);

  await page.getByRole('button', { name: 'Add sheet' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add Sheet' });
  await dialog.getByLabel('Sheet size').selectOption('Custom');
  await dialog.getByLabel('Sheet width').fill('500');
  await dialog.getByLabel('Sheet height').fill('400');
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page.locator('.paper')).toHaveCSS('width', '500px');
  await expect(page.locator('.paper')).toHaveCSS('height', '400px');
  const custom = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.sheets?.[0]?.customSheet);
  expect(custom).toEqual({ w: 500, h: 400 });
  await expect(page.locator('.drawing-browser .browser-head .browser-sub')).toContainText('Custom 500 × 400');
  expect(errors).toEqual([]);
});
