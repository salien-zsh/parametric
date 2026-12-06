import { expect, test } from '@playwright/test';
import { openApp, waitForFeature } from './helpers';

test('entering the Drawing tab first asks for a sheet', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');

  await page.getByRole('tab', { name: 'Drawing', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create Drawing' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Sheet size').selectOption('A4');
  await dialog.getByRole('button', { name: 'Portrait' }).click();
  await expect(dialog.getByLabel('Sheet width')).toHaveValue('210');
  await expect(dialog.getByLabel('Sheet height')).toHaveValue('297');
  await dialog.getByRole('button', { name: 'OK' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.locator('.paper svg')).toBeVisible({ timeout: 30_000 });
  const sheet = await page.evaluate(() => {
    const d = (window as unknown as { __parametric: any }).__parametric.store.doc.drawing;
    return { sheet: d.sheet, landscape: d.landscape, views: d.views.length };
  });
  expect(sheet).toEqual({ sheet: 'A4', landscape: false, views: 4 });
  expect(errors).toEqual([]);
});

test('Cancel leaves the model untouched', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');

  await page.getByRole('tab', { name: 'Drawing', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create Drawing' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.drawing-ws')).toBeHidden();
  await expect(page.getByRole('tab', { name: 'Model', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
