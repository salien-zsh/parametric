import { expect, test } from '@playwright/test';
import { createStandardViews, openApp, waitForFeature } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

async function openDrawing(page: import('@playwright/test').Page) {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.getByRole('tab', { name: 'Drawing' }).click();
  await page.getByRole('tab', { name: 'Annotate', exact: true }).click();
  return errors;
}

async function sheetPoint(page: import('@playwright/test').Page, x: number, y: number) {
  return page.evaluate(({ x, y }) => {
    const dw = (window as unknown as W).__parametric.drawing as unknown as {
      el: HTMLElement; pan: { x: number; y: number }; zoom: number;
    };
    const r = dw.el.getBoundingClientRect();
    return [r.left + dw.pan.x + x * dw.zoom, r.top + dw.pan.y + y * dw.zoom] as [number, number];
  }, { x, y });
}

async function firstGeometryPoint(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const path = document.querySelector('.paper g[data-view] path') as SVGPathElement | null;
    if (!path) return null;
    const local = path.getPointAtLength(0);
    const ctm = path.getScreenCTM();
    if (!ctm) return null;
    return [local.x * ctm.a + local.y * ctm.c + ctm.e, local.x * ctm.b + local.y * ctm.d + ctm.f] as [number, number];
  });
}

test('Text places an editable note on the sheet', async ({ page }) => {
  const errors = await openDrawing(page);
  await page.locator('.cm-tools').getByRole('button', { name: 'Text', exact: true }).click();
  const [x, y] = await sheetPoint(page, 48, 55);
  await page.mouse.click(x, y);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.texts?.length ?? 0)).toBe(1);

  const field = page.getByLabel('Text content 1', { exact: true });
  await expect(field).toBeVisible();
  await field.fill('NOTE A');
  await field.press('Tab');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.texts![0].text)).toBe('NOTE A');
  await expect(page.locator('.paper svg text').filter({ hasText: 'NOTE A' })).toHaveCount(1);

  // Height and angle are persistent sheet properties.
  await page.getByLabel('Text height 1', { exact: true }).fill('6');
  await page.getByLabel('Text height 1', { exact: true }).press('Tab');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.texts![0].height)).toBe(6);
  expect(errors).toEqual([]);
});

test('Leader Text keeps a leader to the picked projected point', async ({ page }) => {
  const errors = await openDrawing(page);
  await createStandardViews(page);
  await page.locator('.cm-tools').getByRole('button', { name: 'Leader Text', exact: true }).click();

  const point = await firstGeometryPoint(page);
  expect(point).toBeTruthy();
  await page.mouse.click(point![0], point![1]);
  const [x, y] = await sheetPoint(page, 210, 30);
  await page.mouse.click(x, y);

  const state = await page.evaluate(() => {
    const note = (window as unknown as W).__parametric.store.doc.drawing!.texts?.[0];
    return note ? { text: note.text, leader: !!note.leader, view: note.leader?.view } : null;
  });
  expect(state).toMatchObject({ text: 'Text', leader: true });
  expect(state?.view).toBeTruthy();
  expect(errors).toEqual([]);
});

test('Revision Cloud drags a cloud around the changed region', async ({ page }) => {
  const errors = await openDrawing(page);
  await page.locator('.cm-tools').getByRole('button', { name: 'Revision Cloud', exact: true }).click();
  const [x1, y1] = await sheetPoint(page, 40, 35);
  const [x2, y2] = await sheetPoint(page, 95, 75);
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 8 });
  await page.mouse.up();

  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.revisions?.length ?? 0)).toBe(1);
  const cloud = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.revisions![0]);
  expect(cloud).toMatchObject({ x: 40, y: 35, w: 55, h: 40 });
  await expect(page.getByLabel('Revision cloud label 1')).toBeVisible();
  expect(errors).toEqual([]);
});

test('text notes can be picked, dragged and deleted on the sheet', async ({ page }) => {
  const errors = await openDrawing(page);
  await page.locator('.cm-tools').getByRole('button', { name: 'Text', exact: true }).click();
  const [x, y] = await sheetPoint(page, 48, 55);
  await page.mouse.click(x, y);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.texts?.length ?? 0)).toBe(1);

  await page.mouse.click(x, y);
  const selected = await page.evaluate(() => (window as unknown as W).__parametric.drawing.selectedText as string | null);
  expect(selected).toBeTruthy();
  expect(await page.locator('.view-sel').isHidden()).toBe(false);

  const [x2, y2] = await sheetPoint(page, 68, 60);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => {
    const note = (window as unknown as W).__parametric.store.doc.drawing!.texts![0];
    return { x: Math.round(note.x), y: Math.round(note.y) };
  })).toEqual({ x: 68, y: 60 });

  await page.keyboard.press('Delete');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.texts?.length ?? 0)).toBe(0);
  expect(errors).toEqual([]);
});

test('annotations can be nudged and copied from Modify', async ({ page }) => {
  const errors = await openDrawing(page);
  await page.locator('.cm-tools').getByRole('button', { name: 'Text', exact: true }).click();
  const [x, y] = await sheetPoint(page, 48, 55);
  await page.mouse.click(x, y);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.texts?.length ?? 0)).toBe(1);
  await page.mouse.click(x, y);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => page.evaluate(() => {
    const note = (window as unknown as W).__parametric.store.doc.drawing!.texts![0];
    return { x: Math.round(note.x), y: Math.round(note.y) };
  })).toEqual({ x: 50, y: 56 });

  await page.getByRole('tab', { name: 'Create', exact: true }).click();
  await page.locator('.cm-tools').getByRole('button', { name: 'Copy', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.texts?.length ?? 0)).toBe(2);
  const copied = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    const note = d.texts![1];
    return { x: Math.round(note.x), y: Math.round(note.y), selected: (window as unknown as W).__parametric.drawing.selectedText };
  });
  expect(copied).toEqual({ x: 55, y: 61, selected: 'text2' });
  expect(errors).toEqual([]);
});

test('revision clouds can be picked and moved', async ({ page }) => {
  const errors = await openDrawing(page);
  await page.locator('.cm-tools').getByRole('button', { name: 'Revision Cloud', exact: true }).click();
  const [x1, y1] = await sheetPoint(page, 40, 35);
  const [x2, y2] = await sheetPoint(page, 95, 75);
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.revisions?.length ?? 0)).toBe(1);

  const inside = await sheetPoint(page, 60, 36);
  await page.mouse.click(inside[0], inside[1]);
  expect(await page.evaluate(() => (window as unknown as W).__parametric.drawing.selectedRevision as string | null)).toBeTruthy();
  const target = await sheetPoint(page, 70, 41);
  await page.mouse.move(inside[0], inside[1]);
  await page.mouse.down();
  await page.mouse.move(target[0], target[1], { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => {
    const cloud = (window as unknown as W).__parametric.store.doc.drawing!.revisions![0];
    return { x: Math.round(cloud.x), y: Math.round(cloud.y) };
  })).toEqual({ x: 50, y: 40 });
  expect(errors).toEqual([]);
});

test('Weld Symbol leads from a projected edge', async ({ page }) => {
  const errors = await openDrawing(page);
  await createStandardViews(page);
  await page.locator('.cm-tools').getByRole('button', { name: 'Weld Symbol', exact: true }).click();
  expect(await page.evaluate(() => {
    const dw = (window as unknown as W).__parametric.drawing as unknown as { weldActive: boolean };
    return dw.weldActive;
  })).toBe(true);

  const point = await firstGeometryPoint(page);
  expect(point).toBeTruthy();
  await page.mouse.click(point![0], point![1]);
  const pending = await page.evaluate(() => {
    const dw = (window as unknown as W).__parametric.drawing as unknown as { annotationPending: unknown };
    return !!dw.annotationPending;
  });
  expect(pending).toBe(true);
  const [x, y] = await sheetPoint(page, 230, 40);
  await page.mouse.click(x, y);

  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.welds?.length ?? 0)).toBe(1);
  const weld = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.welds![0]);
  expect(weld).toMatchObject({ type: 'fillet', size: 5 });
  await expect(page.getByLabel('Weld size 1', { exact: true })).toBeVisible();
  await page.getByLabel('Weld size 1', { exact: true }).fill('8');
  await page.getByLabel('Weld size 1', { exact: true }).press('Tab');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.welds![0].size)).toBe(8);
  await page.keyboard.press('Escape');
  if (await page.evaluate(() => {
    const dw = (window as unknown as W).__parametric.drawing as unknown as { weldActive: boolean };
    return dw.weldActive;
  })) await page.evaluate(() => (window as unknown as W).__parametric.drawing.toggleWeldTool());
  const [wx, wy] = await sheetPoint(page, 230, 40);
  await page.mouse.click(wx, wy);
  expect(await page.evaluate(() => (window as unknown as W).__parametric.drawing.selectedWeld as string | null)).toBeTruthy();
  const [tx, ty] = await sheetPoint(page, 240, 45);
  await page.mouse.move(wx, wy);
  await page.mouse.down();
  await page.mouse.move(tx, ty, { steps: 8 });
  await page.mouse.up();
  expect(await page.evaluate(() => (window as unknown as W).__parametric.drawing.selectedWeld as string | null)).toBeTruthy();
  await page.keyboard.press('Delete');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing!.welds?.length ?? 0)).toBe(0);
  expect(errors).toEqual([]);
});
