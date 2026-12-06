import { expect, test } from '@playwright/test';
import { createStandardViews, openApp, waitForFeature } from './helpers';

type W = { __parametric: any };

async function ready(page: import('@playwright/test').Page) {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await createStandardViews(page);
  return errors;
}

test('dragging the cutting line on the source view moves the section', async ({ page }) => {
  const errors = await ready(page);
  const paper = await page.locator('.paper').boundingBox();
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:add:section'));
  await expect.poll(() => page.evaluate(() => {
    const s = (window as unknown as W).__parametric.drawing.sectionCreate;
    return s?.step === 'source' && !s.source;
  })).toBe(true);
  const cut = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const d = a.store.doc.drawing;
    const front = d.views.find((v: any) => v.kind === 'front');
    const f = a.drawing.frames.find((q: any) => q.id === front.id);
    const r = a.drawing.el.getBoundingClientRect();
    return {
      x: r.left + a.drawing.pan.x + (front.x + 12) * a.drawing.zoom,
      y: r.top + a.drawing.pan.y + ((f.y0 + f.y1) / 2) * a.drawing.zoom,
    };
  });
  await page.mouse.click(cut.x, cut.y); // choose the view to section
  await expect.poll(() => page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const s = a.drawing.sectionCreate;
    return s?.step === 'start' && !!a.store.doc.drawing.views.find((v: any) => v.id === s.source);
  })).toBe(true);
  await page.mouse.click(cut.x, cut.y); // start the cutting line
  await page.mouse.click(cut.x, cut.y - 18);
  await page.mouse.click(paper!.x + paper!.width * 0.74, paper!.y + paper!.height * 0.74);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.views.filter((v: any) => v.kind === 'section').length)).toBe(1);

  const hit = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing;
    const d = a.store.doc.drawing;
    const sec = d.views.find((v: any) => v.kind === 'section');
    const src = d.views.find((v: any) => v.id === sec.section.source);
    const f = dw.frames.find((q: any) => q.id === src.id);
    dw.selected = sec.id;
    const r = dw.el.getBoundingClientRect();
    return {
      x: r.left + dw.pan.x + (src.x + (sec.section.at?.[0] ?? sec.section.offset) * (src.scale ?? d.scale)) * dw.zoom,
      y: r.top + dw.pan.y + ((f.y0 + f.y1) / 2) * dw.zoom,
    };
  });
  await page.mouse.move(hit.x, hit.y);
  await page.mouse.down();
  await page.mouse.move(hit.x + 60, hit.y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing;
    return d.views.find((v: any) => v.kind === 'section').section.offset;
  })).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('standard views stay aligned while one of them is dragged', async ({ page }) => {
  const errors = await ready(page);
  const before = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    a.drawing.alignStandardViews();
    const d = a.store.doc.drawing;
    const pick = (k: string) => d.views.find((v: any) => v.kind === k);
    return { front: [pick('front').x, pick('front').y], top: [pick('top').x, pick('top').y], right: [pick('right').x, pick('right').y] };
  });
  expect(before.top[0]).toBeCloseTo(before.front[0], 6);
  expect(before.right[1]).toBeCloseTo(before.front[1], 6);

  const hit = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const d = a.store.doc.drawing, f = a.drawing.frames.find((q: any) => q.id === d.views.find((v: any) => v.kind === 'front').id);
    const r = a.drawing.el.getBoundingClientRect();
    return { x: r.left + a.drawing.pan.x + (f.x0 + f.x1) / 2 * a.drawing.zoom, y: r.top + a.drawing.pan.y + (f.y0 + f.y1) / 2 * a.drawing.zoom };
  });
  await page.mouse.move(hit.x, hit.y);
  await page.mouse.down();
  await page.mouse.move(hit.x + 48, hit.y, { steps: 5 });
  await page.mouse.up();
  const moved = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing;
    const pick = (k: string) => d.views.find((v: any) => v.kind === k);
    return { front: pick('front').x, top: pick('top').x, rightY: pick('right').y, rightX: pick('right').x };
  });
  expect(moved.top).toBeCloseTo(moved.front, 6);
  expect(moved.rightY).toBeCloseTo(before.right[1], 6);
  expect(moved.rightX).toBeCloseTo(before.right[0], 6);

  await page.mouse.move(hit.x + 48, hit.y);
  await page.mouse.down();
  await page.mouse.move(hit.x + 48, hit.y + 36, { steps: 5 });
  await page.mouse.up();
  const vertical = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing;
    const pick = (k: string) => d.views.find((v: any) => v.kind === k);
    return { topY: pick('top').y, rightY: pick('right').y, frontY: pick('front').y };
  });
  expect(vertical.rightY).toBeCloseTo(vertical.frontY, 6);
  expect(vertical.topY).toBeCloseTo(before.top[1], 6);
  expect(errors).toEqual([]);
});

test('baseline and chain dimensions share datum and line rules', async ({ page }) => {
  const errors = await ready(page);
  const offsets = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing as any, d = a.store.doc.drawing;
    const view = d.views.find((v: any) => v.kind === 'front');
    const pr = dw.cache.get(view.id).result;
    const s = view.scale ?? d.scale, [bx0, by0, bx1, by1] = pr.bounds;
    const points: number[][] = [];
    for (const p of pr.visible) {
      for (const part of p.split(/[MLZ]/)) {
        const m = part.trim().match(/^(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/);
        if (!m) continue;
        const q = [Number(m[1]), Number(m[2])];
        if (!points.some((r) => Math.hypot(r[0] - q[0], r[1] - q[1]) < 3)) points.push(q);
      }
      if (points.length >= 3) break;
    }
    const sheet = (q: number[]) => [view.x + (q[0] - (bx0 + bx1) / 2) * s, view.y + (q[1] - (by0 + by1) / 2) * s];
    dw.toggleDimensionSeries('baseline');
    for (const q of points.slice(0, 3)) dw.pickSeriesPoint(...sheet(q));
    dw.toggleDimensionSeries('baseline');
    dw.toggleDimensionSeries('chain');
    for (const q of points.slice(0, 3)) dw.pickSeriesPoint(...sheet(q));
    dw.toggleDimensionSeries('chain');
    return (a.store.doc.drawing.dimensions ?? []).map((dim: any) => dim.offset);
  });
  expect(offsets).toEqual([10, 18, 10, 10]);
  expect(errors).toEqual([]);
});

test('title block and change table can be shown or inserted separately', async ({ page }) => {
  const errors = await ready(page);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:titleblock'));
  expect(await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.showTitleBlock)).toBe(false);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:revisions'));
  expect(await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.showRevisionTable)).toBe(true);
  await expect.poll(() => page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return a.drawing.sheet().items.some((it: any) => it.t === 'text' && it.s === 'CHANGE NO');
  })).toBe(true);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:titleblock'));
  expect(await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.showTitleBlock)).toBe(true);
  expect(errors).toEqual([]);
});

test('a manually placed detail view takes its window from the source view', async ({ page }) => {
  const errors = await ready(page);
  const paper = await page.locator('.paper').boundingBox();
  const points = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing;
    const d = a.store.doc.drawing;
    const view = d.views.find((v: any) => v.kind === 'front');
    const pr = dw.cache.get(view.id).result;
    const s = view.scale ?? d.scale;
    const b = pr.bounds;
    const tx = view.x - (s * (b[0] + b[2])) / 2;
    const ty = view.y - (s * (b[1] + b[3])) / 2;
    const r = dw.el.getBoundingClientRect();
    const toPage = (lx: number, ly: number) => [r.left + dw.pan.x + (tx + lx * s) * dw.zoom, r.top + dw.pan.y + (ty + ly * s) * dw.zoom];
    return {
      centre: toPage((b[0] + b[2]) / 2, (b[1] + b[3]) / 2),
      rim: toPage((b[0] + b[2]) / 2 + 8, (b[1] + b[3]) / 2),
    };
  });
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:add:detail'));
  await page.mouse.click(points.centre[0], points.centre[1]);
  await page.mouse.click(points.rim[0], points.rim[1]);
  await page.mouse.click(paper!.x + paper!.width * 0.8, paper!.y + paper!.height * 0.2);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.views.filter((v: any) => v.kind === 'detail').length)).toBe(1);
  const detail = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing;
    const v = d.views.find((q: any) => q.kind === 'detail');
    return { source: v.detail.source, radius: Math.round(v.detail.radius) };
  });
  const front = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.views.find((v: any) => v.kind === 'front').id);
  expect(detail.source).toBe(front);
  expect(detail.radius).toBe(8);
  expect(await page.evaluate(() => (window as unknown as W).__parametric.drawing.pendingView)).toBeNull();
  expect(errors).toEqual([]);
});
