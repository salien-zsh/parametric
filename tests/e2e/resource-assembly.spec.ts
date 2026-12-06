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
  await row.locator('td').nth(1).click();
  await dialog.getByRole('button', { name: 'Insert into Assembly' }).click();
  await expect(dialog).toHaveCount(0);
  const components = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return (a.store.doc.components ?? []).map((c) => c.name);
  });
  expect(components).toHaveLength(1);
  expect(components[0]).toContain('Hex Bolt');
  expect(errors).toEqual([]);
});

test('Insert + Mate places a second standard part and constrains it', async ({ page }) => {
  test.setTimeout(180000);
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New Assembly/ }).click();
  await page.waitForFunction(() => (window as unknown as W).__parametric.isAssembly);
  const openCenter = async () => {
    await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
    const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
    await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-4014');
    return dialog;
  };
  let dialog = await openCenter();
  await dialog.locator('tbody tr').filter({ hasText: 'M6 × 20' }).locator('td').nth(1).click();
  await dialog.getByRole('button', { name: 'Insert into Assembly' }).click();
  dialog = await openCenter();
  const matePoint = dialog.getByRole('combobox', { name: 'Mate point' });
  await expect(matePoint).toBeVisible();
  await matePoint.selectOption('plane');
  await dialog.locator('tbody tr').filter({ hasText: 'M8 × 25' }).locator('td').nth(1).click();
  await dialog.getByRole('button', { name: 'Insert + Mate' }).click();
  await page.waitForTimeout(1200);
  const state = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { components: (a.store.doc.components ?? []).length, joints: (a.store.doc.joints ?? []).length, family: (a.store.doc.components ?? [])[1]?.part.libraryPart?.familyId ?? null };
  });
  expect(state.components).toBe(2);
  expect(state.joints).toBeGreaterThanOrEqual(1);
  expect(state.family).toBe('iso-4014');
  expect(errors).toEqual([]);
});
