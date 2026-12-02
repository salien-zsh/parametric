import { expect, test } from '@playwright/test';
import { openApp, waitForFeature } from './helpers';
import type { App } from '../../src/app/app';
import type { SkEntity } from '../../src/model/types';

type W = { __parametric: App };

/** A rectangle of closed profiles, one per sketch, on two different planes. */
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

/** Page pixels of a point given in the sketch plane of `id`. */
async function sketchPixel(page: import('@playwright/test').Page, id: string, u: number, v: number) {
  return page.evaluate(([id, u, v]) => {
    const a = (window as unknown as W).__parametric;
    const fr = a.frames[id as string];
    const w: [number, number, number] = [0, 1, 2].map((i) => fr.o[i] + fr.x[i] * (u as number) + fr.y[i] * (v as number)) as [number, number, number];
    const [x, y] = a.viewport.project(w);
    const r = a.viewport.canvas.getBoundingClientRect();
    return [r.left + x, r.top + y];
  }, [id, u, v]);
}

const picked = (page: import('@playwright/test').Page) => page.locator('.panel-layer .pm .selbox .item span');

test('loft profiles can be picked in the graphics area', async ({ page }) => {
  const errors = await openApp(page);
  await twoSketches(page);

  await page.getByRole('tab', { name: 'Solid' }).click();
  await page.locator('[data-cmd="loft"]').first().click();
  await expect(page.getByRole('heading', { name: 'Loft' })).toBeVisible();
  await expect(picked(page)).toHaveCount(0);

  // Points avoid the command dialog, which opens at the top left.
  const first = await sketchPixel(page, 's1', -28, 12);
  await page.mouse.click(first[0], first[1]);
  await expect(picked(page)).toHaveCount(1);
  await expect(picked(page).nth(0)).toHaveText('Sketch1');

  const second = await sketchPixel(page, 's2', 5, -30);
  await page.mouse.click(second[0], second[1]);
  await expect(picked(page)).toHaveCount(2);
  await expect(picked(page).nth(1)).toHaveText('Sketch2');

  // A second click on the same region takes the profile out again.
  await page.mouse.click(first[0], first[1]);
  await expect(picked(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});
