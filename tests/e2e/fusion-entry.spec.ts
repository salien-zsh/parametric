import { expect, test } from '@playwright/test';
import { openApp, waitForFeature } from './helpers';
import type { App } from '../../src/app/app';
import type { SkEntity } from '../../src/model/types';

type W = { __parametric: App };

/** A rectangle sketch on a base plane. */
async function twoSketches(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: /New part/ }).click();
  await page.evaluate(async () => {
    const a = (window as unknown as W).__parametric;
    const box = (x: number, y: number, tag: string): SkEntity[] => [
      ...[[x, y], [x + 40, y], [x + 40, y + 40], [x, y + 40]].map(([px, py], i) => ({ id: `${tag}p${i}`, t: 'point' as const, x: px, y: py })),
      ...[[0, 1], [1, 2], [2, 3], [3, 0]].map(([i, j], k) => ({ id: `${tag}l${k}`, t: 'line' as const, a: `${tag}p${i}`, b: `${tag}p${j}` })),
    ];
    a.store.change('Two sketches', (d) => {
      d.features.push({ id: 's1', name: 'Sketch1', type: 'sketch', plane: { kind: 'base', plane: 'front' }, constraints: [], entities: box(-60, -20, 'a') });
      d.features.push({ id: 's2', name: 'Sketch2', type: 'sketch', plane: { kind: 'base', plane: 'top' }, constraints: [], entities: box(-20, -40, 'b') });
    });
    await a.whenBuilt();
    a.viewport.zoomToFit();
  });
  await waitForFeature(page, 'Sketch2');
}

test('a profile starts from a canvas click and a right-click confirms', async ({ page }) => {
  const errors = await openApp(page);
  await twoSketches(page);

  await page.getByRole('tab', { name: 'Solid' }).click();
  await page.locator('[data-cmd="extrude"]').first().click();
  await expect(page.getByRole('heading', { name: 'Extrude' })).toBeVisible();
  const chip = page.getByRole('group', { name: 'Profile sketch', exact: true });
  const profiles = page.getByRole('group', { name: 'Profiles', exact: true });
  // The most recent sketch is offered first.
  await expect(chip).toContainText('Sketch2');

  // Clearing it leaves Fusion's empty "select a profile" state.
  await chip.getByRole('button', { name: /Remove Sketch2/ }).click();
  await expect(chip).toContainText('Select a sketch, or a profile region in the canvas');
  await expect(profiles.locator('input[type="checkbox"]')).toHaveCount(0);

  // A click on a closed region of another sketch takes that sketch and profile.
  const px = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const fr = a.frames['s1'];
    const w: [number, number, number] = [0, 1, 2].map((i) => fr.o[i] + fr.x[i] * -28 + fr.y[i] * 12) as [number, number, number];
    const [x, y] = a.viewport.project(w);
    const r = a.viewport.canvas.getBoundingClientRect();
    return [r.left + x, r.top + y];
  });
  await page.mouse.click(px[0], px[1]);
  await expect(chip).toContainText('Sketch1');
  await expect(profiles.locator('input[type="checkbox"]')).toHaveCount(1);
  await expect(profiles.locator('input[type="checkbox"]').first()).toBeChecked();

  // Fusion: right-click in the graphics area confirms the command.
  await page.mouse.click(px[0] + 220, px[1] + 160, { button: 'right' });
  await expect(page.getByRole('heading', { name: 'Extrude' })).toHaveCount(0);
  await expect(page.getByRole('treeitem', { name: 'Extrude1' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a negative depth extrudes the other way', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.evaluate(async () => {
    const a = (window as unknown as W).__parametric;
    const ents: SkEntity[] = [
      ...[[-40, -30], [40, -30], [40, 30], [-40, 30]].map(([x, y], i) => ({ id: `p${i}`, t: 'point' as const, x, y })),
      ...[[0, 1], [1, 2], [2, 3], [3, 0]].map(([i, j], k) => ({ id: `l${k}`, t: 'line' as const, a: `p${i}`, b: `p${j}` })),
    ];
    a.store.change('Plate', (d) => {
      d.features.push({ id: 's1', name: 'Sketch1', type: 'sketch', plane: { kind: 'base', plane: 'top' }, constraints: [], entities: ents });
    });
    await a.whenBuilt();
    a.selection.set([{ kind: 'feature', id: 's1' }]);
    a.viewport.zoomToFit();
  });
  await page.getByRole('tab', { name: 'Solid' }).click();
  await page.locator('[data-cmd="extrude"]').first().click();
  const depth = page.getByRole('textbox', { name: 'Depth' }).first();
  await depth.fill('-20');
  await depth.press('Enter');
  await page.getByRole('button', { name: 'OK', exact: true }).first().click();
  await waitForFeature(page, 'Extrude1');
  await page.waitForTimeout(600);
  const box = await page.evaluate(() => {
    const b = (window as unknown as W).__parametric.bbox;
    return b ? { min: b.min.map((v) => Math.round(v)), max: b.max.map((v) => Math.round(v)) } : null;
  });
  // The top plane faces +Y, so a negative depth builds below it.
  expect(box).toEqual({ min: [-40, -20, -30], max: [40, 0, 30] });
  expect(errors).toEqual([]);
});

test('a right-click drops the sketch tool that is drawing', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.getByRole('treeitem', { name: 'Front Plane' }).click();
  await page.getByRole('tab', { name: 'Sketch' }).click();
  await page.locator('[data-cmd="sketch"]').first().click();
  await page.locator('[data-cmd="tool:line"]').first().click();
  const lineTool = page.locator('[data-cmd="tool:line"]').first();
  await expect(lineTool).toHaveAttribute('aria-pressed', 'true');

  const at = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const r = a.viewport.canvas.getBoundingClientRect();
    const [x, y] = a.viewport.project([0, 0, 0]);
    return [r.left + x + 60, r.top + y + 40];
  });
  await page.mouse.click(at[0], at[1], { button: 'right' });
  await expect(lineTool).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.locator('span.msg')).toContainText('Select sketch entities');
  expect(errors).toEqual([]);
});

test('a spent sketch still opens Extrude with an empty profile', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  // One sketch, already used by an extrusion, and left visible.
  await page.evaluate(async () => {
    const a = (window as unknown as W).__parametric;
    const ents: SkEntity[] = [
      ...[[-40, -40], [40, -40], [40, 40], [-40, 40]].map(([x, y], i) => ({ id: `p${i}`, t: 'point' as const, x, y })),
      ...[[0, 1], [1, 2], [2, 3], [3, 0]].map(([i, j], k) => ({ id: `l${k}`, t: 'line' as const, a: `p${i}`, b: `p${j}` })),
    ];
    a.store.change('Plate', (d) => {
      d.features.push({ id: 's1', name: 'Sketch1', type: 'sketch', plane: { kind: 'base', plane: 'top' }, constraints: [], entities: ents, hidden: false });
      d.features.push({ id: 'e1', name: 'Extrude1', type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: 20, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null });
    });
    await a.whenBuilt();
    a.viewport.zoomToFit();
  });
  await waitForFeature(page, 'Extrude1');

  await page.getByRole('tab', { name: 'Solid' }).click();
  await page.locator('[data-cmd="extrude"]').first().click();
  // No usable sketch: the dialog opens rather than starting a new sketch.
  await expect(page.getByRole('heading', { name: 'Extrude' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Profile sketch', exact: true })).toContainText('Select a sketch, or a profile region in the canvas');
  // An unset profile is a waiting state, not a fault.
  await expect(page.locator('.panel-layer .pm .pm-msg.error')).toHaveCount(0);
  await expect(page.locator('.panel-layer .pm')).toBeVisible();
  expect(errors).toEqual([]);
});
