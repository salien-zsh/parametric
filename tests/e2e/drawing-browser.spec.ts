import { expect, test } from '@playwright/test';
import { clickDrawingNode, openApp, waitForFeature } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

test('a drawing opens blank and views are added one by one from the model browser', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
  // Fusion's drawing workspace has one contextual ribbon tab, and the left
  // pane is just the browser: properties live on the right.
  await expect(page.getByRole('tab', { name: 'Draw', exact: true })).toBeVisible();
  await expect(page.locator('.lp-tabs')).toBeHidden();
  await expect(page.locator('.tp-panel')).toContainText('Sheet Properties');
  await expect(page.locator('.paper g[data-view]')).toHaveCount(0);
  await expect(page.locator('.browser-empty')).toContainText('No views yet');
  await clickDrawingNode(page, 'Model Views');

  // Pick an orientation in the model browser, then click where the view belongs.
  await page.locator('.model-views').getByRole('button', { name: 'Front', exact: true }).click();
  // Fusion shows a Create View panel before placement; choose scale and style there.
  const create = page.locator('.drawing-create-float .pm-section').filter({ hasText: 'Create View' });
  await expect(create).toBeVisible();
  await expect(page.locator('.lp-body').getByText('Create View')).toHaveCount(0);
  // The Drawing View panel can switch orientation from its thumbnail strip, as Fusion's dialog does.
  await create.getByRole('button', { name: 'Orientation: Top' }).click();
  await create.getByRole('button', { name: 'Orientation: Front' }).click();
  await create.getByLabel('Scale', { exact: true }).selectOption('0.5');
  await create.getByLabel('Display style').selectOption('visible');
  // Fusion confirms the panel with OK, then the view follows the pointer.
  await create.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page.locator('.drawing-create-float')).not.toBeVisible();
  const paper = (await page.locator('.paper').boundingBox())!;
  // Fusion previews the frame, name and scale at the pointer before placement.
  await page.mouse.move(paper.x + paper.width * 0.45, paper.y + paper.height * 0.55);
  await expect(page.locator('.drawing-hints svg')).toContainText('Front');
  await expect(page.locator('.drawing-hints svg')).toContainText('1:2');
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
  await expect(page.locator('.tp-panel')).toContainText('View Properties');

  // Fusion Rotate keeps a floating dialog open; Cancel rolls the preview back.
  await page.locator('[data-cmd="drawing:rotate"]').click();
  const rotate = page.locator('.drawing-transform-float');
  await expect(rotate).toBeVisible();
  await rotate.getByRole('button', { name: '90° CW', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.views[0].rotation)).toBe(90);
  await rotate.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.views[0].rotation)).toBeUndefined();

  // Fusion Move panel: typing a distance updates the view live; Cancel restores it.
  await page.locator('[data-cmd="drawing:move"]').click();
  const move = page.locator('.drawing-transform-float');
  await expect(move).toBeVisible();
  const startX = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.views[0].x);
  await move.getByLabel('X distance').fill('120');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.views[0].x)).toBe(120);
  await move.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.views[0].x)).toBe(startX);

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

  // Rotate View turns the geometry and its frame on the sheet, but not the label.
  await page.getByLabel('Rotation', { exact: true }).selectOption('90');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.views[0].rotation)).toBe(90);
  await expect(page.locator('.paper g[data-view] g[transform^="rotate(90 "]').first()).toBeVisible();
  await expect(page.locator('.drawing-browser .browser-row').filter({ hasText: '90°' })).toBeVisible();
  await page.getByLabel('Rotation', { exact: true }).selectOption('0');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.views[0].rotation)).toBeUndefined();

  // Breakout View cuts a dragged region into the view and masks its front face.
  await page.locator('.tp-panel').getByRole('button', { name: 'Breakout view', exact: true }).click();
  await page.mouse.move(paper.x + paper.width * 0.43, paper.y + paper.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(paper.x + paper.width * 0.47, paper.y + paper.height * 0.57, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.views[0].breakouts?.length ?? 0)).toBe(1);
  await expect(page.locator('.paper g[data-view] rect[fill="#fff"]')).toHaveCount(1);
  await expect(page.locator('.drawing-browser .browser-row').filter({ hasText: 'Breakout' })).toBeVisible();

  // Fusion folders fold: collapsing Drawing Resources hides its rows, clicking again restores them.
  const resources = page.locator('.drawing-browser .browser-folder').filter({ hasText: 'Drawing Resources' });
  await resources.click();
  await expect(page.locator('.drawing-browser .browser-row').filter({ hasText: 'Sheet Format' })).toHaveCount(0);
  await resources.click();
  await expect(page.locator('.drawing-browser .browser-row').filter({ hasText: 'Sheet Format' })).toBeVisible();
  expect(errors).toEqual([]);
});

