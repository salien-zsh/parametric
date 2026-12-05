import { expect, test } from '@playwright/test';
import { createStandardViews, openApp, waitForFeature } from './helpers';

type W = { __parametric: any };

test('view commands wait for a click, and the standard views are opt-in', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await createStandardViews(page);

  const count = () => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.views.length);
  const before = await count();
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:add:top'));
  await page.waitForTimeout(300);
  expect(await count()).toBe(before);

  const box = await page.locator('.paper').boundingBox();
  await page.mouse.click(box!.x + box!.width * 0.72, box!.y + box!.height * 0.26);
  await expect.poll(count).toBe(before + 1);
  const added = await page.evaluate(() => {
    const views = (window as unknown as W).__parametric.store.doc.drawing.views;
    return views[views.length - 1];
  });
  expect(added.kind).toBe('top');

  await page.evaluate(() => (window as unknown as W).__parametric.drawing.relayout());
  await expect.poll(count).toBe(4);
  expect(errors).toEqual([]);
});

test('centreline and centre mark tools add manual annotations', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await createStandardViews(page);

  const points = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing;
    const d = a.store.doc.drawing;
    const view = d.views.find((v: any) => v.kind === 'front') ?? d.views[0];
    const pr = dw.cache.get(view.id).result;
    const s = view.scale ?? d.scale;
    const b = pr.bounds;
    const tx = view.x - (s * (b[0] + b[2])) / 2;
    const ty = view.y - (s * (b[1] + b[3])) / 2;
    const nums = (pr.visible[0] ?? 'M 0 0 L 1 0').match(/-?\d+(?:\.\d+)?/g).map(Number);
    const toPage = (lx: number, ly: number): [number, number] => {
      const r = dw.el.getBoundingClientRect();
      return [r.left + dw.pan.x + (tx + lx * s) * dw.zoom, r.top + dw.pan.y + (ty + ly * s) * dw.zoom];
    };
    const c = dw.projectedCircles(view)[0];
    return {
      a: toPage(nums[0], nums[1]),
      b: toPage(nums[2], nums[3]),
      rim: c ? toPage(c.x + c.r, c.y) : null,
    };
  });

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:centerline'));
  await page.mouse.click(points.a[0], points.a[1]);
  await page.mouse.click(points.b[0], points.b[1]);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.centerlines.length)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.centerlines[0].kind)).toBe('line');

  // The placed line can be picked on the sheet, and its end grip stretches it.
  await page.keyboard.press('Escape');
  await page.mouse.click((points.a[0] + points.b[0]) / 2, (points.a[1] + points.b[1]) / 2);
  await expect(page.locator('.centerline-handle:visible')).toHaveCount(2);
  const before = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.centerlines[0].b);
  await page.mouse.move(points.b[0], points.b[1]);
  await page.mouse.down();
  await page.mouse.move(points.b[0] + 24, points.b[1] + 14, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.centerlines[0].b))
    .not.toEqual(before);

  if (points.rim) {
    await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:centermark'));
    await page.mouse.click(points.rim[0], points.rim[1]);
    await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.centerlines.length)).toBe(2);
    expect(await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.centerlines[1].kind)).toBe('mark');
  }
  expect(errors).toEqual([]);
});

test('a centre mark lands on a rotated view where the user clicked', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await createStandardViews(page);

  const target = await page.evaluate(async () => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing as unknown as {
      update: (fn: (doc: any) => void, label?: string) => void;
      projectedCircles: (v: any) => { x: number; y: number; r: number }[];
      sheetPoint: (v: any, p: [number, number]) => [number, number] | null;
      el: HTMLElement; pan: { x: number; y: number }; zoom: number;
    };
    const d = a.store.doc.drawing!;
    const view = d.views.find((v: any) => v.kind === 'front') ?? d.views[0];
    dw.update((doc) => {
      const q = doc.views.find((x: any) => x.id === view.id);
      if (q) q.rotation = 90;
    }, 'test rotated view');
    await new Promise((r) => setTimeout(r, 400));
    const c = dw.projectedCircles(view)[0];
    const p = dw.sheetPoint(view, [c.x + c.r, c.y])!;
    const r = dw.el.getBoundingClientRect();
    return {
      rim: [r.left + dw.pan.x + p[0] * dw.zoom, r.top + dw.pan.y + p[1] * dw.zoom] as [number, number],
      centre: [c.x, c.y] as [number, number],
    };
  });

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:centermark'));
  await page.mouse.click(target.rim[0], target.rim[1]);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.centerlines.length)).toBe(1);
  const saved = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.centerlines[0]);
  expect(saved.kind).toBe('mark');
  expect(saved.a[0]).toBeCloseTo(target.centre[0], 2);
  expect(saved.a[1]).toBeCloseTo(target.centre[1], 2);
  expect(errors).toEqual([]);
});

test('auto dimension and the centre mark pattern fill a view', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await createStandardViews(page);

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:autodim'));
  await expect.poll(() => page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return d.views.filter((v: any) => v.kind !== 'isometric').every((v: any) => v.dims === true);
  })).toBe(true);

  await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const d = a.store.doc.drawing!;
    const view = d.views.find((v: any) => v.kind === 'front') ?? d.views[0];
    (a.drawing as unknown as { selected: string }).selected = view.id;
  });
  await page.evaluate(() => (window as unknown as W).__parametric.drawing.centerMarkPattern());
  const marks = await page.evaluate(() => {
    const d = (window as unknown as W).__parametric.store.doc.drawing!;
    return (d.centerlines ?? []).filter((c: any) => c.kind === 'mark');
  });
  expect(marks.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('edge extension carries a projected edge on, and a hole table lists the view circles', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await createStandardViews(page);

  const points = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing;
    const d = a.store.doc.drawing!;
    const view = d.views.find((v: any) => v.kind === 'front') ?? d.views[0];
    const pr = dw.cache.get(view.id).result;
    const s = view.scale ?? d.scale;
    const b = pr.bounds;
    const tx = view.x - (s * (b[0] + b[2])) / 2;
    const ty = view.y - (s * (b[1] + b[3])) / 2;
    const toPage = (lx: number, ly: number): [number, number] => {
      const r = dw.el.getBoundingClientRect();
      return [r.left + dw.pan.x + (tx + lx * s) * dw.zoom, r.top + dw.pan.y + (ty + ly * s) * dw.zoom];
    };
    const nums = (pr.visible[0] ?? 'M 0 0 L 40 0').match(/-?\d+(?:\.\d+)?/g).map(Number);
    const ax = nums[0], ay = nums[1], bx = nums[2], by = nums[3];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    return {
      mid: toPage((ax + bx) / 2, (ay + by) / 2),
      beyond: toPage(bx + ((bx - ax) / len) * 14, by + ((by - ay) / len) * 14),
    };
  });

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:edgeextension'));
  await page.mouse.click(points.mid[0], points.mid[1]);
  const beyond = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing;
    const f = dw.extensionFirst;
    const view = a.store.doc.drawing.views.find((v: any) => v.id === f.view);
    const sp = dw.sheetPoint(view, [f.p[0] + f.dir[0] * 14, f.p[1] + f.dir[1] * 14]);
    const r = dw.el.getBoundingClientRect();
    return { page: [r.left + dw.pan.x + sp[0] * dw.zoom, r.top + dw.pan.y + sp[1] * dw.zoom], p: f.p, dir: f.dir, sp, viewX: view.x, s: dw.effectiveScale(view), zoom: dw.zoom };
  });
  await page.mouse.click(beyond.page[0], beyond.page[1]);
  await expect.poll(() => page.evaluate(() => ((window as unknown as W).__parametric.store.doc.drawing.extensions ?? []).length)).toBe(1);
  const ext = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.extensions[0]);
  expect(Math.hypot(ext.b[0] - ext.a[0], ext.b[1] - ext.a[1])).toBeGreaterThan(2);

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:holetable'));
  await expect.poll(() => page.evaluate(() => ((window as unknown as W).__parametric.store.doc.drawing.holeTables ?? []).length)).toBe(1);
  const rows = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.holeTables[0].rows.length);
  expect(rows).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.paper svg text')].map((t) => t.textContent ?? '').join(' ')))
    .toContain('A1');
  expect(errors).toEqual([]);
});

test('an image can be placed on the sheet and stays in the SVG', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await createStandardViews(page);
  await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    a.drawing.imagePending = { href: 'data:image/jpeg;base64,AAAA', pxW: 8, pxH: 4 };
  });
  const paper = await page.locator('.paper').boundingBox();
  await page.mouse.click(paper!.x + paper!.width * 0.7, paper!.y + paper!.height * 0.4);
  await expect.poll(() => page.evaluate(() => ((window as unknown as W).__parametric.store.doc.drawing.images ?? []).length)).toBe(1);
  await expect(page.locator('.paper svg image')).toHaveCount(1);
  const image = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.images[0]);
  expect(image.w).toBeGreaterThan(10);
  expect(image.h).toBeCloseTo(image.w / 2, 0);
  expect(errors).toEqual([]);
});

test('jogged radial, arc length and ordinate dimensions place from clicks', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /Mounting Bracket/ }).click();
  await waitForFeature(page, 'Fillet1');
  await page.evaluate(() => (window as unknown as W).__parametric.openDrawing());
  await createStandardViews(page);

  const target = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    const dw = a.drawing;
    const d = a.store.doc.drawing!;
    const view = d.views.find((v: any) => v.kind === 'front') ?? d.views[0];
    const pr = dw.cache.get(view.id).result;
    const s = view.scale ?? d.scale;
    const b = pr.bounds;
    const tx = view.x - (s * (b[0] + b[2])) / 2;
    const ty = view.y - (s * (b[1] + b[3])) / 2;
    const toPage = (lx: number, ly: number): [number, number] => {
      const r = dw.el.getBoundingClientRect();
      return [r.left + dw.pan.x + (tx + lx * s) * dw.zoom, r.top + dw.pan.y + (ty + ly * s) * dw.zoom];
    };
    const c = dw.projectedCircles(view)[0];
    const nums = (pr.visible[0] ?? 'M 0 0 L 1 0').match(/-?\d+(?:\.\d+)?/g).map(Number);
    return {
      rim: toPage(c.x + c.r, c.y),
      label: toPage(c.x + c.r * 2, c.y - c.r),
      datum: toPage(nums[0], nums[1]),
      feature: toPage(nums[2], nums[3]),
    };
  });

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:jogged'));
  await page.mouse.click(target.rim[0], target.rim[1]);
  await page.mouse.click(target.label[0], target.label[1]);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.dimensions.length)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.dimensions[0].kind)).toBe('jogged');

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:arclength'));
  await page.mouse.click(target.rim[0], target.rim[1]);
  await page.mouse.click(target.label[0], target.label[1]);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.dimensions.length)).toBe(2);
  expect(await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.dimensions[1].kind)).toBe('arclength');

  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('drawing:ordinate'));
  await page.mouse.click(target.datum[0], target.datum[1]);
  await page.mouse.click(target.feature[0], target.feature[1]);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.dimensions.length)).toBe(3);
  const ordinate = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.drawing.dimensions[2]);
  expect(ordinate.kind).toBe('ordinate');
  expect(['x', 'y']).toContain(ordinate.ordinateAxis);
  expect(errors).toEqual([]);
});
