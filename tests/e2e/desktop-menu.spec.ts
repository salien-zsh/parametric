import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

type Probe = {
  desktopAPI: {
    isDesktop?: boolean;
    info(): Promise<{ userData: string; partsDir: string; version: string; port: number }>;
    openExternal(url: string): Promise<void>;
    quit?(): Promise<void>;
    openPartsFolder?(): Promise<string>;
    updates?: { check(): Promise<boolean>; state(): Promise<unknown>; install(): Promise<boolean>; onStatus(fn: (s: unknown) => void): () => void };
  };
  __desktopCalls?: string[];
};

// The desktop shell hides its native menu row, so the app's own menu row has to
// carry what users still need from it: Exit, Check for Updates, the parts folder
// and the installed version.
test('desktop menus absorb the hidden native menu row', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Probe;
    w.__desktopCalls = [];
    const push = (s: string) => w.__desktopCalls!.push(s);
    w.desktopAPI = {
      isDesktop: true,
      info: async () => ({ userData: '/data', partsDir: '/data/parts', version: '9.9.9', port: 1 }),
      openExternal: async () => {},
      quit: async () => { push('quit'); },
      openPartsFolder: async () => { push('parts'); return '/data/parts'; },
      updates: {
        check: async () => { push('updates'); return true; },
        state: async () => ({ status: 'idle' }),
        install: async () => true,
        onStatus: () => () => {},
      },
    };
  });

  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);

  const fileItem = (label: string) =>
    page.locator('.menu[role="menu"] [role="menuitem"]', { hasText: label }).first();

  await page.getByRole('menuitem', { name: 'File', exact: true }).click();
  await expect(fileItem('Exit')).toBeVisible();
  await fileItem('Exit').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Probe).__desktopCalls)).toContain('quit');

  await page.getByRole('menuitem', { name: 'Help', exact: true }).click();
  await expect(fileItem('Check for Updates…')).toBeVisible();
  await expect(fileItem('Open Parts Folder')).toBeVisible();
  await fileItem('Check for Updates…').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Probe).__desktopCalls)).toContain('updates');

  await page.getByRole('menuitem', { name: 'Help', exact: true }).click();
  await fileItem('Open Parts Folder').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Probe).__desktopCalls)).toContain('parts');

  await page.getByRole('menuitem', { name: 'Help', exact: true }).click();
  await fileItem('About Parametric').click();
  await expect(page.getByRole('heading', { name: 'About Parametric' })).toBeVisible();
  await expect(page.getByText('Version 9.9.9')).toBeVisible();

  expect(errors).toEqual([]);
});
