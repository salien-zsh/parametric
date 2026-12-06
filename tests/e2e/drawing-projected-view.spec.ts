import { expect, test } from '@playwright/test';
import { clickDrawingNode, openApp, waitForFeature } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

function screenOf(page: import('@playwright/test').Page, sheetX: number, sheetY: number) {
  return page.evaluate(({ x, y }) => {
    const dw = (window as unknown as W).__parametric.drawing as unknown as { el: HTMLElement; pan: { x: number; y: number }; zoom: number };
    const r = dw.el.getBoundingClientRect();
    return [r.left + dw.pan.x + x * dw.zoom, r.top + dw.pan.y + y * dw.zoom] as [number, number];
  }, { x: sheetX, y: sheetY });
}

test('a projected view locks to its base view and follows it', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as { __parametric: any }).__parametric.openDrawing());
  await clickDrawingNode(page, 'Model Views');

  await page.locator('.tp-panel').getByRole('button', { name: 'Front', exact: true }).click();
  const paper = (await page.locator('.paper').boundingBox())!;
  await page.mouse.click(paper.x + paper.width * 0.45, paper.y + paper.height * 0.55);
  await expect(page.locator('.paper g[data-view]')).toHaveCount(1, { timeout: 30_000 });

  // Project from the selected front view to its right.
  await page.locator('.tp-panel').getByRole('button', { name: 'Projected View', exact: true }).click();
  const base = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return { id: d.views[0].id, x: d.views[0].x, y: d.views[0].y };
  });
  const target = await screenOf(page, base.x + 105, base.y + 12);
  await page.mouse.move(target[0], target[1], { steps: 5 });
  await expect(page.locator('.drawing-hints')).toContainText('Right');
  await page.mouse.click(target[0], target[1]);

  const projected = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    const v = d.views[1];
    return { kind: v?.kind, parent: v?.parent, projection: v?.projection, x: v?.x, y: v?.y };
  });
  expect(projected.kind).toBe('right');
  expect(projected.projection).toBe('right');
  expect(projected.parent).toBe(base.id);
  expect(Math.abs((projected.y ?? 0) - base.y)).toBeLessThan(0.01);
  expect(projected.x!).toBeGreaterThan(base.x);
  const child0 = { x: projected.x!, y: projected.y! };

  // Moving the base carries the projected view with it.
  const baseScreen = await screenOf(page, base.x, base.y);
  await page.mouse.move(baseScreen[0], baseScreen[1]);
  await page.mouse.down();
  await page.mouse.move(baseScreen[0] + 42, baseScreen[1] + 24, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const afterBase = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return { base: { x: d.views[0].x, y: d.views[0].y }, child: { x: d.views[1].x, y: d.views[1].y } };
  });
  expect(afterBase.child.x - child0.x).toBeCloseTo(afterBase.base.x - base.x, 1);
  expect(afterBase.child.y - child0.y).toBeCloseTo(afterBase.base.y - base.y, 1);

  // A projected view slides only along its axis; dragging up snaps back to the base line.
  const childScreen = await screenOf(page, afterBase.child.x, afterBase.child.y);
  await page.mouse.move(childScreen[0], childScreen[1]);
  await page.mouse.down();
  await page.mouse.move(childScreen[0], childScreen[1] - 46, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const snapped = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return { baseY: d.views[0].y, childY: d.views[1].y };
  });
  expect(Math.abs(snapped.childY - snapped.baseY)).toBeLessThan(0.01);

  // Deleting the base removes its dependent projected views too.
  await page.evaluate(() => {
    const dw = (window as unknown as W).__parametric.drawing;
    dw.selected = (window as unknown as W).__parametric.store.doc.drawing!.views[0].id;
    dw.deleteSelected();
  });
  await expect(page.locator('.paper g[data-view]')).toHaveCount(0);
  await expect(page.locator('.browser-empty')).toContainText('No views yet');
  expect(errors).toEqual([]);
});
