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
