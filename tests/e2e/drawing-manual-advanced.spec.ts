import { expect, test } from '@playwright/test';
import { openApp, waitForFeature } from './helpers';

type W = { __parametric: any };

async function ready(page: import('@playwright/test').Page) {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await expect(page.locator('.paper g[data-view]')).toHaveCount(4, { timeout: 30_000 });
  return errors;
}

test('dragging the cutting line on the source view moves the section', async ({ page }) => {
  const errors = await ready(page);
  const paper = await page.locator('.paper').boundingBox();
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:add:section'));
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
      x: r.left + dw.pan.x + (src.x + sec.section.offset * (src.scale ?? d.scale)) * dw.zoom,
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

test('a manually placed detail view takes its window from the source view', async ({ page }) => {
  const errors = await ready(page);
  const paper = await page.locator('.paper').boundingBox();
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:add:detail'));
  await page.mouse.click(paper!.x + paper!.width * 0.8, paper!.y + paper!.height * 0.2);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.views.filter((v: any) => v.kind === 'detail').length)).toBe(1);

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
  await page.mouse.click(points.centre[0], points.centre[1]);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.drawing.detailPick?.step)).toBe('radius');
  await page.mouse.click(points.rim[0], points.rim[1]);
  await expect.poll(() => page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing;
    const v = d.views.find((q: any) => q.kind === 'detail');
    return Math.round(v.detail.radius);
  })).toBe(8);
  expect(await page.evaluate(() => (window as unknown as W).__parametric.drawing.detailPick)).toBeNull();
  expect(errors).toEqual([]);
});
