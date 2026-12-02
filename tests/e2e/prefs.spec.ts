import { type Page, expect, test } from '@playwright/test';
import { openApp } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

const readSettings = (page: Page) => page.evaluate(() => ({
  active: (window as unknown as W).__parametric.settings,
  persisted: JSON.parse(localStorage.getItem('parametric:settings') ?? '{}'),
}));

async function openPrefs(page: Page) {
  const newPart = page.getByRole('button', { name: /New part/ });
  if (await newPart.isVisible().catch(() => false)) await newPart.click();
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('options'));
  const dialog = page.getByRole('dialog', { name: 'Preferences' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('preferences switch pages, apply without closing and cancel without saving', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openPrefs(page);
  await expect(dialog.getByRole('tab', { name: 'General' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('tab', { name: 'Privacy' })).toBeVisible();

  await dialog.getByRole('tab', { name: 'Graphics' }).click();
  await expect(dialog.getByRole('heading', { name: 'Graphics' })).toBeVisible();
  const apply = dialog.getByRole('button', { name: 'Apply' });
  await expect(apply).toBeDisabled();

  await dialog.getByLabel('Show the ViewCube').uncheck();
  await expect(apply).toBeEnabled();
  await apply.click();
  // Apply saves in place: the dialog stays open for the next change.
  await expect(dialog).toBeVisible();
  await expect(apply).toBeDisabled();
  const saved = await readSettings(page);
  expect(saved.active).toMatchObject({ showViewCube: false });
  expect(saved.persisted).toMatchObject({ showViewCube: false });

  // A change that is cancelled never reaches storage.
  await dialog.getByLabel('Show the ViewCube').check();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  const after = await readSettings(page);
  expect(after.active).toMatchObject({ showViewCube: false });
  expect(after.persisted).toMatchObject({ showViewCube: false });
  expect(errors).toEqual([]);
});

test('Escape and the close button put live changes back', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openPrefs(page);
  await dialog.getByRole('tab', { name: 'Graphics' }).click();
  await dialog.getByLabel('Show the ViewCube').uncheck();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.settings.showViewCube)).toBe(true);

  const again = await openPrefs(page);
  await again.getByRole('tab', { name: 'Graphics' }).click();
  await again.getByLabel('Show the ViewCube').uncheck();
  await again.getByRole('button', { name: 'Close' }).click();
  await expect(again).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.settings.showViewCube)).toBe(true);
  expect(errors).toEqual([]);
});

test('the search box filters categories, keeps a page selected and shows an empty state', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openPrefs(page);
  const search = dialog.getByRole('searchbox', { name: 'Search settings' });

  await search.fill('theme');
  await expect(dialog.getByRole('tab', { name: 'Appearance' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('tab', { name: 'Graphics' })).toBeHidden();
  await expect(dialog.getByRole('heading', { name: 'Theme' })).toBeVisible();

  await search.fill('zzz');
  await expect(dialog.getByText('No settings match your search.')).toBeVisible();

  await search.fill('');
  await expect(dialog.getByRole('tab', { name: 'Graphics' })).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'Appearance' })).toHaveAttribute('aria-selected', 'true');

  // Ctrl+F reaches the search box from anywhere in the dialog.
  await dialog.getByRole('tab', { name: 'General' }).click();
  await page.keyboard.press('Control+f');
  await expect(search).toBeFocused();
  expect(errors).toEqual([]);
});

test('Restore this page brings back the defaults of the visible page only', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openPrefs(page);
  await dialog.getByRole('tab', { name: 'Graphics' }).click();
  await dialog.getByLabel('Show the ViewCube').uncheck();
  await dialog.getByRole('button', { name: 'Restore this page' }).click();
  await expect(dialog.getByLabel('Show the ViewCube')).toBeChecked();
  expect(await page.evaluate(() => (window as unknown as W).__parametric.settings.showViewCube)).toBe(true);
  expect(errors).toEqual([]);
});

test('a named configuration is saved and applied from the rail', async ({ page }) => {
  const errors = await openApp(page);
  const dialog = await openPrefs(page);
  await dialog.getByLabel('Configuration name').fill('Shop floor');
  await dialog.getByRole('button', { name: 'Save as new configuration' }).click();
  await expect(dialog.getByText('1 saved')).toBeVisible();
  await expect(dialog.getByLabel('Configuration', { exact: true })).toHaveValue('Shop floor');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('parametric:profiles') ?? '[]'))).toHaveLength(1);

  await dialog.getByRole('tab', { name: 'Design' }).click();
  await dialog.getByLabel('Default units for new parts').selectOption('IPS');
  await dialog.getByRole('tab', { name: 'General' }).click();
  await dialog.getByLabel('Configuration', { exact: true }).selectOption('Shop floor');
  await dialog.getByRole('tab', { name: 'Design' }).click();
  await expect(dialog.getByLabel('Default units for new parts')).toHaveValue('MMGS');
  expect(errors).toEqual([]);
});

