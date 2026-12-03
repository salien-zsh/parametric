import { expect, test } from '@playwright/test';
import { createStandardViews, openApp, waitForFeature } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

test('the Surface Roughness tool attaches a GB symbol and edits its value', async ({ page }) => {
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

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:roughness'));
  await page.mouse.click(edge.x, edge.y);
  await page.mouse.move(edge.x + 42, edge.y - 36);
  await page.waitForTimeout(300);
  await page.mouse.click(edge.x + 42, edge.y - 36);
  await page.waitForTimeout(500);
  const added = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.roughness ?? []);
  expect(added).toHaveLength(1);
  expect(added[0].view).toBe(edge.view);
  expect(added[0]).toMatchObject({ symbol: 'material', parameter: 'Ra', value: 3.2 });
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain('Ra 3.2');

  await page.getByLabel('Edit surface roughness').click();
  await page.getByLabel('Roughness value').fill('1.6');
  await page.getByLabel('Roughness value').press('Tab');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.roughness![0].value)).toBe(1.6);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain('Ra 1.6');

  await page.getByLabel('Surface symbol').selectOption('prohibited');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.roughness![0].symbol)).toBe('prohibited');
  await page.getByLabel('Roughness parameter').selectOption('Rz');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.roughness![0].parameter)).toBe('Rz');
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain('Rz 1.6');
  await page.getByLabel('Leader length').fill('-12');
  await page.getByLabel('Leader length').press('Tab');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.roughness![0].offset)).toBe(-12);
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});
