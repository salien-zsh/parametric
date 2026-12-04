import { expect, test } from '@playwright/test';
import { clickDrawingNode, openApp, waitForFeature } from './helpers';

type W = { __parametric: any };

test('the auxiliary view uses the plane chosen in the panel', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.getByRole('tab', { name: 'Drawing' }).click();
  await clickDrawingNode(page, 'Model Views');

  const face = page.getByLabel('Auxiliary face');
  const options = await face.locator('option').evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value));
  expect(options.length).toBeGreaterThan(0);
  const chosen = options[options.length - 1];
  await face.selectOption(chosen);
  await page.getByRole('button', { name: 'Auxiliary View', exact: true }).click();

  const paper = (await page.locator('.paper').boundingBox())!;
  await page.mouse.click(paper.x + paper.width * 0.72, paper.y + paper.height * 0.36);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.views.filter((v: any) => v.kind === 'auxiliary').length)).toBe(1);
  const view = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing;
    const v = d.views.find((q: any) => q.kind === 'auxiliary');
    return { face: v.auxiliary?.face?.name, x: v.x, y: v.y };
  });
  expect(view.face).toBe(chosen);
  expect(view.x).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('section and detail inherit the base view the user selected', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.getByRole('tab', { name: 'Drawing' }).click();
  await clickDrawingNode(page, 'Model Views');

  const paper = (await page.locator('.paper').boundingBox())!;
  await page.locator('.model-views').getByRole('button', { name: 'Front', exact: true }).click();
  await page.mouse.click(paper.x + paper.width * 0.42, paper.y + paper.height * 0.55);
  await expect(page.locator('.paper g[data-view]')).toHaveCount(1, { timeout: 30_000 });

  // A second orthographic view becomes the selected base for the section.
  await page.evaluate(() => {
    const dw = (window as unknown as W).__parametric.drawing;
    dw.addView('right', [190, 92]);
  });
  await expect(page.locator('.paper g[data-view]')).toHaveCount(2, { timeout: 30_000 });
  const right = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing;
    return d.views.find((v: any) => v.kind === 'right').id;
  });
  expect(await page.evaluate(() => (window as unknown as W).__parametric.drawing.selected)).toBe(right);

  await page.evaluate(() => (window as unknown as W).__parametric.drawing.startView('section', true));
  await page.mouse.click(paper.x + paper.width * 0.72, paper.y + paper.height * 0.74);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.views.filter((v: any) => v.kind === 'section').length)).toBe(1);
  const sectionSource = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing;
    return d.views.find((v: any) => v.kind === 'section').section.source;
  });
  expect(sectionSource).toBe(right);

  // The same selected base seeds a detail view.
  await page.evaluate((id) => { (window as unknown as W).__parametric.drawing.selected = id; }, right);
  await page.evaluate(() => (window as unknown as W).__parametric.drawing.startView('detail', true));
  await page.mouse.click(paper.x + paper.width * 0.82, paper.y + paper.height * 0.28);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.views.filter((v: any) => v.kind === 'detail').length)).toBe(1);
  const detailSource = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing;
    return d.views.find((v: any) => v.kind === 'detail').detail.source;
  });
  expect(detailSource).toBe(right);
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});
