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

test('a view can be shortened with a break band', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.getByRole('tab', { name: 'Drawing' }).click();
  await page.locator('.drawing-browser .browser-row').filter({ hasText: 'Model Views' }).click();

  await page.locator('.model-views').getByRole('button', { name: 'Front', exact: true }).click();
  const paper = (await page.locator('.paper').boundingBox())!;
  await page.mouse.click(paper.x + paper.width * 0.42, paper.y + paper.height * 0.52);
  await expect(page.locator('.paper g[data-view]')).toHaveCount(1, { timeout: 30_000 });

  const base = await page.evaluate(() => {
    const dw = (window as unknown as W).__parametric.drawing as unknown as { frames: { id: string; x0: number; x1: number; y0: number; y1: number }[] };
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    const v = d.views[0];
    const f = dw.frames.find((q) => q.id === v.id)!;
    return { id: v.id, x: v.x, y: v.y, width: f.x1 - f.x0, height: f.y1 - f.y0 };
  });

  await page.evaluate(() => (window as unknown as W).__parametric.drawing.startBreakView());
  const source = await screenOf(page, base.x, base.y);
  await page.mouse.click(source[0], source[1]);
  const bandStart = await screenOf(page, base.x - 8, base.y);
  await page.mouse.click(bandStart[0], bandStart[1]);
  const bandEnd = await screenOf(page, base.x + 8, base.y);
  await page.mouse.move(bandEnd[0], bandEnd[1], { steps: 6 });
  await page.mouse.click(bandEnd[0], bandEnd[1]);

  await expect.poll(() => page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return d.views[0].breaks?.length ?? 0;
  })).toBe(1);
  await expect.poll(() => page.evaluate(() => {
    const dw = (window as unknown as W).__parametric.drawing as unknown as { frames: { id: string; x0: number; x1: number }[] };
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    const f = dw.frames.find((q) => q.id === d.views[0].id);
    return f ? f.x1 - f.x0 : 999;
  })).toBeLessThan(base.width - 5);
  const state = await page.evaluate(() => {
    const dw = (window as unknown as W).__parametric.drawing as unknown as { frames: { id: string; x0: number; x1: number }[] };
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    const v = d.views[0];
    const f = dw.frames.find((q) => q.id === v.id)!;
    return { break: v.breaks![0], width: f.x1 - f.x0 };
  });

  expect(state.break.orientation).toBe('horizontal');
  expect(state.break.start).toBeLessThan(state.break.end);
  expect(Math.abs(state.break.end - state.break.start)).toBeGreaterThan(10);
  expect(state.break.gap).toBeGreaterThan(0);
  // The 16 mm band is gone and only the 8 mm gap is left, so the view shortens.
  expect(state.width).toBeLessThan(base.width - 5);
  // Wavy break lines are drawn at both edges of the gap.
  const waves = await page.evaluate(() => {
    const dw = (window as unknown as W).__parametric.drawing as unknown as { sheet(): { items: { t: string; w?: number }[] } };
    return dw.sheet().items.filter((it) => it.t === 'line' && it.w === 0.5).length;
  });
  expect(waves).toBeGreaterThan(8);
  expect(errors).toEqual([]);
});
