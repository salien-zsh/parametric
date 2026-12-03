import { expect, test } from '@playwright/test';
import { openApp, waitForFeature } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

test('the Dimension tool picks two vertices and places a linear dimension', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await expect(page.locator('.paper svg')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.paper g[data-view]')).toHaveCount(4, { timeout: 30_000 });

  const points = await page.evaluate(async () => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing as unknown as {
      cache: Map<string, { result?: { visible: string[]; bounds?: [number, number, number, number] } }>;
      el: HTMLElement;
      pan: { x: number; y: number };
      zoom: number;
    };
    const d = a.store.doc.drawing!;
    const view = d.views.find((v) => v.kind === 'front') ?? d.views[0];
    const t0 = performance.now();
    while (!dw.cache.get(view.id)?.result?.bounds && performance.now() - t0 < 20_000) {
      await new Promise((r) => setTimeout(r, 16));
    }
    const pr = dw.cache.get(view.id)!.result!;
    const s = view.scale ?? d.scale;
    const b = pr.bounds!;
    const tx = view.x - (s * (b[0] + b[2])) / 2;
    const ty = view.y - (s * (b[1] + b[3])) / 2;
    const nums = (pr.visible[0] ?? 'M 0 0 L 1 0').match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    const toPage = (lx: number, ly: number): [number, number] => {
      const r = dw.el.getBoundingClientRect();
      return [r.left + dw.pan.x + (tx + lx * s) * dw.zoom, r.top + dw.pan.y + (ty + ly * s) * dw.zoom];
    };
    return { a: toPage(nums[0], nums[1]), b: toPage(nums[2], nums[3]), view: view.id };
  });
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:dimension'));
  await page.mouse.click(points.a[0], points.a[1]);
  await page.mouse.click(points.b[0], points.b[1]);
  await page.mouse.click((points.a[0] + points.b[0]) / 2, (points.a[1] + points.b[1]) / 2 + 60);
  await page.waitForTimeout(500);
  const added = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const dims = a.store.doc.drawing!.dimensions ?? [];
    return dims.map((d) => ({ view: d.view, length: Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) }));
  });
  expect(added).toHaveLength(1);
  expect(added[0].view).toBe(points.view);
  expect(added[0].length).toBeGreaterThan(1);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain(added[0].length.toFixed(2));
  await page.getByLabel('Tolerance for dimension').click();
  await page.getByLabel('Fit class').fill('H7');
  await page.getByLabel('Fit class').press('Tab');
  await page.getByLabel('Upper deviation').fill('0.02');
  await page.getByLabel('Upper deviation').press('Tab');
  await page.getByLabel('Lower deviation').fill('-0.01');
  await page.getByLabel('Lower deviation').press('Tab');
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain('+0.02');
  const texts = await page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' '));
  expect(texts).toContain('H7');
  expect(texts).toContain('-0.01');
  expect(texts).not.toContain('H7 +0.02/-0.01');
  const tolerance = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions![0].tolerance);
  expect(tolerance).toEqual({ upper: 0.02, lower: -0.01, fit: 'H7' });
  await page.getByRole('button', { name: 'Clear tolerance' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions![0].tolerance)).toBeUndefined();
  // A manual value can override the measured text, e.g. for a reference size.
  await page.getByLabel('Dimension text', { exact: true }).fill('60 REF');
  await page.getByLabel('Dimension text', { exact: true }).press('Tab');
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain('60 REF');
  expect(await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions![0].text)).toBe('60 REF');
  await page.getByLabel('Tolerance preset').selectOption('sym:0.02');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions![0].tolerance))
    .toEqual({ upper: 0.02, lower: -0.02 });
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain('±0.02');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});
