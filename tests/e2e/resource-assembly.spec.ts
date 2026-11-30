import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

test('a standard part can be inserted straight into an assembly', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New Assembly/ }).click();
  await page.waitForFunction(() => (window as unknown as W).__parametric.isAssembly);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await expect(dialog.getByText(/connection point\(s\)/)).toBeVisible();
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-4014');
  const row = dialog.locator('tbody tr').filter({ hasText: 'M6 × 20' });
  await row.getByRole('button', { name: 'Insert into Assembly' }).click();
  await expect(dialog).toHaveCount(0);
  const components = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return (a.store.doc.components ?? []).map((c) => c.name);
  });
  expect(components).toHaveLength(1);
  expect(components[0]).toContain('Hex Bolt');
  expect(errors).toEqual([]);
});
