import { expect, test } from '@playwright/test';
import { createStandardViews, openApp } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

/** A long visible edge of the front view, positioned in page pixels. */
async function frontEdge(page: import('@playwright/test').Page) {
  return page.evaluate(async () => {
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
    const toPage = (lx: number, ly: number): [number, number] => {
      const r = dw.el.getBoundingClientRect();
      return [r.left + dw.pan.x + (tx + lx * s) * dw.zoom, r.top + dw.pan.y + (ty + ly * s) * dw.zoom];
    };
    let best: { a: [number, number]; b: [number, number]; len: number } | null = null;
    const ends: [number, number][] = [];
    for (const path of pr.visible) {
      // Arc commands carry flags between their radii; only M/L points form straight edges.
      const points = [...path.matchAll(/[ML]\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)]
        .map((m) => [Number(m[1]), Number(m[2])] as [number, number]);
      ends.push(...points);
      for (let i = 0; i + 1 < points.length; i++) {
        const p = points[i], q = points[i + 1];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (!best || len > best.len) best = { a: p, b: q, len };
      }
    }
    if (!best) throw new Error('no straight edge in projection');
    // Pick a spot on the edge that is not near any projected vertex, so the
    // deliberate hover exercises the whole-edge highlight rather than a snap.
    let probe: [number, number] = best.a;
    let clear = -1;
    for (let t = 0.15; t <= 0.85; t += 0.05) {
      const p: [number, number] = [best.a[0] + (best.b[0] - best.a[0]) * t, best.a[1] + (best.b[1] - best.a[1]) * t];
      const gap = Math.min(...ends.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])));
      if (gap > clear) { clear = gap; probe = p; }
    }
    return { a: toPage(best.a[0], best.a[1]), b: toPage(best.b[0], best.b[1]), probe: toPage(probe[0], probe[1]), len: best.len };
  });
}

test('hovering shows endpoint and edge snaps, and the dimension line follows the pointer', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
  await createStandardViews(page);
  const edge = await frontEdge(page);

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:dimension'));
  await page.mouse.move(edge.a[0], edge.a[1]);
  await expect(page.locator('.drawing-hints')).toContainText('Endpoint');

  await page.mouse.click(edge.a[0], edge.a[1]);
  await page.mouse.move(edge.b[0], edge.b[1]);
  await page.mouse.click(edge.b[0], edge.b[1]);
  await page.mouse.move((edge.a[0] + edge.b[0]) / 2, (edge.a[1] + edge.b[1]) / 2 + 60);
  await expect(page.locator('.drawing-hints svg')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions?.length ?? 0)).toBe(0);

  await page.mouse.click((edge.a[0] + edge.b[0]) / 2, (edge.a[1] + edge.b[1]) / 2 + 60);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions?.length ?? 0)).toBe(1);
  const dim = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions![0]);
  expect(Math.hypot(dim.b[0] - dim.a[0], dim.b[1] - dim.a[1])).toBeCloseTo(edge.len, 1);
  expect(dim.offset).not.toBe(0);
  // Finish the dimension command before manipulating a placed dimension.
  await page.keyboard.press('Escape');

  const line = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing as unknown as {
      cache: Map<string, { result?: { bounds?: [number, number, number, number] } }>;
      el: HTMLElement;
      pan: { x: number; y: number };
      zoom: number;
    };
    const drawing = a.store.doc.drawing!;
    const dim = drawing.dimensions![0];
    const view = drawing.views.find((v) => v.id === dim.view)!;
    const b = dw.cache.get(view.id)!.result!.bounds!;
    const s = view.scale ?? drawing.scale;
    const p1: [number, number] = [view.x + (dim.a[0] - (b[0] + b[2]) / 2) * s, view.y + (dim.a[1] - (b[1] + b[3]) / 2) * s];
    const p2: [number, number] = [view.x + (dim.b[0] - (b[0] + b[2]) / 2) * s, view.y + (dim.b[1] - (b[1] + b[3]) / 2) * s];
    const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const q1: [number, number] = [p1[0] + nx * dim.offset, p1[1] + ny * dim.offset];
    const q2: [number, number] = [p2[0] + nx * dim.offset, p2[1] + ny * dim.offset];
    const r = dw.el.getBoundingClientRect();
    const screen = (p: [number, number]): [number, number] => [r.left + dw.pan.x + p[0] * dw.zoom, r.top + dw.pan.y + p[1] * dw.zoom];
    return { mid: screen([(q1[0] + q2[0]) / 2, (q1[1] + q2[1]) / 2]), offset: dim.offset };
  });
  await page.mouse.move(line.mid[0], line.mid[1]);
  await expect(page.locator('.drawing-hints svg')).toBeVisible();
  await page.mouse.down();
  await page.mouse.move(line.mid[0] + 18, line.mid[1] + 18, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions![0].offset)).not.toBe(line.offset);
  expect(errors).toEqual([]);
});

test('clicking an edge dimensions the whole edge without a second point', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
  await createStandardViews(page);
  const edge = await frontEdge(page);
  const along: [number, number] = edge.probe;

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:dimension'));
  await page.mouse.move(along[0], along[1]);
  await expect(page.locator('.drawing-hints')).toContainText('Edge');
  await page.mouse.click(along[0], along[1]);
  expect(await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions?.length ?? 0)).toBe(0);

  await page.mouse.move(along[0], along[1] + 50);
  await page.mouse.click(along[0], along[1] + 50);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions?.length ?? 0)).toBe(1);
  const dim = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions![0]);
  expect(Math.hypot(dim.b[0] - dim.a[0], dim.b[1] - dim.a[1])).toBeCloseTo(edge.len, 1);
  expect(errors).toEqual([]);
});
