import { type Page, expect, test } from '@playwright/test';
import { openApp } from './helpers';

async function startSketch(page: Page) {
  await page.getByRole('button', { name: /New part/ }).click();
  await page.getByRole('treeitem', { name: 'Front Plane' }).click();
  await page.getByRole('tab', { name: 'Sketch' }).click();
  await page.locator('[data-cmd="sketch"]').first().click();
  await expect(page.locator('.view-label')).toHaveText('Front');
}

test('the sketch palette appears with quick commands and finishes the sketch', async ({ page }) => {
  const errors = await openApp(page);
  await startSketch(page);
  const palette = page.getByRole('complementary', { name: 'Sketch palette' });
  await expect(palette).toBeVisible();
  await expect(palette.locator('.sk-pal-title')).toHaveText(/Sketch/);
  await expect(palette.locator('.sk-pal-status')).toContainText('No geometry yet');
  for (const name of ['Line', 'Centerline', 'Rectangle', 'Circle']) await expect(palette.getByRole('button', { name, exact: true })).toBeVisible();
  await palette.getByRole('button', { name: 'Finish Sketch' }).click();
  await expect(palette).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as { __parametric: import('../../src/app/app').App }).__parametric.sketchEditor)).toBeFalsy();
  expect(errors).toEqual([]);
});

test('palette commands arm tools, count geometry and follow construction mode', async ({ page }) => {
  const errors = await openApp(page);
  await startSketch(page);
  const palette = page.getByRole('complementary', { name: 'Sketch palette' });
  await palette.getByRole('button', { name: 'Line', exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { __parametric: import('../../src/app/app').App }).__parametric.sketchEditor?.tool?.id)).toBe('line');
  await expect(palette.getByRole('button', { name: 'Line', exact: true })).toHaveAttribute('aria-pressed', 'true');

  const box = await page.locator('canvas.gl').boundingBox();
  const x = box!.x + box!.width / 2;
  const y = box!.y + box!.height / 2;
  await page.mouse.click(x + 60, y - 60);
  await page.mouse.click(x + 200, y - 60);
  await page.keyboard.press('Escape');
  await expect(palette.locator('.sk-pal-status')).toContainText('entities');

  await palette.getByRole('checkbox', { name: 'Construction mode' }).check();
  expect(await page.evaluate(() => (window as unknown as { __parametric: import('../../src/app/app').App }).__parametric.settings.constructionMode)).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { __parametric: import('../../src/app/app').App }).__parametric.sketchEditor?.tool?.id)).toBe('line');
  await palette.getByRole('checkbox', { name: 'Construction mode' }).uncheck();

  // Collapse keeps the header but hides the commands; More reveals the snap strength.
  await palette.getByRole('button', { name: 'Collapse' }).click();
  await expect(palette.locator('.sk-pal-body')).toBeHidden();
  await palette.getByRole('button', { name: 'Collapse' }).click();
  await palette.getByRole('button', { name: 'More' }).click();
  await expect(palette.locator('.sk-pal-more')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the palette hides on exit and reappears when the sketch is reopened', async ({ page }) => {
  const errors = await openApp(page);
  await startSketch(page);
  const palette = page.getByRole('complementary', { name: 'Sketch palette' });
  await expect(palette).toBeVisible();
  await page.locator('.sk-pal-finish').click();
  await expect(palette).toBeHidden();
  // Re-entering via the model shows it again.
  await page.evaluate(() => {
    const app = (window as unknown as { __parametric: import('../../src/app/app').App }).__parametric;
    const id = app.store.doc.features.find((f) => f.type === 'sketch')!.id;
    app.editSketch(id);
  });
  await expect(palette).toBeVisible();
  expect(errors).toEqual([]);
});
