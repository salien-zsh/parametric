import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

type Handle = { __parametric: import('../../src/app/app').App };

test('configurations override parameters, suppress features and switch back to base', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const app = (window as unknown as Handle).__parametric;
    app.store.change('Setup config', (d) => {
      d.variables = [{ id: 'width', name: 'Width', expr: '30', unit: 'length' }];
      const extrude = d.features.find((f) => f.type === 'extrude')!;
      if (extrude.type !== 'extrude') throw new Error('no extrude');
      extrude.depth = '=Width';
    });
  });
  await page.evaluate(() => (window as unknown as Handle).__parametric.commands.run('configurations'));
  const dialog = page.getByRole('dialog', { name: 'Configurations' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Add Configuration' }).click();
  await dialog.getByRole('textbox', { name: 'Configuration name' }).fill('Tall');
  await dialog.getByRole('textbox', { name: 'Configuration name' }).press('Tab');
  const widthRow = dialog.locator('table.configs-table').first().locator('tr').filter({ hasText: 'Width' }).first();
  await widthRow.locator('input').first().fill('60');
  await widthRow.locator('input').first().press('Tab');
  const hole = await page.evaluate(() => (window as unknown as Handle).__parametric.store.doc.features.find((f) => f.type === 'hole')!);
  await dialog.getByRole('checkbox', { name: new RegExp(`Suppress .*${hole.name}.*Tall`) }).check();
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();

  const active = await page.evaluate(() => {
    const app = (window as unknown as Handle).__parametric;
    const cfg = app.store.doc.configurations![0];
    const resolved = app.store.resolve();
    return {
      active: app.store.doc.activeConfiguration,
      name: cfg.name,
      override: cfg.overrides.width,
      suppressed: cfg.suppressed,
      builtSuppressed: resolved.features.find((f) => f.id === cfg.suppressed![0])?.suppressed,
      depth: app.store.evalParam(app.store.doc.features.find((f) => f.type === 'extrude')!.depth, 'length'),
    };
  });
  expect(active).toMatchObject({ name: 'Tall', override: '60', suppressed: [hole.id], builtSuppressed: true, depth: 60 });
  expect(active.active).toBeTruthy();

  await page.evaluate(() => (window as unknown as Handle).__parametric.commands.run('configurations'));
  const second = page.getByRole('dialog', { name: 'Configurations' });
  await second.getByRole('combobox', { name: 'Active configuration' }).selectOption('');
  await second.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(second).toBeHidden();
  const base = await page.evaluate(() => {
    const app = (window as unknown as Handle).__parametric;
    const resolved = app.store.resolve();
    return {
      active: app.store.doc.activeConfiguration,
      suppressed: resolved.features.find((f) => f.type === 'hole')?.suppressed,
      depth: app.store.evalParam(app.store.doc.features.find((f) => f.type === 'extrude')!.depth, 'length'),
    };
  });
  expect(base).toEqual({ active: null, suppressed: undefined, depth: 30 });
  expect(errors).toEqual([]);
});

test('duplicate and delete configuration keep the matrix editable', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.evaluate(() => {
    const app = (window as unknown as Handle).__parametric;
    app.store.change('Setup', (d) => { d.variables = [{ id: 'v1', name: 'Width', expr: '10', unit: 'length' }]; });
    app.commands.run('configurations');
  });
  const dialog = page.getByRole('dialog', { name: 'Configurations' });
  await dialog.getByRole('button', { name: 'Add Configuration' }).click();
  const name = dialog.getByRole('textbox', { name: 'Configuration name' });
  await name.fill('Wide');
  await name.press('Tab');
  await dialog.locator('table.configs-table').first().locator('input').first().fill('20');
  await dialog.getByRole('button', { name: 'Duplicate' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Configuration name' })).toHaveValue('Wide Copy');
  await expect(dialog.locator('table.configs-table').first().locator('input').first()).toHaveValue('20');
  await dialog.getByRole('button', { name: 'Delete Configuration' }).click();
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => {
    const d = (window as unknown as Handle).__parametric.store.doc;
    return { count: d.configurations?.length, names: d.configurations?.map((c) => c.name), active: d.configurations?.[0]?.name };
  })).toEqual({ count: 1, names: ['Wide'], active: 'Wide' });
  expect(errors).toEqual([]);
});
