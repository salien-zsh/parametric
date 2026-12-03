import { type Page, expect } from '@playwright/test';

/** Opens the app and returns collected errors. */
export async function openApp(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/js\.puter\.com|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  return errors;
}

export async function canvasCenter(page: Page) {
  const box = (await page.locator('canvas.gl').boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

/** Waits until the geometry engine has rebuilt and the tree shows a feature. */
export async function waitForFeature(page: Page, name: string) {
  await expect(page.getByRole('treeitem', { name })).toBeVisible();
  await expect(page.locator('.loading-kernel')).toHaveCount(0, { timeout: 30_000 });
}

/** Opening a drawing leaves it blank; this opts into the four standard views. */
export async function createStandardViews(page: Page) {
  await page.evaluate(async () => {
    type A = { bbox: unknown; whenBuilt(): Promise<void>; drawing: { relayout(): void } };
    const app = (window as unknown as { __parametric: A }).__parametric;
    if (!app.bbox) await app.whenBuilt();
    app.drawing.relayout();
  });
  await expect(page.locator('.paper g[data-view]')).toHaveCount(4, { timeout: 30_000 });
}

/** Clicks a node in the Inventor-style drawing browser. */
export async function clickDrawingNode(page: Page, name: string | RegExp) {
  await page.locator('.drawing-browser .browser-row').filter({ hasText: name }).first().click();
}

export async function chooseTheme(page: Page, theme: 'Light' | 'Dark' | 'System') {
  await page.getByRole('menubar').getByRole('menuitem', { name: 'View' }).click();
  await page.getByRole('menuitem', { name: 'Theme' }).click();
  await page.getByRole('menuitemradio', { name: `${theme} Theme` }).click();
}
