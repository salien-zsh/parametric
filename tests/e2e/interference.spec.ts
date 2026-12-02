import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

type Handle = { __parametric: import('../../src/app/app').App };

test('interference results can be selected, isolated and rechecked', async ({ page }) => {
  const errors = await openApp(page);
  await page.evaluate(async () => {
    const app = (window as unknown as Handle).__parametric;
    app.newAssembly('Fixture');
    const now = Date.now();
    const part = (name: string) => ({
      format: 'parametric-part', version: 1, kind: 'part', name, units: 'MMGS', decimals: 2,
      material: null, color: '#b8c4d2', variables: [], rollback: null, blobs: {}, components: [], nextId: 3, created: now, modified: now,
      features: [{
        id: 's1', name: 'Sketch1', type: 'sketch', plane: { kind: 'base', plane: 'front' }, constraints: [],
        entities: [
          { id: 'p1', t: 'point', x: 0, y: 0 }, { id: 'p2', t: 'point', x: 10, y: 0 },
          { id: 'p3', t: 'point', x: 10, y: 10 }, { id: 'p4', t: 'point', x: 0, y: 10 },
          { id: 'l1', t: 'line', a: 'p1', b: 'p2' }, { id: 'l2', t: 'line', a: 'p2', b: 'p3' },
          { id: 'l3', t: 'line', a: 'p3', b: 'p4' }, { id: 'l4', t: 'line', a: 'p4', b: 'p1' },
        ],
      }, { id: 'e1', name: 'Extrude1', type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: 10, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null }],
    });
    app.store.change('Insert components', (doc) => {
      doc.components = [
        { id: 'c1', name: 'A', part: part('A') as never, transform: { position: [0, 0, 0], rotation: [0, 0, 0] }, visible: true },
        { id: 'c2', name: 'B', part: part('B') as never, transform: { position: [5, 0, 0], rotation: [0, 0, 0] }, visible: true },
        { id: 'c3', name: 'C', part: part('C') as never, transform: { position: [30, 0, 0], rotation: [0, 0, 0] }, visible: true },
      ];
    });
    await app.whenBuilt();
    app.commands.run('interference');
  });
  const panel = page.locator('.pm').filter({ hasText: 'Interference Check' }).first();
  await expect(panel).toBeVisible();
  await expect(panel.getByText('1 interference(s), total overlap 500.00 mm³.')).toBeVisible();

  await panel.getByRole('button', { name: 'Select interference 1' }).click();
  expect(await page.evaluate(() => (window as unknown as Handle).__parametric.selection.ofKind('component').map((c) => c.id))).toEqual(['c1', 'c2']);

  await panel.getByRole('button', { name: 'Isolate interference 1' }).click();
  await page.waitForFunction(() => (window as unknown as Handle).__parametric.store.doc.components?.[2]?.visible === false);
  expect(await page.evaluate(() => (window as unknown as Handle).__parametric.store.doc.components?.map((c) => c.visible))).toEqual([true, true, false]);

  await panel.getByRole('button', { name: 'Recheck' }).click();
  await expect(panel.getByText('1 interference(s), total overlap 500.00 mm³.')).toBeVisible();
  expect(errors).toEqual([]);
});
