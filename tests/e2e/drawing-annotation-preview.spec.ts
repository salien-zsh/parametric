import { expect, test } from '@playwright/test';
import { createStandardViews, openApp } from './helpers';

type W = { __parametric: import('../../src/app/app').App };
type Dw = {
  cache: Map<string, { result?: { visible: string[]; bounds?: [number, number, number, number] } }>;
  el: HTMLElement;
  pan: { x: number; y: number };
  zoom: number;
  projectedCircles(view: unknown): { x: number; y: number; r: number }[];
};

/** A front-view edge and vertex in page pixels, plus a top-view hole rim. */
async function picks(page: import('@playwright/test').Page) {
  return page.evaluate(async () => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing as unknown as Dw;
    const d = a.store.doc.drawing!;
    const front = d.views.find((v) => v.kind === 'front') ?? d.views[0];
    const top = d.views.find((v) => v.kind === 'top') ?? front;
    const t0 = performance.now();
    while (!dw.cache.get(front.id)?.result?.bounds && performance.now() - t0 < 20_000) {
      await new Promise((r) => setTimeout(r, 16));
    }
    const pr = dw.cache.get(front.id)!.result!;
    const toPage = (view: typeof front, lx: number, ly: number): [number, number] => {
      const scale = view.scale ?? d.scale;
      const box = dw.cache.get(view.id)!.result!.bounds!;
      const r = dw.el.getBoundingClientRect();
      return [
        r.left + dw.pan.x + (view.x + (lx - (box[0] + box[2]) / 2) * scale) * dw.zoom,
        r.top + dw.pan.y + (view.y + (ly - (box[1] + box[3]) / 2) * scale) * dw.zoom,
      ];
    };
    let best: { a: [number, number]; b: [number, number]; len: number } | null = null;
    const ends: [number, number][] = [];
    for (const path of pr.visible) {
      const points = [...path.matchAll(/[ML]\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)]
        .map((m) => [Number(m[1]), Number(m[2])] as [number, number]);
      ends.push(...points);
      for (let i = 0; i + 1 < points.length; i++) {
        const p = points[i], q = points[i + 1];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (!best || len > best.len) best = { a: p, b: q, len };
      }
    }
    if (!best) throw new Error('no projected edge');
    let probe: [number, number] = best.a;
    let clear = -1;
    for (let t = 0.2; t <= 0.8; t += 0.05) {
      const p: [number, number] = [best.a[0] + (best.b[0] - best.a[0]) * t, best.a[1] + (best.b[1] - best.a[1]) * t];
      const gap = Math.min(...ends.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])));
      if (gap > clear) { clear = gap; probe = p; }
    }
    const circle = dw.projectedCircles(top)[0];
    if (!circle) throw new Error('no projected hole');
    return {
      edge: toPage(front, probe[0], probe[1]),
      vertex: toPage(front, best.a[0], best.a[1]),
      circle: toPage(top, circle.x + circle.r, circle.y),
      edgeLen: best.len,
    };
  });
}

test('symbol tools share edge, vertex and circle snapping with a live leader preview', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
  await createStandardViews(page);
  const p = await picks(page);

  await page.evaluate(() => (window as unknown as W).__parametric.drawing.toggleRoughnessTool());
  await page.mouse.move(p.edge[0], p.edge[1]);
  await expect(page.locator('.drawing-hints')).toContainText('Edge');
  await expect(page.locator('.drawing-hints')).toContainText('Ra 3.2');
  await expect(page.locator('.drawing-hints svg')).toBeVisible();
  await page.mouse.click(p.edge[0], p.edge[1]);
  await page.mouse.move(p.edge[0] + 36, p.edge[1] - 30, { steps: 4 });
  await expect(page.locator('.drawing-hints')).toContainText('Ra 3.2');
  await page.mouse.click(p.edge[0] + 36, p.edge[1] - 30);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.roughness?.length ?? 0)).toBe(1);
  await expect.poll(() => page.evaluate(() => !!(window as unknown as W).__parametric.store.doc.drawing!.roughness?.[0]?.end)).toBe(true);

  await page.evaluate(() => (window as unknown as W).__parametric.drawing.toggleDatumTool());
  await page.mouse.move(p.vertex[0], p.vertex[1]);
  await expect(page.locator('.drawing-hints')).toContainText('Endpoint');
  await page.mouse.click(p.vertex[0], p.vertex[1]);
  await page.mouse.move(p.vertex[0] + 42, p.vertex[1] - 32, { steps: 4 });
  await page.mouse.click(p.vertex[0] + 42, p.vertex[1] - 32);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.datums?.length ?? 0)).toBe(1);

  await page.evaluate(() => (window as unknown as W).__parametric.drawing.toggleFrameTool());
  await page.mouse.move(p.edge[0], p.edge[1]);
  await expect(page.locator('.drawing-hints')).toContainText('Edge');
  await expect(page.locator('.drawing-hints')).toContainText('0.2');
  await page.mouse.click(p.edge[0], p.edge[1]);
  await page.mouse.move(p.edge[0] + 40, p.edge[1] - 34, { steps: 4 });
  await expect(page.locator('.drawing-hints')).toContainText('0.2');
  await page.mouse.click(p.edge[0] + 40, p.edge[1] - 34);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.featureFrames?.length ?? 0)).toBe(1);

  await page.evaluate(() => (window as unknown as W).__parametric.drawing.toggleCalloutTool());
  await page.mouse.move(p.vertex[0], p.vertex[1]);
  await expect(page.locator('.drawing-hints')).toContainText('Endpoint');
  await expect(page.locator('.drawing-hints')).toContainText('Position 0.2 A');
  await page.mouse.click(p.vertex[0], p.vertex[1]);
  await page.mouse.move(p.vertex[0] + 46, p.vertex[1] - 36, { steps: 4 });
  await expect(page.locator('.drawing-hints')).toContainText('Position 0.2 A');
  await page.mouse.click(p.vertex[0] + 46, p.vertex[1] - 36);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.callouts?.length ?? 0)).toBe(1);

  await page.evaluate(() => (window as unknown as W).__parametric.drawing.toggleCenterTool('mark'));
  await page.mouse.move(p.circle[0], p.circle[1]);
  await expect(page.locator('.drawing-hints')).toContainText('Circular edge');
  await page.mouse.click(p.circle[0], p.circle[1]);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.centerlines?.length ?? 0)).toBe(1);

  expect(errors).toEqual([]);
});
