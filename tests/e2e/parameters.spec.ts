import { type Page, expect, test } from '@playwright/test';
import { openApp } from './helpers';

type Handle = { __parametric: import('../../src/app/app').App };

async function openParameters(page: Page) {
  await page.evaluate(() => (window as unknown as Handle).__parametric.commands.run('parameters'));
  const dialog = page.getByRole('dialog', { name: 'Parameters' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('the parameter table groups user, feature and sketch rows', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await page.waitForTimeout(500);
  const dialog = await openParameters(page);
  await expect(dialog.locator('tr.params-group')).toHaveCount(5);
  await expect(dialog.locator('tr.params-group').first()).toContainText('User parameters');
  await expect(dialog.locator('tr.params-group').nth(1)).toContainText(/Extrude/);
  await expect(dialog.locator('tr.params-group').nth(4)).toContainText(/Sketch/);
  await dialog.getByRole('button', { name: 'Add parameter' }).click();
  await expect(dialog.locator('tr.params-user')).toHaveCount(1);
  await dialog.getByRole('textbox', { name: 'Name of variable 1' }).fill('Width');
  await dialog.getByRole('textbox', { name: 'Name of variable 1' }).press('Tab');
  await dialog.getByRole('textbox', { name: 'Value or expression of Width' }).fill('12');
  await dialog.getByRole('textbox', { name: 'Value or expression of Width' }).press('Tab');
  await expect(dialog.locator('tr.params-row').first()).toContainText('12.0000 mm');
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as Handle).__parametric.store.doc.variables[0])).toMatchObject({ name: 'Width', expr: '12', unit: 'length' });
  expect(errors).toEqual([]);
});

test('filtering hides groups and immediate apply can be reverted by Cancel', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  const dialog = await openParameters(page);
  await dialog.getByRole('button', { name: 'Add parameter' }).click();
  await dialog.getByRole('textbox', { name: 'Name of variable 1' }).fill('Width');
  await dialog.getByRole('textbox', { name: 'Name of variable 1' }).press('Tab');
  await dialog.getByRole('textbox', { name: 'Value or expression of Width' }).fill('12');
  await dialog.getByRole('textbox', { name: 'Value or expression of Width' }).press('Tab');
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(dialog).toBeHidden();

  await page.evaluate(() => (window as unknown as Handle).__parametric.commands.run('parameters'));
  const second = page.getByRole('dialog', { name: 'Parameters' });
  await expect(second).toBeVisible();
  // Immediate apply wrote the edited value into the document.
  const expr = second.getByRole('textbox', { name: 'Value or expression of Width' });
  await expr.fill('20');
  await expr.press('Tab');
  expect(await page.evaluate(() => (window as unknown as Handle).__parametric.store.doc.variables[0].expr)).toBe('20');
  await second.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(second).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as Handle).__parametric.store.doc.variables[0].expr)).toBe('12');

  // A filter that matches nothing shows the empty row and the add button stays.
  await page.evaluate(() => (window as unknown as Handle).__parametric.commands.run('parameters'));
  const third = page.getByRole('dialog', { name: 'Parameters' });
  await third.getByRole('searchbox', { name: 'Filter parameters' }).fill('no-such-parameter');
  await expect(third).toContainText('No matching rows.');
  await third.getByRole('searchbox', { name: 'Filter parameters' }).fill('Width');
  await expect(third.locator('tr.params-user')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('renaming and deleting parameters updates feature and sketch expressions', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const app = (window as unknown as Handle).__parametric;
    app.store.change('Link parameters', (d) => {
      d.variables = [{ id: 'v1', name: 'Width', expr: '30' }, { id: 'v2', name: 'Half', expr: '=Width/2' }];
      const extrude = d.features.find((f) => f.type === 'extrude')!;
      if (extrude.type === 'extrude') extrude.depth = '=Width';
    });
  });
  await page.evaluate(() => (window as unknown as Handle).__parametric.commands.run('parameters'));
  const dialog = page.getByRole('dialog', { name: 'Parameters' });
  await dialog.getByRole('textbox', { name: 'Name of variable 1' }).fill('Span');
  await dialog.getByRole('textbox', { name: 'Name of variable 1' }).press('Tab');
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(dialog).toBeHidden();
  const afterRename = await page.evaluate(() => {
    const app = (window as unknown as Handle).__parametric;
    const extrude = app.store.doc.features.find((f) => f.type === 'extrude')!;
    return {
      depth: extrude.type === 'extrude' ? extrude.depth : null,
      half: app.store.doc.variables.find((v) => v.name === 'Half')?.expr,
    };
  });
  expect(afterRename).toEqual({ depth: '=Span', half: '=Span/2' });

  await page.evaluate(() => (window as unknown as Handle).__parametric.commands.run('parameters'));
  const second = page.getByRole('dialog', { name: 'Parameters' });
  await second.getByRole('button', { name: 'Delete Span', exact: true }).click();
  await second.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(second).toBeHidden();
  expect(await page.evaluate(() => {
    const app = (window as unknown as Handle).__parametric;
    const extrude = app.store.doc.features.find((f) => f.type === 'extrude')!;
    return extrude.type === 'extrude' ? extrude.depth : null;
  })).toBe('=30');
  expect(errors).toEqual([]);
});

test('the sketch panel and the canvas menu open the parameter table', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.getByRole('treeitem', { name: 'Front Plane' }).click();
  await page.getByRole('tab', { name: 'Sketch' }).click();
  await page.locator('[data-cmd="sketch"]').first().click();
  const palette = page.getByRole('complementary', { name: 'Sketch palette' });
  await expect(palette).toBeVisible();
  await page.getByText('Parameters...', { exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Parameters' });
  await expect(dialog).toBeVisible();
  expect(errors).toEqual([]);
});
