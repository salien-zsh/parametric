import { expect, test } from '@playwright/test';
import { openApp, waitForFeature } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

function screenOf(page: import('@playwright/test').Page, sheetX: number, sheetY: number) {
  return page.evaluate(({ x, y }) => {
    const dw = (window as unknown as W).__parametric.drawing as unknown as { el: HTMLElement; pan: { x: number; y: number }; zoom: number };
    const r = dw.el.getBoundingClientRect();
    return [r.left + dw.pan.x + x * dw.zoom, r.top + dw.pan.y + y * dw.zoom] as [number, number];
  }, { x: sheetX, y: sheetY });
}

test('a projected view can break alignment and be reattached', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
  await page.locator('.drawing-browser .browser-row').filter({ hasText: 'Model Views' }).click();

  await page.locator('.tp-panel').getByRole('button', { name: 'Front', exact: true }).click();
  const paper = (await page.locator('.paper').boundingBox())!;
  await page.mouse.click(paper.x + paper.width * 0.45, paper.y + paper.height * 0.55);
  await expect(page.locator('.paper g[data-view]')).toHaveCount(1, { timeout: 30_000 });

  await page.locator('.tp-panel').getByRole('button', { name: 'Projected View', exact: true }).click();
  const base = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return { id: d.views[0].id, x: d.views[0].x, y: d.views[0].y };
  });
  const target = await screenOf(page, base.x + 105, base.y + 8);
  await page.mouse.move(target[0], target[1], { steps: 5 });
  await page.mouse.click(target[0], target[1]);
  await expect(page.locator('.paper g[data-view]')).toHaveCount(2, { timeout: 30_000 });

  await page.locator('.drawing-browser .browser-row').filter({ hasText: /View 2:/ }).click();
  const breakBox = page.getByRole('checkbox', { name: 'Break alignment' });
  await expect(breakBox).toBeVisible();
  await breakBox.check();
  await expect.poll(async () => page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return d.views[1].breakAlignment;
  })).toBe(true);

  // Broken: the child can leave its projection line.
  const child = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return { x: d.views[1].x, y: d.views[1].y };
  });
  const childScreen = await screenOf(page, child.x, child.y);
  await page.mouse.move(childScreen[0], childScreen[1]);
  await page.mouse.down();
  await page.mouse.move(childScreen[0], childScreen[1] - 42, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const moved = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return { base: { x: d.views[0].x, y: d.views[0].y }, child: { x: d.views[1].x, y: d.views[1].y } };
  });
  expect(Math.abs(moved.child.y - moved.base.y)).toBeGreaterThan(20);

  // Moving the base no longer carries the broken child.
  const baseScreen = await screenOf(page, moved.base.x, moved.base.y);
  await page.mouse.move(baseScreen[0], baseScreen[1]);
  await page.mouse.down();
  await page.mouse.move(baseScreen[0] + 40, baseScreen[1] + 20, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const afterBase = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return { base: { x: d.views[0].x, y: d.views[0].y }, child: { x: d.views[1].x, y: d.views[1].y } };
  });
  expect(afterBase.child.x).toBeCloseTo(moved.child.x, 1);
  expect(afterBase.child.y).toBeCloseTo(moved.child.y, 1);

  // Re-attaching snaps the child back onto the base projection line.
  await page.locator('.drawing-browser .browser-row').filter({ hasText: /View 2:/ }).click();
  await expect(breakBox).toBeVisible();
  await breakBox.uncheck();
  const attached = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return { base: { x: d.views[0].x, y: d.views[0].y }, child: { x: d.views[1].x, y: d.views[1].y }, broken: d.views[1].breakAlignment };
  });
  expect(attached.broken).toBe(false);
  expect(attached.child.y).toBeCloseTo(attached.base.y, 1);
  expect(errors).toEqual([]);
});
