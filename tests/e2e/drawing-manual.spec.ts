import { expect, test } from '@playwright/test';
import { openApp, waitForFeature } from './helpers';

type W = { __parametric: any };

test('view commands wait for a click, and auto placement can be switched on', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await expect(page.locator('.paper g[data-view]')).toHaveCount(4, { timeout: 30_000 });

  const count = () => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.views.length);
  const before = await count();
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:add:top'));
  await page.waitForTimeout(300);
  expect(await count()).toBe(before);

  const box = await page.locator('.paper').boundingBox();
  await page.mouse.click(box!.x + box!.width * 0.72, box!.y + box!.height * 0.26);
  await expect.poll(count).toBe(before + 1);
  const added = await page.evaluate(() => {
    const views = (window as unknown as W).__parametric.store.doc.drawing.views;
    return views[views.length - 1];
  });
  expect(added.kind).toBe('top');

  await page.getByLabel('Place views automatically').check();
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:add:front'));
  await expect.poll(count).toBe(before + 2);
  expect(errors).toEqual([]);
});

test('centreline and centre mark tools add manual annotations', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await expect(page.locator('.paper g[data-view]')).toHaveCount(4, { timeout: 30_000 });

  const points = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing;
    const d = a.store.doc.drawing;
    const view = d.views.find((v: any) => v.kind === 'front') ?? d.views[0];
    const pr = dw.cache.get(view.id).result;
    const s = view.scale ?? d.scale;
    const b = pr.bounds;
    const tx = view.x - (s * (b[0] + b[2])) / 2;
    const ty = view.y - (s * (b[1] + b[3])) / 2;
    const nums = (pr.visible[0] ?? 'M 0 0 L 1 0').match(/-?\d+(?:\.\d+)?/g).map(Number);
    const toPage = (lx: number, ly: number): [number, number] => {
      const r = dw.el.getBoundingClientRect();
      return [r.left + dw.pan.x + (tx + lx * s) * dw.zoom, r.top + dw.pan.y + (ty + ly * s) * dw.zoom];
    };
    const c = dw.projectedCircles(view)[0];
    return {
      a: toPage(nums[0], nums[1]),
      b: toPage(nums[2], nums[3]),
      rim: c ? toPage(c.x + c.r, c.y) : null,
    };
  });

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:centerline'));
  await page.mouse.click(points.a[0], points.a[1]);
  await page.mouse.click(points.b[0], points.b[1]);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.centerlines.length)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.centerlines[0].kind)).toBe('line');

  if (points.rim) {
    await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:centermark'));
    await page.mouse.click(points.rim[0], points.rim[1]);
    await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.centerlines.length)).toBe(2);
    expect(await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.centerlines[1].kind)).toBe('mark');
  }
  expect(errors).toEqual([]);
});
