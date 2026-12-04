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

test('Draw the Fusion Drawing panel names and view commands', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.getByRole('tab', { name: 'Drawing' }).click();
  for (const name of ['Create', 'Annotate', 'Tables', 'Export']) {
    await expect(page.getByRole('tab', { name, exact: true })).toBeVisible();
  }
  await page.getByRole('tab', { name: 'Create', exact: true }).click();
  for (const name of ['Base View', 'Projected View', 'Section View', 'Detail View', 'Auxiliary View', 'Break View', 'Create Sketch']) {
    await expect(page.getByRole('button', { name: new RegExp(name) }).first()).toBeVisible();
  }
  await page.getByRole('tab', { name: 'Annotate', exact: true }).click();
  for (const name of ['Geometry', 'Dimensions', 'Text', 'Symbols']) {
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  }
  for (const name of ['Text', 'Leader Text', 'Weld Symbol', 'Revision Cloud']) {
    await expect(page.locator('.cm-tools').getByRole('button', { name, exact: true })).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('Create Sketch draws paper-space line work and ends with Esc', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.getByRole('tab', { name: 'Drawing' }).click();
  await page.getByRole('tab', { name: 'Create', exact: true }).click();

  await page.getByRole('button', { name: 'Create Sketch', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.drawing.sketchTool)).toBe('line');

  await page.evaluate(() => (window as unknown as W).__parametric.drawing.setSketchTool('rectangle'));
  const a = await screenOf(page, 120, 100);
  await page.mouse.click(a[0], a[1]);
  const b = await screenOf(page, 180, 140);
  await page.mouse.move(b[0], b[1], { steps: 5 });
  await page.mouse.click(b[0], b[1]);
  await expect.poll(() => page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return d.sketches?.[0]?.entities.length ?? 0;
  })).toBe(1);

  await page.evaluate(() => (window as unknown as W).__parametric.drawing.setSketchTool('circle'));
  const c = await screenOf(page, 250, 100);
  await page.mouse.click(c[0], c[1]);
  const rim = await screenOf(page, 262, 100);
  await page.mouse.click(rim[0], rim[1]);
  await expect.poll(() => page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return d.sketches?.[0]?.entities.length ?? 0;
  })).toBe(2);

  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.drawing.sketchTool)).toBe(null);
  const entities = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return d.sketches?.[0]?.entities ?? [];
  });
  expect(entities[0]).toMatchObject({ kind: 'rectangle', a: [120, 100], b: [180, 140] });
  expect(entities[1]).toMatchObject({ kind: 'circle', c: [250, 100], r: 12 });
  expect(errors).toEqual([]);
});
