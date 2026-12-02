import { expect, test } from '@playwright/test';
import { openApp, waitForFeature } from './helpers';
import type { App } from '../../src/app/app';
import type { SkEntity } from '../../src/model/types';

type W = { __parametric: App };

/** One sketch with two closed profiles, on the Front plane. */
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

/** Page pixels of a point given in the sketch plane. */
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

const badges = (page: import('@playwright/test').Page) => page.locator('.vp-badge');

test('profiles carry numbered tags and a double-click opens the sketch', async ({ page }) => {
  const errors = await openApp(page);
  await twoProfiles(page);

  await page.getByRole('treeitem', { name: 'Sketch1' }).click();
  await page.getByRole('tab', { name: 'Solid' }).click();
  await page.locator('[data-cmd="extrude"]').first().click();
  await expect(page.getByRole('heading', { name: 'Extrude' })).toBeVisible();
  await expect(badges(page)).toHaveCount(2);
  await expect(badges(page).nth(0)).toHaveText('1');
  await expect(badges(page).nth(1)).toHaveText('2');
  await expect(badges(page).nth(0)).toHaveClass(/on/);

  // Picking a region in the canvas dims its own tag and keeps the other filled.
  const right = await sketchPixel(page, 30, 0);
  await page.mouse.click(right[0], right[1]);
  await expect(badges(page).nth(1)).not.toHaveClass(/on/);
  await expect(badges(page).nth(0)).toHaveClass(/on/);

  await page.keyboard.press('Escape');
  await expect(badges(page)).toHaveCount(0);

  // Fusion: a double-click inside a profile opens that sketch for editing.
  const left = await sketchPixel(page, -40, 0);
  await page.mouse.dblclick(left[0], left[1]);
  await expect(page.getByRole('group', { name: 'Finish' }).getByRole('button', { name: 'Exit Sketch' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as W).__parametric.sketchEditor?.sketchId)).toBe('s1');
  expect(errors).toEqual([]);
});
