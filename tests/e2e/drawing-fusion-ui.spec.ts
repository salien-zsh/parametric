// The drawing sheet follows Fusion's pointer workflow: left-click picks the
// object and opens its properties, right-click offers the commands that act on
// that object, and a double-click edits the view under the pointer.

import { expect, test } from '@playwright/test';
import { createStandardViews, openApp, waitForFeature } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

async function viewPoint(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing as unknown as { el: HTMLElement; pan: { x: number; y: number }; zoom: number };
    const v = a.store.doc.drawing!.views[0];
    const r = dw.el.getBoundingClientRect();
    return { x: r.left + dw.pan.x + v.x * dw.zoom, y: r.top + dw.pan.y + v.y * dw.zoom };
  });
}

test('right-click picks the view and offers Fusion drawing commands', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await expect(page.locator('.paper svg')).toBeVisible({ timeout: 30_000 });
  await createStandardViews(page);

  const at = await viewPoint(page);
  await page.mouse.click(at.x, at.y, { button: 'right' });
  const menu = page.locator('.menu');
  await expect(menu).toBeVisible();
  for (const name of ['Edit view', 'Create projected view', 'Create section view', 'Copy view', 'Delete view', 'Align views']) {
    await expect(menu.getByText(name, { exact: true })).toBeVisible();
  }
  await menu.getByText('Edit view', { exact: true }).click();
  await expect(page.locator('.pm-section').filter({ hasText: 'View' }).first()).toBeVisible();

  // Blank paper offers view creation instead of a view edit.
  const blank = await page.evaluate(() => {
    const dw = (window as unknown as W).__parametric.drawing as unknown as { el: HTMLElement; pan: { x: number; y: number }; zoom: number };
    const r = dw.el.getBoundingClientRect();
    return { x: r.left + dw.pan.x + 8 * dw.zoom, y: r.top + dw.pan.y + 8 * dw.zoom };
  });
  await page.mouse.click(blank.x, blank.y, { button: 'right' });
  await expect(page.locator('.menu').getByText('Base View', { exact: true })).toBeVisible();
  await expect(page.locator('.menu').getByText('Create Sketch', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('double-clicking a view opens its properties', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await expect(page.locator('.paper svg')).toBeVisible({ timeout: 30_000 });
  await createStandardViews(page);

  const at = await viewPoint(page);
  await page.mouse.dblclick(at.x, at.y);
  await expect(page.locator('.pm-section').filter({ hasText: 'View' }).first()).toBeVisible();
  const selected = await page.evaluate(() => (window as unknown as W).__parametric.drawing.selected);
  expect(selected).not.toBeNull();
  expect(errors).toEqual([]);
});
