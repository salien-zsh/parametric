import { expect, test } from '@playwright/test';
import { openApp, waitForFeature } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

function screenOf(page: import('@playwright/test').Page, sheetX: number, sheetY: number) {
  return page.evaluate(({ x, y }) => {
    const dw = (window as unknown as W).__parametric.drawing as unknown as { el: HTMLElement; pan: { x: number; y: number }; zoom: number };
    const r = dw.el.getBoundingClientRect();
    return [r.left + dw.pan.x + x * dw.zoom, r.top + dw.pan.y + y * dw.zoom] as [number, number];
  }, { x: sheetX, y: sheetY });
}

test('a section can be cut along an arbitrary angled line', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
  await page.locator('.drawing-browser .browser-row').filter({ hasText: 'Model Views' }).click();

  await page.locator('.model-views').getByRole('button', { name: 'Front', exact: true }).click();
  const paper = (await page.locator('.paper').boundingBox())!;
  await page.mouse.click(paper.x + paper.width * 0.45, paper.y + paper.height * 0.55);
  await expect(page.locator('.paper g[data-view]')).toHaveCount(1, { timeout: 30_000 });

  const base = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return { id: d.views[0].id, x: d.views[0].x, y: d.views[0].y };
  });
  await page.evaluate(() => (window as unknown as W).__parametric.drawing.startView('section', true));
  const start = await screenOf(page, base.x, base.y);
  await page.mouse.click(start[0], start[1]);
  // Draw the line up and to the right at roughly 45 degrees.
  await page.mouse.move(start[0] + 23, start[1] - 23, { steps: 6 });
  await page.mouse.click(start[0] + 23, start[1] - 23);
  await page.mouse.click(paper.x + paper.width * 0.74, paper.y + paper.height * 0.72);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.views.filter((v) => v.kind === 'section').length)).toBe(1);
  await expect(page.locator('.paper g[data-view]')).toHaveCount(2, { timeout: 30_000 });

  const sec = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    const v = d.views.find((q) => q.kind === 'section')!;
    return { angle: v.section!.angle, at: v.section!.at, normal: v.section!.normal, line: v.section!.line, offset: v.section!.offset };
  });
  expect(sec.angle).toBeCloseTo(45, 0);
  expect(sec.at).toBeTruthy();
  const dotNL = (sec.normal![0] * sec.line![0]) + (sec.normal![1] * sec.line![1]) + (sec.normal![2] * sec.line![2]);
  expect(Math.abs(dotNL)).toBeLessThan(1e-6);

  // Dragging the angled cutting line moves its plane and marker together.
  const before = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    const v = d.views.find((q) => q.kind === 'section')!;
    return { offset: v.section!.offset, at: [...v.section!.at!] };
  });
  await page.evaluate(() => {
    const app = (window as unknown as W).__parametric;
    const d = app.store.doc.drawing!;
    app.drawing.selected = d.views.find((q) => q.kind === 'section')!.id;
  });
  const cut = await screenOf(page, base.x + before.at[0], base.y - before.at[1]);
  const arrow = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return d.views.find((q) => q.kind === 'section')!.section!.arrow!;
  });
  await page.mouse.move(cut[0], cut[1]);
  await page.mouse.down();
  await page.mouse.move(cut[0] + arrow[0] * 28, cut[1] - arrow[1] * 28, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    const v = d.views.find((q) => q.kind === 'section')!;
    return { offset: v.section!.offset, at: [...v.section!.at!] };
  });
  expect(Math.abs(after.offset - before.offset)).toBeGreaterThan(3);
  expect(Math.hypot(after.at[0] - before.at[0], after.at[1] - before.at[1])).toBeGreaterThan(3);

  // Section depth follows the panel, as Fusion's Full / Cut only / Distance options do.
  await page.locator('.browser-row').filter({ hasText: /View 2: Section/ }).click();
  await expect(page.getByLabel('Section depth')).toBeVisible();
  await page.getByLabel('Section depth').selectOption('cutOnly');
  await expect.poll(() => page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return d.views.find((q) => q.kind === 'section')!.section!.depthMode;
  })).toBe('cutOnly');
  await page.getByLabel('Section depth').selectOption('distance');
  const depth = page.getByLabel('Depth', { exact: true });
  await expect(depth).toBeVisible();
  await depth.fill('12');
  await depth.blur();
  await expect.poll(() => page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return d.views.find((q) => q.kind === 'section')!.section!.depth;
  })).toBeCloseTo(12, 1);
  expect(errors).toEqual([]);
});
