import { expect, test } from '@playwright/test';
import { clickDrawingNode, createStandardViews, openApp, waitForFeature } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

test('the sheet standard style drives arrow, text, gap, width and font', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
  await createStandardViews(page);
  await clickDrawingNode(page, 'Sheet Format');

  const set = async (label: string, value: string) => {
    await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByLabel(label, { exact: true }).press('Tab');
  };
  await set('Arrow size', '4');
  await set('Text height', '5');
  await set('Line gap', '2');
  await set('Line width', '0.5');
  await page.getByLabel('Lettering', { exact: true }).selectOption('gb');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.style))
    .toEqual({ arrowSize: 4, textHeight: 5, lineGap: 2, lineWidth: 0.5, font: 'gb' });
  const font = await page.locator('.paper svg').getAttribute('font-family');
  expect(font).toContain('FangSong');

  // The derived-view buttons sit beside the standard views on the tab.
  const tools = page.locator('.cm-tools');
  await expect(tools.getByRole('button', { name: 'Section View', exact: true })).toBeVisible();
  await expect(tools.getByRole('button', { name: 'Detail View', exact: true })).toBeVisible();
  await expect(tools.getByRole('button', { name: 'Auxiliary View', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Reset standard style' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.style)).toBeUndefined();
  expect(errors).toEqual([]);
});
