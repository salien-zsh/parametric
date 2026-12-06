import { expect, test } from '@playwright/test';
import { clickDrawingNode, openApp, waitForFeature } from './helpers';

type W = { __parametric: any };

test('the auxiliary view uses the plane chosen in the panel', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
  await clickDrawingNode(page, 'Model Views');

  const face = page.getByLabel('Auxiliary face');
  await expect.poll(() => face.locator('option').count()).toBeGreaterThan(0);
  const options = await face.locator('option').evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value));
  const chosen = options[options.length - 1];
  await face.selectOption(chosen);
  await page.locator('.tp-panel').getByRole('button', { name: 'Auxiliary View', exact: true }).click();

  const paper = (await page.locator('.paper').boundingBox())!;
  await page.mouse.click(paper.x + paper.width * 0.72, paper.y + paper.height * 0.36);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.views.filter((v: any) => v.kind === 'auxiliary').length)).toBe(1);
  const view = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing;
    const v = d.views.find((q: any) => q.kind === 'auxiliary');
    return { face: v.auxiliary?.face?.name, x: v.x, y: v.y };
  });
  expect(view.face).toBe(chosen);
  expect(view.x).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('section and detail inherit the base view the user selected', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
  await clickDrawingNode(page, 'Model Views');

  const paper = (await page.locator('.paper').boundingBox())!;
  await page.locator('.tp-panel').getByRole('button', { name: 'Front', exact: true }).click();
  await page.mouse.click(paper.x + paper.width * 0.42, paper.y + paper.height * 0.55);
  await expect(page.locator('.paper g[data-view]')).toHaveCount(1, { timeout: 30_000 });

  // A second orthographic view becomes the selected base for the section.
  await page.evaluate(() => {
    const dw = (window as unknown as W).__parametric.drawing;
    dw.addView('right', [190, 92]);
  });
  await expect(page.locator('.paper g[data-view]')).toHaveCount(2, { timeout: 30_000 });
  const right = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing;
    return d.views.find((v: any) => v.kind === 'right').id;
  });
  expect(await page.evaluate(() => (window as unknown as W).__parametric.drawing.selected)).toBe(right);

  const rightPoint = await page.evaluate((id) => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing;
    const f = dw.frames.find((q: any) => q.id === id);
    const v = a.store.doc.drawing.views.find((q: any) => q.id === id);
    const r = dw.el.getBoundingClientRect();
    return {
      x: r.left + dw.pan.x + ((f.x0 + f.x1) / 2) * dw.zoom,
      y: r.top + dw.pan.y + ((f.y0 + f.y1) / 2) * dw.zoom,
      cutX: r.left + dw.pan.x + (v.x + 9) * dw.zoom,
      cutY2: r.top + dw.pan.y + ((f.y0 + f.y1) / 2 - 18) * dw.zoom,
      rimX: r.left + dw.pan.x + ((f.x0 + f.x1) / 2 + 8) * dw.zoom,
    };
  }, right);

  await page.evaluate(() => (window as unknown as W).__parametric.drawing.startView('section', true));
  await page.mouse.click(rightPoint.cutX, rightPoint.y);
  await page.mouse.click(rightPoint.cutX, rightPoint.cutY2);
  await page.mouse.click(paper.x + paper.width * 0.72, paper.y + paper.height * 0.74);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.views.filter((v: any) => v.kind === 'section').length)).toBe(1);
  const section = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing;
    const v = d.views.find((q: any) => q.kind === 'section');
    return { source: v.section.source, offset: v.section.offset };
  });
  expect(section.source).toBe(right);
  expect(Math.abs(section.offset - 9)).toBeLessThan(0.5);

  // The same selected base seeds a detail view; draw its window before placing it.
  await page.evaluate((id) => { (window as unknown as W).__parametric.drawing.selected = id; }, right);
  await page.evaluate(() => (window as unknown as W).__parametric.drawing.startView('detail', true));
  await page.mouse.click(rightPoint.x, rightPoint.y);
  await page.mouse.click(rightPoint.rimX, rightPoint.y);
  await page.mouse.click(paper.x + paper.width * 0.82, paper.y + paper.height * 0.28);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.views.filter((v: any) => v.kind === 'detail').length)).toBe(1);
  const detailSource = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing;
    return d.views.find((v: any) => v.kind === 'detail').detail.source;
  });
  expect(detailSource).toBe(right);
  expect(await page.evaluate(() => (window as unknown as W).__parametric.drawing.pendingView)).toBeNull();
  expect(errors).toEqual([]);
});
