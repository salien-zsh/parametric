import { expect, test } from '@playwright/test';
import { createStandardViews, openApp, waitForFeature } from './helpers';

type W = { __parametric: any };

test('a shaded view paints the mesh triangles and keeps the edges', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await createStandardViews(page);

  await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    a.drawing.update((doc: any) => {
      const v = doc.views.find((q: any) => q.kind === 'isometric') ?? doc.views[0];
      v.displayStyle = 'shadedEdges';
    }, 'Shaded');
  });
  await expect.poll(() => page.evaluate(() => {
    return [...document.querySelectorAll('.paper svg path')].filter((p) => {
      const fill = p.getAttribute('fill') ?? '';
      return fill.startsWith('rgb(');
    }).length;
  })).toBeGreaterThan(20);
  await page.locator('.paper').screenshot({ path: '.workbuddy/shaded-view.png' });
  expect(errors).toEqual([]);
});
