import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

type Handle = { __parametric: import('../../src/app/app').App };

async function insertConfiguredPlate(page: import('@playwright/test').Page) {
  await page.evaluate(async () => {
    const app = (window as unknown as Handle).__parametric;
    app.newAssembly('Fixture');
    const now = Date.now();
    const part = {
      format: 'parametric-part', version: 1, kind: 'part', name: 'Plate', units: 'MMGS', decimals: 2,
      material: null, color: '#b8c4d2',
      variables: [{ id: 'w', name: 'Width', expr: '10', unit: 'length' }],
      configurations: [{ id: 'wide', name: 'Wide', overrides: { w: '20' } }],
      activeConfiguration: null,
      rollback: null, blobs: {}, components: [], nextId: 3, created: now, modified: now,
      features: [{
        id: 's1', name: 'Sketch1', type: 'sketch', plane: { kind: 'base', plane: 'front' }, constraints: [],
        entities: [
          { id: 'p1', t: 'point', x: 0, y: 0 }, { id: 'p2', t: 'point', x: 20, y: 0 },
          { id: 'p3', t: 'point', x: 20, y: 10 }, { id: 'p4', t: 'point', x: 0, y: 10 },
          { id: 'l1', t: 'line', a: 'p1', b: 'p2' }, { id: 'l2', t: 'line', a: 'p2', b: 'p3' },
          { id: 'l3', t: 'line', a: 'p3', b: 'p4' }, { id: 'l4', t: 'line', a: 'p4', b: 'p1' },
        ],
      }, {
        id: 'e1', name: 'Extrude1', type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: '=Width',
        flip: false, dir2: null, draft: 0, draftOutward: false, thin: null,
      }],
    };
    app.store.change('Insert component', (doc) => {
      doc.components = [{
        id: 'c1', name: 'Plate1', part: part as never,
        transform: { position: [0, 0, 0], rotation: [0, 0, 0] }, visible: true,
      }];
    });
    await app.whenBuilt();
  });
}

test('each occurrence picks its own part configuration', async ({ page }) => {
  const errors = await openApp(page);
  await insertConfiguredPlate(page);
  expect(await page.evaluate(() => (window as unknown as Handle).__parametric.bbox?.max?.[2])).toBe(10);

  await page.evaluate(() => {
    const app = (window as unknown as Handle).__parametric;
    app.selection.set([{ kind: 'component', id: 'c1' }]);
    app.openComponent('c1');
  });
  const panel = page.locator('.pm').filter({ hasText: 'Component Properties' }).first();
  await expect(panel).toBeVisible();
  await panel.getByRole('combobox', { name: 'Component configuration' }).selectOption('wide');
  await panel.getByRole('button', { name: 'OK' }).click();
  await page.waitForFunction(() => (window as unknown as Handle).__parametric.bbox?.max?.[2] === 20);

  const applied = await page.evaluate(() => {
    const app = (window as unknown as Handle).__parametric;
    return {
      configuration: app.store.doc.components?.[0]?.configuration,
      tree: document.querySelector('[data-key="c1"]')?.textContent,
    };
  });
  expect(applied.configuration).toBe('wide');
  expect(applied.tree).toContain('Wide');

  // Switching back to the base part restores its own values.
  await page.evaluate(() => {
    const app = (window as unknown as Handle).__parametric;
    app.selection.set([{ kind: 'component', id: 'c1' }]);
    app.openComponent('c1');
  });
  const again = page.locator('.pm').filter({ hasText: 'Component Properties' }).first();
  await again.getByRole('combobox', { name: 'Component configuration' }).selectOption('');
  await again.getByRole('button', { name: 'OK' }).click();
  await page.waitForFunction(() => (window as unknown as Handle).__parametric.bbox?.max?.[2] === 10);
  expect(await page.evaluate(() => (window as unknown as Handle).__parametric.store.doc.components?.[0]?.configuration)).toBeUndefined();
  expect(errors).toEqual([]);
});
