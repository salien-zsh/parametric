import { expect, test } from '@playwright/test';
import { createStandardViews, openApp, waitForFeature } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

test('new drawings use an A3 GB frame and can place a diameter dimension', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
  await expect(page.locator('.paper svg')).toBeVisible({ timeout: 30_000 });
  await createStandardViews(page);

  const setup = await page.evaluate(async () => {
    const a = (window as unknown as W).__parametric;
    const d = a.store.doc.drawing!;
    return {
      sheet: d.sheet, frame: d.frame,
      rects: [...document.querySelectorAll('.paper svg rect')].map((r) => [
        Number(r.getAttribute('x')), Number(r.getAttribute('y')), Number(r.getAttribute('width')), Number(r.getAttribute('height')),
      ]),
      texts: [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' '),
      view: (d.views.find((v) => v.kind === 'top') ?? d.views[0]).id,
      viewKind: (d.views.find((v) => v.kind === 'top') ?? d.views[0]).kind,
      edges: a.edges.filter((e) => e.type === 'circle' && e.center && e.axis && e.radius && Math.abs(e.axis[1]) > 0.999)
        .map((e) => ({ center: e.center!, radius: e.radius! })),
    };
  });
  expect(setup.sheet).toBe('A3');
  expect(setup.frame).toBe('gb');
  // Trim line, GB frame with a 25 mm binding edge, and the 180 x 56 title block.
  expect(setup.rects).toContainEqual([0, 0, 420, 297]);
  expect(setup.rects).toContainEqual([25, 5, 390, 287]);
  expect(setup.rects).toContainEqual([235, 236, 180, 56]);
  expect(setup.texts).toContain('DWG NO');
  await expect(page.getByLabel('Frame')).toHaveValue('gb');
  expect(setup.edges.length).toBeGreaterThan(0);

  const points = await page.evaluate(async ({ viewId }) => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing as unknown as {
      cache: Map<string, { result?: { bounds?: [number, number, number, number] } }>;
      el: HTMLElement;
      pan: { x: number; y: number };
      zoom: number;
      projectedCircles(v: { id: string }): { x: number; y: number; r: number }[];
    };
    const d = a.store.doc.drawing!;
    const view = d.views.find((v) => v.id === viewId)!;
    const t0 = performance.now();
    while (!dw.cache.get(view.id)?.result?.bounds && performance.now() - t0 < 20_000) {
      await new Promise((r) => setTimeout(r, 16));
    }
    const b = dw.cache.get(view.id)!.result!.bounds!;
    const s = view.scale ?? d.scale;
    const tx = view.x - (s * (b[0] + b[2])) / 2;
    const ty = view.y - (s * (b[1] + b[3])) / 2;
    const circles = dw.projectedCircles(view);
    const c = circles[0];
    // Point the label back towards the middle of the view, so the click stays
    // inside the view frame while sitting outside the circle.
    const dx = (b[0] + b[2]) / 2 - c.x, dy = (b[1] + b[3]) / 2 - c.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const rim: [number, number] = [c.x + ux * c.r, c.y + uy * c.r];
    const label: [number, number] = [c.x + ux * (c.r + 8 / s), c.y + uy * (c.r + 8 / s)];
    const toPage = (p: [number, number]): [number, number] => {
      const r = dw.el.getBoundingClientRect();
      return [r.left + dw.pan.x + (tx + p[0] * s) * dw.zoom, r.top + dw.pan.y + (ty + p[1] * s) * dw.zoom];
    };
    return { rim: toPage(rim), label: toPage(label), view: view.id, radius: c.r, circles: circles.length };
  }, { viewId: setup.view });

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:diameter'));
  await page.mouse.click(points.rim[0], points.rim[1]);
  await page.mouse.click(points.label[0], points.label[1]);
  await page.waitForTimeout(500);
  expect(points.circles).toBeGreaterThan(0);
  const dims = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions ?? []);
  expect(dims).toHaveLength(1);
  expect(dims[0].kind).toBe('diameter');
  const diameter = 2 * Math.hypot(dims[0].b[0] - dims[0].a[0], dims[0].b[1] - dims[0].a[1]);
  expect(diameter).toBeCloseTo(2 * points.radius, 6);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain('Ø');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});
