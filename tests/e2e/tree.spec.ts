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

test('the design tree groups settings, views, origin, bodies, sketches and features', async ({ page }) => {
  const errors = await openApp(page);
  await extrudedPlate(page);

  const tree = page.locator('.tree').first();
  for (const name of [/Document Settings/, /Named Views/, /Origin/, /Bodies \(1\)/, /Sketches \(0\)/, /Features/]) {
    await expect(tree.getByRole('treeitem', { name })).toBeVisible();
  }
  // The consumed sketch hangs under the feature, not in the Sketches group.
  await expect(tree.locator('[data-key="sec:sketches"]')).toHaveAttribute('aria-expanded', 'true');
  await tree.getByRole('treeitem', { name: 'Extrude1', exact: true }).locator('.twisty').click();
  await expect(tree.getByRole('treeitem', { name: 'Sketch1', exact: true })).toBeVisible();

  // Document settings read the document: units, precision and parameters.
  await expect(tree.locator('[data-key="info:units"]')).toContainText('mm');
  await expect(tree.locator('[data-key="info:precision"]')).toContainText('0.00 mm');

  // A section header collapses its rows and opens again.
  await tree.locator('[data-key="sec:views"]').click();
  await expect(tree.locator('[data-key="sec:views"]')).toHaveAttribute('aria-expanded', 'false');
  await expect(tree.locator('[data-key^="view:"]')).toHaveCount(0);
  await tree.locator('[data-key="sec:views"]').click();
  await expect(tree.locator('[data-key="view:top"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('named views point the camera and the eyes hide the model', async ({ page }) => {
  const errors = await openApp(page);
  await extrudedPlate(page);

  const tree = page.locator('.tree').first();
  await tree.locator('[data-key="view:top"]').click();
  await expect(page.locator('.view-label')).toHaveText('Top');
  await tree.locator('[data-key="view:front"]').click();
  await expect(page.locator('.view-label')).toHaveText('Front');

  // Origin rows select reference geometry; the planes use the shared toggle.
  await expect(tree.locator('[data-key="plane:top"]')).toContainText('Top Plane');
  await tree.locator('[data-key="ref:axis:x"]').click();
  await expect(tree.locator('[data-key="ref:axis:x"]')).toHaveAttribute('aria-selected', 'true');

  // The sketch eye flips its state: an absorbed sketch starts hidden, so the
  // first click shows it.
  await tree.getByRole('treeitem', { name: 'Extrude1', exact: true }).locator('.twisty').click();
  await tree.getByRole('treeitem', { name: 'Sketch1', exact: true }).locator('.ti-eye').click();
  expect(await page.evaluate(() => (window as unknown as W).__parametric.store.doc.features.find((f) => f.type === 'sketch')?.hidden)).toBe(false);

  // The plane eye drives View › Hide/Show › Planes and repaints its icon.
  await tree.locator('[data-key="plane:front"] .ti-eye').click();
  expect(await page.evaluate(() => (window as unknown as W).__parametric.settings.showPlanes)).toBe(true);
  await expect(tree.locator('[data-key="plane:front"] .ti-eye')).not.toHaveClass(/off/);
  expect(errors).toEqual([]);
});
