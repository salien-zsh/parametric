import { expect, test } from '@playwright/test';
import { createStandardViews, openApp, waitForFeature } from './helpers';
import type { DrawingDoc } from '../../src/model/types';

type W = { __parametric: import('../../src/app/app').App };

test('the Dimension tool picks two vertices and places a linear dimension', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await expect(page.locator('.paper svg')).toBeVisible({ timeout: 30_000 });
  await createStandardViews(page);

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
  await page.getByLabel('Edit dimension').click();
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
  // Editing text updates the sheet while typing, before the field loses focus.
  await page.getByLabel('Dimension text', { exact: true }).click();
  await page.getByLabel('Dimension text', { exact: true }).press('Control+A');
  await page.getByLabel('Dimension text', { exact: true }).pressSequentially('LIVE');
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' '))).toContain('LIVE');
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
  await page.getByLabel('Dimension symbol').selectOption('Ø');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions![0].prefix)).toBe('Ø');
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain('Ø60 REF');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('double-clicking a dimension edits its value in place and standard views carry no label', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await expect(page.locator('.paper svg')).toBeVisible({ timeout: 30_000 });
  await createStandardViews(page);
  const labels = await page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' '));
  expect(labels).not.toContain('FRONT');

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
    return { a: toPage(nums[0], nums[1]), b: toPage(nums[2], nums[3]) };
  });
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:dimension'));
  await page.mouse.click(points.a[0], points.a[1]);
  await page.mouse.click(points.b[0], points.b[1]);
  await page.mouse.click((points.a[0] + points.b[0]) / 2, (points.a[1] + points.b[1]) / 2 + 60);
  await page.waitForTimeout(400);
  const shown = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions![0]);
  const value = Math.hypot(shown.b[0] - shown.a[0], shown.b[1] - shown.a[1]).toFixed(2);
  const text = page.locator('.paper svg text').filter({ hasText: value }).first();
  const bb = await text.boundingBox();
  await page.mouse.dblclick(bb!.x + bb!.width / 2, bb!.y + bb!.height / 2);
  await expect(page.locator('.dim-inline')).toBeVisible();
  await page.locator('.dim-inline').fill('42');
  await page.locator('.dim-inline').press('Enter');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions![0].text)).toBe('42');
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain('42');
  expect(errors).toEqual([]);
});

test('a standard view dimension can be selected, retexted, given a symbol and a tolerance', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await expect(page.locator('.paper svg')).toBeVisible({ timeout: 30_000 });
  await createStandardViews(page);
  const target = await page.evaluate(async () => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing as unknown as {
      frames: { id: string; x0: number; y0: number; x1: number; y1: number }[];
      update: (fn: (doc: DrawingDoc) => void, label?: string) => void;
      el: HTMLElement;
      pan: { x: number; y: number };
      zoom: number;
    };
    const d = a.store.doc.drawing!;
    const view = d.views.find((v) => v.kind === 'front') ?? d.views[0];
    dw.update((doc) => {
      const v = doc.views.find((q) => q.id === view.id);
      if (v) v.dims = true;
    }, 'test standard dims');
    await new Promise((r) => setTimeout(r, 300));
    const f = dw.frames.find((q) => q.id === view.id)!;
    const r = dw.el.getBoundingClientRect();
    const x = (f.x0 + f.x1) / 2;
    const y = f.y1 + 8;
    return {
      view: view.id,
      at: [r.left + dw.pan.x + x * dw.zoom, r.top + dw.pan.y + y * dw.zoom] as [number, number],
    };
  });
  await page.mouse.click(target.at[0], target.at[1]);
  await expect(page.getByText(/Standard dimension/).first()).toBeVisible();
  await page.getByLabel('Dimension text').fill('100');
  await page.getByLabel('Dimension text').press('Tab');
  await page.getByLabel('Dimension symbol').selectOption('Ø');
  await expect.poll(() => page.evaluate((id) => {
    const a = (window as unknown as W).__parametric;
    return a.store.doc.drawing!.views.find((v) => v.id === id)?.dimFormats?.width;
  }, target.view)).toMatchObject({ text: '100', prefix: 'Ø' });
  await page.getByLabel('Tolerance preset').selectOption('sym:0.02');
  await expect.poll(() => page.evaluate((id) => {
    const a = (window as unknown as W).__parametric;
    return a.store.doc.drawing!.views.find((v) => v.id === id)?.dimFormats?.width;
  }, target.view)).toMatchObject({ tolerance: { upper: 0.02, lower: -0.02 } });
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain('Ø100');
  // Fusion lets you double-click the dimension text and retype it in place.
  await page.mouse.dblclick(target.at[0], target.at[1]);
  await expect(page.locator('.dim-inline')).toBeVisible();
  await page.locator('.dim-inline').fill('77');
  await page.locator('.dim-inline').press('Enter');
  await expect.poll(() => page.evaluate((id) => {
    const a = (window as unknown as W).__parametric;
    return a.store.doc.drawing!.views.find((v) => v.id === id)?.dimFormats?.width?.text;
  }, target.view)).toBe('77');
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain('Ø77');
  expect(errors).toEqual([]);
});
