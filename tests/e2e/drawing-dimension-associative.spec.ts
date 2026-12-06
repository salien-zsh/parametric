import { expect, test } from '@playwright/test';
import { createStandardViews, openApp } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

/** The longest visible straight edge of a standard view, in page pixels. */
async function longestEdge(page: import('@playwright/test').Page, kind: 'front' | 'right', horizontal = false) {
  return page.evaluate(async ({ kind, horizontal }) => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing as unknown as {
      cache: Map<string, { result?: { visible: string[]; bounds?: [number, number, number, number] } }>;
      el: HTMLElement;
      pan: { x: number; y: number };
      zoom: number;
    };
    const d = a.store.doc.drawing!;
    const view = d.views.find((v) => v.kind === kind) ?? d.views[0];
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
    for (const path of pr.visible) {
      const points = [...path.matchAll(/[ML]\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)]
        .map((m) => [Number(m[1]), Number(m[2])] as [number, number]);
      for (let i = 0; i + 1 < points.length; i++) {
        const p = points[i], q = points[i + 1];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (horizontal && Math.abs(q[0] - p[0]) < Math.abs(q[1] - p[1]) * 2) continue;
        if (!best || len > best.len) best = { a: p, b: q, len };
      }
    }
    if (!best) throw new Error('no straight edge in projection');
    return {
      a: toPage(best.a[0], best.a[1]),
      b: toPage(best.b[0], best.b[1]),
      mid: toPage((best.a[0] + best.b[0]) / 2, (best.a[1] + best.b[1]) / 2),
      len: best.len,
    };
  }, { kind, horizontal });
}

/** Two visible front-view edges that meet at a corner, in page pixels. */
async function adjacentFrontEdges(page: import('@playwright/test').Page) {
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
    type Seg = { a: [number, number]; b: [number, number]; len: number };
    const segs: Seg[] = [];
    for (const path of pr.visible) {
      const points = [...path.matchAll(/[ML]\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)]
        .map((m) => [Number(m[1]), Number(m[2])] as [number, number]);
      for (let i = 0; i + 1 < points.length; i++) {
        const p = points[i], q = points[i + 1];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (len > 10) segs.push({ a: p, b: q, len });
      }
    }
    let pair: [Seg, Seg, [number, number]] | null = null;
    let bestLen = 0;
    for (const s1 of segs) {
      for (const s2 of segs) {
        if (s1 === s2) continue;
        const ends: [[number, number], [number, number]][] = [[s1.a, s2.a], [s1.a, s2.b], [s1.b, s2.a], [s1.b, s2.b]];
        const near = ends.find(([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 2);
        if (!near) continue;
        const u = [s1.b[0] - s1.a[0], s1.b[1] - s1.a[1]];
        const v = [s2.b[0] - s2.a[0], s2.b[1] - s2.a[1]];
        const cos = Math.abs((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)));
        const angle = Math.acos(Math.min(1, cos)) * 180 / Math.PI;
        if (angle < 35 || angle > 145) continue;
        if (s1.len + s2.len > bestLen) { bestLen = s1.len + s2.len; pair = [s1, s2, near[0]]; }
      }
    }
    if (!pair) throw new Error('no pair of adjacent edges in projection');
    const mid = (s: Seg): [number, number] => toPage((s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2);
    return { first: mid(pair[0]), second: mid(pair[1]), corner: toPage(pair[2][0], pair[2][1]) };
  });
}

test('a placed dimension follows a later model edit', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
  await createStandardViews(page);
  const edge = await longestEdge(page, 'right', true);

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:dimension'));
  await page.mouse.click(edge.a[0], edge.a[1]);
  await page.mouse.move(edge.b[0], edge.b[1]);
  await page.mouse.click(edge.b[0], edge.b[1]);
  await page.mouse.click(edge.mid[0], edge.mid[1] + 45);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions?.length ?? 0)).toBe(1);
  const before = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions![0]);
  expect(before.anchors?.length).toBe(2);
  const oldLen = Math.hypot(before.b[0] - before.a[0], before.b[1] - before.a[1]);
  expect(oldLen).toBeCloseTo(edge.len, 1);

  await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    a.store.change('Thicken the bracket', (doc) => {
      const f = doc.features.find((q) => q.id === 'f1') as unknown as { depth: number };
      f.depth = 50;
    });
  });
  await expect.poll(async () => {
    const dim = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions![0]);
    return Math.hypot(dim.b[0] - dim.a[0], dim.b[1] - dim.a[1]);
  }, { timeout: 20_000 }).toBeGreaterThan(oldLen + 10);
  expect(errors).toEqual([]);
});

test('the angle tool measures two edges and places its arc under the pointer', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
  await createStandardViews(page);
  const edges = await adjacentFrontEdges(page);

  await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    (a.drawing as unknown as { toggleDimensionTool: (mode: string) => void }).toggleDimensionTool('angular');
  });
  await page.mouse.move(edges.first[0], edges.first[1]);
  await expect(page.locator('.drawing-hints')).toContainText('Edge');
  await page.mouse.click(edges.first[0], edges.first[1]);
  await page.mouse.move(edges.second[0], edges.second[1]);
  await page.mouse.click(edges.second[0], edges.second[1]);
  await expect(page.locator('.drawing-hints svg')).toBeVisible();
  await page.mouse.click(edges.corner[0] + 55, edges.corner[1] - 55);

  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions?.length ?? 0)).toBe(1);
  const dim = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.dimensions![0]);
  expect(dim.kind).toBe('angular');
  expect(dim.lines?.length).toBe(2);
  expect(dim.offset).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});
