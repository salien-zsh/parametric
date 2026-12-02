import { expect, test } from '@playwright/test';
import { openApp, waitForFeature } from './helpers';
import type { App } from '../../src/app/app';
import type { SkEntity } from '../../src/model/types';

type W = { __parametric: App };

/** Two disjoint rectangles in one sketch: two closed profiles. */
async function twoProfiles(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: /New part/ }).click();
  await page.evaluate(async () => {
    const a = (window as unknown as W).__parametric;
    const box = (x: number, y: number, tag: string): SkEntity[] => [
      ...[[x, y], [x + 40, y], [x + 40, y + 40], [x, y + 40]].map(([px, py], i) => ({ id: `${tag}p${i}`, t: 'point' as const, x: px, y: py })),
      ...[[0, 1], [1, 2], [2, 3], [3, 0]].map(([i, j], k) => ({ id: `${tag}l${k}`, t: 'line' as const, a: `${tag}p${i}`, b: `${tag}p${j}` })),
    ];
    a.store.change('Two profiles', (d) => {
      d.features.push({ id: 's1', name: 'Sketch1', type: 'sketch', plane: { kind: 'base', plane: 'front' }, constraints: [], entities: [...box(-60, -20, 'a'), ...box(10, -20, 'b')] });
    });
    await a.whenBuilt();
    a.viewport.zoomToFit();
  });
  await waitForFeature(page, 'Sketch1');
}

/** Page pixels of a point given in sketch coordinates. */
async function sketchPixel(page: import('@playwright/test').Page, u: number, v: number) {
  return page.evaluate(([u, v]) => {
    const a = (window as unknown as W).__parametric;
    const fr = a.frames['s1'];
    const w: [number, number, number] = [0, 1, 2].map((i) => fr.o[i] + fr.x[i] * u + fr.y[i] * v) as [number, number, number];
    const [x, y] = a.viewport.project(w);
    const r = a.viewport.canvas.getBoundingClientRect();
    return [r.left + x, r.top + y];
  }, [u, v]);
}

const profileBoxes = (page: import('@playwright/test').Page) => page.locator('.panel-layer .pm .profiles input[type="checkbox"]');

test('a canvas click toggles the closed profile under it', async ({ page }) => {
  const errors = await openApp(page);
  await twoProfiles(page);

  await page.getByRole('treeitem', { name: 'Sketch1' }).click();
  await page.getByRole('tab', { name: 'Solid' }).click();
  await page.locator('[data-cmd="extrude"]').first().click();
  await expect(page.getByRole('heading', { name: 'Extrude' })).toBeVisible();
  await expect(profileBoxes(page)).toHaveCount(2);
  await expect(profileBoxes(page).nth(0)).toBeChecked();
  await expect(profileBoxes(page).nth(1)).toBeChecked();
  await expect(page.locator('.panel-layer .pm .pm-note')).toContainText('closed region');

  // The command dialog opens at the top left of the graphics area, so the
  // right-hand profile is the one the click can reach.
  const right = await sketchPixel(page, 30, 0);
  await page.mouse.click(right[0], right[1]);
  await expect(profileBoxes(page).nth(1)).not.toBeChecked();
  await expect(profileBoxes(page).nth(0)).toBeChecked();

  // Clicking the same region again brings it back.
  await page.mouse.click(right[0], right[1]);
  await expect(profileBoxes(page).nth(1)).toBeChecked();
  expect(errors).toEqual([]);
});
