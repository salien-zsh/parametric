import { expect, test } from '@playwright/test';
import { clickDrawingNode, openApp, waitForFeature } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

test('a drawing opens blank and views are added one by one from the model browser', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.getByRole('tab', { name: 'Drawing' }).click();

  // Nothing is projected until the user asks for it.
  await expect(page.locator('.paper g[data-view]')).toHaveCount(0);
  await expect(page.locator('.browser-empty')).toContainText('No views yet');
  await clickDrawingNode(page, 'Model Views');

  // Pick an orientation in the model browser, then click where the view belongs.
  await page.locator('.model-views').getByRole('button', { name: 'Front', exact: true }).click();
  // Fusion shows a Create View panel before placement; choose scale and style there.
  const create = page.locator('.drawing-create-float .pm-section').filter({ hasText: 'Create View' });
  await expect(create).toBeVisible();
  await expect(page.locator('.lp-body').getByText('Create View')).toHaveCount(0);
  await create.getByLabel('Scale', { exact: true }).selectOption('0.5');
  await create.getByLabel('Display style').selectOption('visible');
  const paper = (await page.locator('.paper').boundingBox())!;
  await page.mouse.click(paper.x + paper.width * 0.45, paper.y + paper.height * 0.55);
  await expect(page.locator('.paper g[data-view]')).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator('.drawing-create-float')).not.toBeVisible();

  const added = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return { kind: d.views[0]?.kind, dims: (d.dimensions ?? []).length, scale: d.views[0]?.scale, hidden: d.views[0]?.hidden, style: d.views[0]?.displayStyle };
  });
  expect(added).toEqual({ kind: 'front', dims: 0, scale: 0.5, hidden: false, style: 'visible' });

  // Selecting a view in the tree opens only its own settings.
  await clickDrawingNode(page, /View 1: Front/);
  await expect(page.getByLabel('Display style in Front view')).toHaveValue('visible');

  // A custom Fusion scale is typed as a ratio and drives the view scale.
  await page.getByLabel('Custom scale').fill('1:2.5');
  await page.getByLabel('Custom scale').press('Tab');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.views[0].scale)).toBeCloseTo(0.4);
  await expect(page.getByLabel('View scale')).toHaveValue('0.4');
  await page.getByLabel('Custom scale').fill('');
  await page.getByLabel('Custom scale').press('Tab');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.views[0].scale)).toBeUndefined();

  // The browser eye hides a view without deleting it, and brings it back.
  await page.getByRole('button', { name: 'Hide Front view' }).click();
  await expect(page.locator('.paper g[data-view]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show Front view' })).toBeVisible();
  await page.getByRole('button', { name: 'Show Front view' }).click();
  await expect(page.locator('.paper g[data-view]')).toHaveCount(1);

  // Fusion folders fold: collapsing Drawing Resources hides its rows, clicking again restores them.
  const resources = page.locator('.drawing-browser .browser-folder').filter({ hasText: 'Drawing Resources' });
  await resources.click();
  await expect(page.locator('.drawing-browser .browser-row').filter({ hasText: 'Sheet Format' })).toHaveCount(0);
  await resources.click();
  await expect(page.locator('.drawing-browser .browser-row').filter({ hasText: 'Sheet Format' })).toBeVisible();
  expect(errors).toEqual([]);
});
