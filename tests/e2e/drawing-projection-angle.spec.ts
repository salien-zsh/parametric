import { expect, test } from '@playwright/test';
import { clickDrawingNode, openApp, waitForFeature } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

function screenOf(page: import('@playwright/test').Page, sheetX: number, sheetY: number) {
  return page.evaluate(({ x, y }) => {
    const dw = (window as unknown as W).__parametric.drawing as unknown as { el: HTMLElement; pan: { x: number; y: number }; zoom: number };
    const r = dw.el.getBoundingClientRect();
    return [r.left + dw.pan.x + x * dw.zoom, r.top + dw.pan.y + y * dw.zoom] as [number, number];
  }, { x: sheetX, y: sheetY });
}

async function openDrawing(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
}

test('first angle puts a projected view on the opposite sheet side', async ({ page }) => {
  const errors = await openApp(page);
  await openDrawing(page);

  await page.getByLabel('Projection angle').selectOption('first');
  const first = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.projectionAngle);
  expect(first).toBe('first');
  await clickDrawingNode(page, 'Model Views');

  await page.locator('.tp-panel').getByRole('button', { name: 'Front', exact: true }).click();
  const paper = (await page.locator('.paper').boundingBox())!;
  await page.mouse.click(paper.x + paper.width * 0.45, paper.y + paper.height * 0.55);
  await expect(page.locator('.paper g[data-view]')).toHaveCount(1, { timeout: 30_000 });

  await page.locator('.tp-panel').getByRole('button', { name: 'Projected View', exact: true }).click();
  const base = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return { id: d.views[0].id, x: d.views[0].x, y: d.views[0].y };
  });
  const target = await screenOf(page, base.x + 105, base.y + 12);
  await page.mouse.move(target[0], target[1], { steps: 5 });
  await expect(page.locator('.drawing-hints')).toContainText('Left');
  await page.mouse.click(target[0], target[1]);

  const projected = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    const v = d.views[1];
    return { kind: v?.kind, parent: v?.parent, projection: v?.projection, x: v?.x, y: v?.y, scale: v?.scale };
  });
  expect(projected.kind).toBe('left');
  expect(projected.projection).toBe('right');
  expect(projected.parent).toBe(base.id);
  expect(projected.x!).toBeGreaterThan(base.x);

  // The projected view inherits the base scale, and follows a later change.
  await page.locator('.browser-row').filter({ hasText: /View 1:/ }).click();
  const viewScale = page.getByLabel('View scale');
  await expect(viewScale).toBeVisible();
  await viewScale.selectOption('0.5');
  await expect.poll(async () => page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return d.views[1]?.scale;
  })).toBe(0.5);
  expect(errors).toEqual([]);
});

test('auto standard views follow the first angle convention', async ({ page }) => {
  const errors = await openApp(page);
  await openDrawing(page);
  await page.getByLabel('Projection angle').selectOption('first');
  await page.getByRole('button', { name: 'Auto create standard views' }).first().click();
  await expect(page.locator('.paper g[data-view]')).toHaveCount(4, { timeout: 30_000 });

  const layout = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    const by = Object.fromEntries(d.views.map((v) => [v.kind, { x: v.x, y: v.y }]));
    return by as Record<string, { x: number; y: number }>;
  });
  expect(layout.top.y).toBeGreaterThan(layout.front.y);
  expect(layout.right.x).toBeLessThan(layout.front.x);
  expect(errors).toEqual([]);
});
