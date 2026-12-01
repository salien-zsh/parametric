import { expect, test } from '@playwright/test';
import { canvasCenter, openApp, waitForFeature } from './helpers';
import type { App } from '../../src/app/app';

type W = { __parametric: App };

/** Builds a rectangle sketch on the front plane and extrudes it. */
async function extrudedPlate(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: /New part/ }).click();
  await page.getByRole('treeitem', { name: 'Front Plane' }).click();
  await page.getByRole('tab', { name: 'Sketch' }).click();
  await page.locator('[data-cmd="sketch"]').first().click();
  await expect(page.locator('.view-label')).toHaveText('Front');
  const { x, y } = await canvasCenter(page);
  await page.locator('[data-cmd="tool:rectangle"]').click();
  await page.mouse.click(x, y);
  await page.mouse.click(x + 160, y - 90);
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Solid' }).click();
  await page.locator('[data-cmd="extrude"]').first().click();
  await expect(page.getByRole('heading', { name: 'Extrude' })).toBeVisible();
  await page.getByRole('button', { name: 'OK', exact: true }).first().click();
  await waitForFeature(page, 'Extrude1');
}

const built = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as W).__parametric.store.builtCount);

test('the timeline lists the features and rolls the model back', async ({ page }) => {
  const errors = await openApp(page);
  await extrudedPlate(page);

  const timeline = page.locator('.timeline');
  await expect(timeline).toBeVisible();
  // One node per feature, in build order, all built.
  await expect(timeline.locator('.tl-node')).toHaveCount(2);
  await expect(timeline.locator('.tl-count')).toHaveText('2/2');

  // The marker rolls the model back one feature at a time and fades the ones
  // that are no longer built.
  await timeline.locator('.tl-marker').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(timeline.locator('.tl-count')).toHaveText('1/2');
  await expect(timeline.locator('.tl-node').nth(1)).toHaveClass(/rolled/);
  expect(await built(page)).toBe(1);

  await timeline.locator('.tl-end').click();
  await expect(timeline.locator('.tl-count')).toHaveText('2/2');
  await expect(timeline.locator('.tl-node').nth(1)).not.toHaveClass(/rolled/);
  expect(await built(page)).toBe(2);

  // View › Hide/Show › Timeline hides the bar and remembers the choice.
  await page.getByRole('menubar').getByRole('menuitem', { name: 'View' }).click();
  await page.getByRole('menuitem', { name: 'Hide/Show' }).click();
  const toggle = page.getByRole('menuitemcheckbox', { name: 'Timeline', exact: true });
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(timeline).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as W).__parametric.settings.showTimeline)).toBe(false);

  await page.getByRole('menubar').getByRole('menuitem', { name: 'View' }).click();
  await page.getByRole('menuitem', { name: 'Hide/Show' }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Timeline', exact: true })).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('menuitemcheckbox', { name: 'Timeline', exact: true }).click();
  await expect(timeline).toBeVisible();
  expect(errors).toEqual([]);
});

test('the timeline plays the build back and yields to sketch editing', async ({ page }) => {
  const errors = await openApp(page);
  await extrudedPlate(page);

  const timeline = page.locator('.timeline');
  const play = timeline.locator('.tl-play');
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  // Playback ends on the fully built model, then the button returns to Play.
  await expect(timeline.locator('.tl-count')).toHaveText('2/2', { timeout: 10_000 });
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  expect(await built(page)).toBe(2);

  // Sketch editing takes the whole graphics area: the bar steps aside and
  // comes back with the sketch finished.
  await page.getByRole('treeitem', { name: 'Front Plane' }).click();
  await page.getByRole('tab', { name: 'Sketch' }).click();
  await page.locator('[data-cmd="sketch"]').first().click();
  await expect(timeline).toBeHidden();
  await page.locator('.confirm-corner .ok').click();
  await expect(timeline).toBeVisible();
  expect(errors).toEqual([]);
});

test('dragging the history marker rolls back and is one undo step', async ({ page }) => {
  const errors = await openApp(page);
  await extrudedPlate(page);

  const timeline = page.locator('.timeline');
  const before = await page.evaluate(() => (window as unknown as W).__parametric.store.undoDepth);
  const marker = (await timeline.locator('.tl-marker').boundingBox())!;
  const second = (await timeline.locator('.tl-node').nth(1).boundingBox())!;
  const y = marker.y + marker.height / 2;
  await page.mouse.move(marker.x + marker.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(second.x + second.width / 2, y, { steps: 8 });
  await page.mouse.up();
  // The marker now sits before Extrude1...
  await expect(timeline.locator('.tl-count')).toHaveText('1/2');
  expect(await built(page)).toBe(1);
  // ...and the drag is a single undoable step.
  expect(await page.evaluate(() => (window as unknown as W).__parametric.store.undoDepth)).toBe(before + 1);
  expect(errors).toEqual([]);
});
