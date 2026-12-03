import { expect, test } from '@playwright/test';
import { createStandardViews, openApp, waitForFeature } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

test('the Datum and Feature Control Frame tools annotate a GB drawing', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await expect(page.locator('.paper svg')).toBeVisible({ timeout: 30_000 });
  await createStandardViews(page);

  const edge = await page.evaluate(async () => {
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
    const mid: [number, number] = [(nums[0] + nums[2]) / 2, (nums[1] + nums[3]) / 2];
    const r = dw.el.getBoundingClientRect();
    return {
      x: r.left + dw.pan.x + (tx + mid[0] * s) * dw.zoom,
      y: r.top + dw.pan.y + (ty + mid[1] * s) * dw.zoom,
      view: view.id,
    };
  });

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:datum'));
  await page.mouse.click(edge.x, edge.y);
  await page.mouse.click(edge.x + 44, edge.y - 34);
  await page.waitForTimeout(500);
  const datum = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.datums ?? []);
  expect(datum).toHaveLength(1);
  expect(datum[0]).toMatchObject({ view: edge.view, label: 'A' });

  await page.getByLabel('Edit datum').click();
  await page.getByLabel('Datum letter').fill('b');
  await page.getByLabel('Datum letter').press('Tab');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.datums![0].label)).toBe('B');
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain('B');

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:frame'));
  await page.mouse.click(edge.x, edge.y);
  await page.mouse.click(edge.x + 44, edge.y - 34);
  await page.waitForTimeout(500);
  const frame = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.featureFrames ?? []);
  expect(frame).toHaveLength(1);
  expect(frame[0]).toMatchObject({ view: edge.view, symbol: 'position', tolerance: 0.2, diameter: true, datum: 'A' });

  await page.getByLabel('Edit feature control frame').click();
  await page.getByLabel('Geometric characteristic').selectOption('flatness');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.featureFrames![0].symbol)).toBe('flatness');
  await page.getByLabel('Tolerance value').fill('0.5');
  await page.getByLabel('Tolerance value').press('Tab');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.featureFrames![0].tolerance)).toBe(0.5);
  await page.getByLabel('Datum references').fill('a|c');
  await page.getByLabel('Datum references').press('Tab');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.featureFrames![0].datum)).toBe('A|C');
  await page.getByLabel('Cylindrical tolerance zone').uncheck();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.featureFrames![0].diameter)).toBe(false);

  await page.getByLabel('Material condition').selectOption('maximum');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.featureFrames![0].modifier)).toBe('maximum');
  await page.getByLabel('Datum modifier').selectOption('maximum');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.featureFrames![0].datumModifier)).toBe('maximum');

  await page.getByLabel('Composite frame (second row)').check();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.featureFrames![0].rows?.length)).toBe(1);
  await page.getByLabel('Second row tolerance').fill('0.05');
  await page.getByLabel('Second row tolerance').press('Tab');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.featureFrames![0].rows![0].tolerance)).toBe(0.05);
  await page.getByLabel('Second row material condition').selectOption('minimum');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.featureFrames![0].rows![0].modifier)).toBe('minimum');
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain('0.05');

  await page.getByLabel('Composite frame (second row)').uncheck();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.featureFrames![0].rows)).toBeUndefined();

  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});
