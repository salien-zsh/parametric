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
  const create = page.locator('.pm-section').filter({ hasText: 'Create View' });
  await expect(create).toBeVisible();
  await create.getByLabel('Scale').selectOption('0.5');
  await create.getByLabel('Display style').selectOption('visible');
  const paper = (await page.locator('.paper').boundingBox())!;
  await page.mouse.click(paper.x + paper.width * 0.45, paper.y + paper.height * 0.55);
  await expect(page.locator('.paper g[data-view]')).toHaveCount(1, { timeout: 30_000 });

  const added = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return { kind: d.views[0]?.kind, dims: (d.dimensions ?? []).length, scale: d.views[0]?.scale, hidden: d.views[0]?.hidden };
  });
  expect(added).toEqual({ kind: 'front', dims: 0, scale: 0.5, hidden: false });

  // Selecting a view in the tree opens only its own settings.
  await clickDrawingNode(page, /View 1: Front/);
  await expect(page.getByRole('checkbox', { name: 'Hidden lines in Front view' })).toBeVisible();
  expect(errors).toEqual([]);
});
