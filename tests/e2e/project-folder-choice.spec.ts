import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

test('a new project can be given a parent folder', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { desktopAPI: unknown }).desktopAPI = {
      isDesktop: true,
      projects: {
        chooseFolder: async () => ({ path: 'C:\\Custom Projects', name: 'Custom Projects' }),
        createFolder: async (name: string, root?: string) => ({ path: `${root ?? 'C:\\Default'}\\${name}`, name }),
        list: async () => [],
        read: async () => new Blob(['{}']),
        write: async (_root: string, file: string) => ({ name: file, path: file, size: 1, modified: Date.now() }),
        delete: async () => {},
      },
      workspace: { read: () => null, write: async () => true },
    };
  });
  const errors = await openApp(page);
  await expect(page.locator('.home')).toBeVisible();
  await page.locator('.home-new-project').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Project name' }).fill('Fixture Set');
  await dialog.getByRole('button', { name: 'Choose Folder' }).click();
  await expect(dialog.getByText('C:\\Custom Projects')).toBeVisible();
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Fixture Set' })).toBeVisible();
  const project = await page.evaluate(() => {
    const rows = JSON.parse(localStorage.getItem('parametric:projects') || '[]') as { name: string; path?: string }[];
    return rows.find((p) => p.name === 'Fixture Set');
  });
  expect(project?.path).toBe('C:\\Custom Projects\\Fixture Set');
  expect(errors).toEqual([]);
});
