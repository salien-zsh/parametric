import { readFile } from 'node:fs/promises';
import { expect, test, type Locator } from '@playwright/test';
import { openApp } from './helpers';

type W = { __parametric: import('../../src/app/app').App };

const insertSelectedCopy = async (dialog: Locator, row: Locator) => {
  await row.locator('td').nth(1).click();
  await dialog.getByRole('button', { name: 'Insert Selected' }).click();
};

test('the resource center inserts a standard part from its family table', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Standard Parts' })).toHaveAttribute('aria-pressed', 'true');

  const system = dialog.getByRole('combobox', { name: 'Standard system' });
  await system.selectOption('GB');
  const family = dialog.getByRole('combobox', { name: 'Library family' });
  await expect(family).toHaveValue('gb-5782');
  await system.selectOption('');
  await family.selectOption('iso-4014');
  const row = dialog.locator('tbody tr').filter({ hasText: 'M6 × 20' });
  await expect(row).toHaveCount(1);
  await insertSelectedCopy(dialog, row);
  await expect(dialog).toHaveCount(0);

  const doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, features: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('Hex Bolt');
  expect(doc.features).toContain('extrude');
  expect(errors).toEqual([]);
});

test('the resource center narrows categories and standards by standard system', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  const system = dialog.getByRole('combobox', { name: 'Standard system' });
  await expect(system.locator('option')).toContainText(['GB', 'JB/T', 'HG/T', 'ISO', 'DIN', 'EN']);
  await system.selectOption('GB');
  const category = dialog.getByRole('combobox', { name: 'Library category' });
  await expect(category.locator('option[value="Valves"]')).toHaveCount(0);
  await category.selectOption('Pipe Fittings');
  const family = dialog.getByRole('combobox', { name: 'Library family' });
  await expect(family).toHaveValue('gb-9124-1-flange');
  await expect(family.locator('option[value="gb-9124-1-flange"]')).toHaveText(/GB\/T 9124\.1-2019/);
  await expect(dialog.locator('tbody tr').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('the size list can be hidden and shown on demand', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  const table = dialog.locator('.library-size-table');
  await expect(table).toBeVisible();
  await dialog.getByRole('button', { name: 'Hide size list' }).click();
  await expect(table).toBeHidden();
  await expect(dialog.getByRole('button', { name: 'Show size list' })).toBeVisible();
  await expect(dialog.locator('.library-selected')).toBeVisible();
  await dialog.getByRole('button', { name: 'Show size list' }).click();
  await expect(table).toBeVisible();
  expect(errors).toEqual([]);
});

test('the resource center exposes the new coupling and lifting categories', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  const system = dialog.getByRole('combobox', { name: 'Standard system' });
  const category = dialog.getByRole('combobox', { name: 'Library category' });
  const family = dialog.getByRole('combobox', { name: 'Library family' });
  await system.selectOption('GB');
  await category.selectOption('Couplings');
  await expect(family.locator('option[value="gb-4323-lt-coupling"]')).toHaveText(/GB\/T 4323-2017/);
  await expect(family.locator('option[value="gb-5014-lx-coupling"]')).toHaveText(/GB\/T 5014-2017/);
  await expect(family.locator('option[value="gb-5843-gy-coupling"]')).toHaveText(/GB\/T 5843-2003/);
  await family.selectOption('gb-4323-lt-coupling');
  await expect(dialog.locator('.library-size-table tbody tr[data-row-key]')).toHaveCount(6);

  await category.selectOption('Lifting & Rigging');
  await expect(family.locator('option[value="gb-825-eye-bolt"]')).toHaveText(/GB\/T 825-1988/);
  await expect(family.locator('option[value="gb-25854-d-shackle"]')).toHaveText(/GB\/T 25854-2010/);

  await system.selectOption('HG/T');
  await category.selectOption('Vessel Accessories');
  await family.selectOption('hg-21515-manhole');
  await expect(family.locator('option[value="hg-21515-manhole"]')).toHaveText(/HG\/T 21515-2014/);
  await expect(dialog.locator('.library-size-table tbody tr[data-row-key]')).toHaveCount(4);
  expect(errors).toEqual([]);
});

test('the resource center exposes GB reducing tees, gate valves, idlers and welding studs', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  const system = dialog.getByRole('combobox', { name: 'Standard system' });
  const category = dialog.getByRole('combobox', { name: 'Library category' });
  const family = dialog.getByRole('combobox', { name: 'Library family' });
  await system.selectOption('GB');
  await category.selectOption('Pipe Fittings');
  await expect(family.locator('option[value="gb-12459-reducing-tee"]')).toHaveText(/GB\/T 12459-2025/);
  await family.selectOption('gb-12459-reducing-tee');
  await expect(dialog.locator('.library-size-table tbody tr[data-row-key]')).toHaveCount(7);

  await category.selectOption('Valves');
  await expect(family.locator('option[value="gb-12234-gate-valve"]')).toHaveText(/GB\/T 12234-2019/);
  await family.selectOption('gb-12234-gate-valve');
  await expect(dialog.locator('.library-size-table tbody tr[data-row-key]')).toHaveCount(9);

  await category.selectOption('Conveyor Components');
  await expect(family.locator('option[value="gb-10595-idler"]')).toHaveText(/GB\/T 10595-2017/);
  await family.selectOption('gb-10595-idler');
  await expect(dialog.locator('.library-size-table tbody tr[data-row-key]')).toHaveCount(8);

  await category.selectOption('Welding Parts');
  await expect(family.locator('option[value="gb-10433-weld-stud"]')).toHaveText(/GB\/T 10433-2002/);
  await family.selectOption('gb-10433-weld-stud');
  await expect(dialog.locator('.library-size-table tbody tr[data-row-key]')).toHaveCount(6);
  expect(errors).toEqual([]);
});

test('the size list pages at 20 rows and owns the only scrollbar', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Standard system' }).selectOption('GB');
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Fasteners');
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('gb-5780-hex-bolt');
  const rows = dialog.locator('.library-size-table tbody tr[data-row-key]');
  const scroller = dialog.locator('.library-standard > .pm-table-scroll');
  await expect(rows).toHaveCount(20);
  await expect(dialog.locator('.dialog-body')).toHaveCSS('overflow-y', 'hidden');
  await expect(scroller).toHaveCSS('overflow-y', 'auto');
  await scroller.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect(dialog.getByText('Page 1 of 2')).toBeVisible();
  await dialog.getByRole('button', { name: 'Next page' }).click();
  await expect(rows).toHaveCount(17);
  await expect(dialog.getByText('Page 2 of 2')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the resource center switches to a profile family and inserts it', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Profiles');
  const family = dialog.getByRole('combobox', { name: 'Library family' });
  await family.selectOption('en-tube');
  const row = dialog.locator('tbody tr').filter({ hasText: 'Ø25' });
  await expect(row).toHaveCount(1);
  await insertSelectedCopy(dialog, row);
  const doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, features: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('Round Tube');
  expect(doc.features).toContain('extrude');
  expect(errors).toEqual([]);
});

test('the resource center inserts a ball bearing from the Bearings category', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Bearings');
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-15-bearing');
  const row = dialog.locator('tbody tr').filter({ hasText: '6200' }).first();
  await expect(row).toContainText('6200');
  await insertSelectedCopy(dialog, row);
  const doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, spheres: a.store.doc.features.filter((f) => f.type === 'sphere').length };
  });
  expect(doc.name).toContain('Ball Bearing');
  expect(doc.spheres).toBe(8);
  expect(errors).toEqual([]);
});

test('the resource center inserts a pipe flange', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Pipe Fittings');
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('en-1092-flange');
  const row = dialog.locator('tbody tr').filter({ hasText: 'DN50' }).first();
  await insertSelectedCopy(dialog, row);
  const doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, types: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('Plate Flange');
  expect(doc.types).toContain('revolve');
  expect(errors).toEqual([]);
});

test('GB library exposes the expanded standards and large fastener sizes', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  const system = dialog.getByRole('combobox', { name: 'Standard system' });
  const category = dialog.getByRole('combobox', { name: 'Library category' });
  const family = dialog.getByRole('combobox', { name: 'Library family' });
  const search = dialog.getByRole('textbox', { name: 'Search the part library' });
  await system.selectOption('GB');

  await category.selectOption('Fasteners');
  await family.selectOption('gb-5783');
  await search.fill('M24 × 100');
  await expect(dialog.locator('tbody tr').filter({ hasText: 'M24 × 100' })).toHaveCount(1);
  await search.fill('');

  await category.selectOption('Profiles');
  await expect(family.locator('option[value="gb-706-angle"]')).toHaveText(/GB\/T 706-2016/);
  await family.selectOption('gb-706-angle');
  await expect(dialog.locator('tbody tr').filter({ hasText: 'L 100 × 8 × 1000' })).toHaveCount(1);

  await category.selectOption('Bearings');
  await family.selectOption('gb-276-bearing');
  await expect(dialog.locator('tbody tr').filter({ hasText: '6200' })).toHaveCount(1);

  await category.selectOption('Seals');
  await family.selectOption('gb-3452-1-oring');
  await expect(dialog.locator('tbody tr').filter({ hasText: '50 × 3.5' })).toHaveCount(1);

  await category.selectOption('Keys & Rings');
  await family.selectOption('gb-1096-key');
  await expect(dialog.locator('tbody tr').filter({ hasText: '12 × 8 × 70' })).toHaveCount(1);

  await category.selectOption('Pipe Fittings');
  await family.selectOption('gb-8163-pipe');
  await expect(dialog.locator('tbody tr').filter({ hasText: '325 × 8 × 1000' })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('GB butt-weld elbows, tee and concentric reducer are available', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Standard system' }).selectOption('GB');
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Pipe Fittings');
  const family = dialog.getByRole('combobox', { name: 'Library family' });

  await expect(family.locator('option[value="gb-12459-elbow90"]')).toHaveText(/GB\/T 12459-2025/);
  await family.selectOption('gb-12459-elbow90');
  await expect(dialog.locator('tbody tr').filter({ hasText: 'DN300' })).toHaveCount(1);
  await family.selectOption('gb-12459-elbow45');
  await expect(dialog.locator('tbody tr').filter({ hasText: 'DN150 45' })).toHaveCount(1);
  await family.selectOption('gb-12459-tee');
  await expect(dialog.locator('tbody tr').filter({ hasText: 'DN200' })).toHaveCount(1);
  await family.selectOption('gb-12459-reducer');
  await expect(dialog.locator('tbody tr').filter({ hasText: 'DN300 × DN250' })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('GB, JB and HG plate flange series are filled in the resource center', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Pipe Fittings');
  const family = dialog.getByRole('combobox', { name: 'Library family' });
  for (const [id, standard] of [
    ['gb-9124-1-flange', 'GB/T 9124.1-2019'],
    ['jb-81-flange', 'JB/T 81-2015'],
    ['hg-20593-flange', 'HG/T 20593-2009'],
  ]) {
    await family.selectOption(id);
    await expect(family).toHaveValue(id);
    await expect(dialog).toContainText(standard);
    await expect(dialog.locator('tbody tr').filter({ hasText: 'DN15' }).first()).toBeVisible();
    await expect(dialog.locator('tbody tr').filter({ hasText: 'DN65' }).first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('a CSV family can be imported and inserted', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('button', { name: 'Import CSV' }).click();
  const importDialog = page.getByRole('dialog', { name: 'Import CSV Library' });
  await expect(importDialog).toBeVisible();
  await importDialog.getByRole('textbox', { name: 'Library family name' }).fill('Shop Bolts');
  await importDialog.getByRole('textbox', { name: 'Family standard' }).fill('ACME');
  await importDialog.getByRole('combobox', { name: 'CSV template' }).selectOption('iso-4014');
  await importDialog.locator('input[type=file]').setInputFiles({
    name: 'shop-bolts.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('designation,d,L,s,k\nM8 x 30,8,30,13,5.3\nM10 x 40,10,40,16,6.4\n'),
  });
  await importDialog.getByRole('button', { name: 'Import' }).click();
  await expect(importDialog).toHaveCount(0);
  const family = dialog.getByRole('combobox', { name: 'Library family' });
  await family.selectOption({ label: 'ACME — Shop Bolts' });
  const row = dialog.locator('tbody tr').filter({ hasText: 'M10 x 40' });
  await expect(row).toHaveCount(1);
  await insertSelectedCopy(dialog, row);
  const doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, stored: localStorage.getItem('parametric:user-library') };
  });
  expect(doc.name).toContain('Shop Bolts');
  expect(doc.stored).toContain('Shop Bolts');
  expect(errors).toEqual([]);
});

test('the resource center inserts a spur gear', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Power Transmission');
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-54-gear');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: 'm2 z30' }));
  const doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, types: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('Spur Gear');
  expect(doc.types).toContain('spurGear');
  expect(errors).toEqual([]);
});

test('an imported CSV family can be deleted again', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('button', { name: 'Import CSV' }).click();
  const importDialog = page.getByRole('dialog', { name: 'Import CSV Library' });
  await importDialog.getByRole('textbox', { name: 'Library family name' }).fill('Temp Bolts');
  await importDialog.getByRole('combobox', { name: 'CSV template' }).selectOption('iso-4014');
  await importDialog.locator('input[type=file]').setInputFiles({
    name: 'temp.csv', mimeType: 'text/csv', buffer: Buffer.from('designation,d,L,s,k\nM6 x 20,6,20,10,4\n'),
  });
  await importDialog.getByRole('button', { name: 'Import' }).click();
  const family = dialog.getByRole('combobox', { name: 'Library family' });
  await family.selectOption({ label: 'ISO 4014 — Temp Bolts' });
  await dialog.getByRole('button', { name: 'Delete Family' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete Library Family' });
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(dialog.getByRole('option', { name: 'ISO 4014 — Temp Bolts' })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('parametric:user-library'))).not.toContain('Temp Bolts');
  expect(errors).toEqual([]);
});

test('the resource center inserts a rotary shaft seal', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Seals');
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-6194-seal');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: '20 × 40 × 8' }));
  const doc = await page.evaluate(() => (window as unknown as W).__parametric.store.doc.name);
  expect(doc).toContain('Rotary Shaft Seal');
  expect(errors).toEqual([]);
});

test('the resource center inserts a V-belt drive', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Power Transmission');
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('din-2211-vbelt');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: 'SPA 80/160' }));
  const doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, types: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('V-Belt Drive');
  expect(doc.types).toContain('vBelt');
  expect(errors).toEqual([]);
});

test('families can be starred and filtered to favorites', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-4014');
  await dialog.getByRole('button', { name: 'Add to favorites' }).click();
  await dialog.getByRole('checkbox', { name: 'Favorites only' }).check();
  const family = dialog.getByRole('combobox', { name: 'Library family' });
  await expect(family.locator('option')).toHaveCount(1);
  await expect(family).toHaveValue('iso-4014');
  expect(await page.evaluate(() => localStorage.getItem('parametric:library-favorites'))).toContain('iso-4014');
  await dialog.getByRole('checkbox', { name: 'Favorites only' }).uncheck();
  expect(errors).toEqual([]);
});

test('recently inserted families can be filtered', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  const center = async () => {
    await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
    return page.getByRole('dialog', { name: 'Part Resource Center' });
  };
  let dialog = await center();
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-4014');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: 'M6 × 20' }));
  dialog = await center();
  await dialog.getByRole('checkbox', { name: 'Recent only' }).check();
  const family = dialog.getByRole('combobox', { name: 'Library family' });
  await expect(family).toHaveValue('iso-4014');
  expect(await page.evaluate(() => localStorage.getItem('parametric:library-recent'))).toContain('iso-4014');
  expect(errors).toEqual([]);
});

test('long size tables paginate and the search filters rows', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-4014');
  await expect(dialog.getByText('Page 1 of 2')).toBeVisible();
  await dialog.getByRole('button', { name: 'Next page' }).click();
  await expect(dialog.getByText('Page 2 of 2')).toBeVisible();
  await dialog.getByRole('button', { name: 'Previous page' }).click();
  await expect(dialog.getByText('Page 1 of 2')).toBeVisible();

  // A row match keeps its family and shows only matching sizes.
  await dialog.getByRole('textbox', { name: 'Search the part library' }).fill('M6 × 20');
  await expect(dialog.getByRole('combobox', { name: 'Library family' })).toHaveValue('iso-4014');
  await expect(dialog.locator('tbody tr')).toHaveCount(1);
  await expect(dialog.locator('tbody tr')).toContainText('M6 × 20');
  expect(errors).toEqual([]);
});

test('the resource center selects, previews and pins a specific size', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Pipe Fittings');
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('gb-9124-1-flange');
  await dialog.getByRole('textbox', { name: 'Filter designation' }).fill('DN1000');
  const row = dialog.locator('tbody tr').filter({ hasText: 'DN1000' });
  await expect(row).toHaveCount(1);
  await row.locator('td').nth(1).click();
  await expect(dialog.locator('.library-selected')).toContainText('DN1000');
  await expect(dialog.locator('.library-selected')).toContainText('1255');
  await dialog.locator('.library-selected').getByRole('button', { name: 'Pin this size' }).click();
  await expect(row.locator('.row-star')).toHaveText('★');
  await expect(dialog.locator('.library-pins')).toContainText('DN1000');
  await expect(dialog.locator('.library-preview canvas')).toBeVisible({ timeout: 30000 });
  expect(await page.evaluate(() => localStorage.getItem('parametric:library-size-favorites'))).toContain('gb-9124-1-flange::DN1000');
  await dialog.getByRole('button', { name: 'Insert Selected' }).click();
  const doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, designation: a.store.doc.libraryPart?.designation, types: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('DN1000');
  expect(doc.designation).toBe('DN1000');
  expect(doc.types).toContain('revolve');
  expect(errors).toEqual([]);
});

test('the resource center filters sizes by numeric columns', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('gb-9124-1-flange');

  const outside = dialog.getByRole('textbox', { name: 'Filter Pipe outside diameter A' });
  await outside.fill('>=1000');
  await expect(outside).toBeFocused();
  await expect(dialog.locator('tbody tr')).toHaveCount(1);
  await expect(dialog.locator('tbody tr').first()).toContainText('DN1000');

  await outside.fill('800-950');
  await expect(outside).toBeFocused();
  await expect(dialog.locator('tbody tr')).toHaveCount(2);
  await expect(dialog.locator('tbody tr').first()).toContainText('DN800');
  await expect(dialog.locator('tbody tr').nth(1)).toContainText('DN900');

  await dialog.getByRole('button', { name: 'Clear filters' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Filter Pipe outside diameter A' })).toHaveValue('');
  expect(errors).toEqual([]);
});

test('the resource center inserts a size by double-clicking its row', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-4014');
  await dialog.locator('tbody tr').filter({ hasText: 'M6 × 20' }).locator('td').nth(1).dblclick();
  await expect(dialog).toHaveCount(0);
  const doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, designation: a.store.doc.libraryPart?.designation };
  });
  expect(doc.name).toContain('M6 × 20');
  expect(doc.designation).toBe('M6 × 20');
  expect(errors).toEqual([]);
});

test('the resource center compares selected sizes', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-4014');

  await dialog.locator('tbody tr').filter({ hasText: 'M6 × 20' }).locator('td').nth(1).click();
  await expect(dialog.locator('.library-selected')).toContainText('M6 × 20');
  await dialog.getByRole('button', { name: 'Add to comparison' }).click();
  await expect(dialog.locator('.library-compare')).toContainText('M6 × 20');

  await dialog.locator('tbody tr').filter({ hasText: 'M8 × 30' }).locator('td').nth(1).click();
  await dialog.getByRole('button', { name: 'Add to comparison' }).click();
  const compare = dialog.locator('.library-compare');
  await expect(compare).toContainText('M8 × 30');
  await expect(compare).toContainText('2 of 4 sizes selected');
  await expect(compare.locator('thead th')).toHaveCount(3);
  await expect(compare.locator('tbody tr').filter({ hasText: 'Length' })).toContainText('30');
  await expect(compare.locator('tbody tr').filter({ hasText: 'Nominal diameter' })).toContainText('8');
  await expect(compare.locator('td.library-compare-diff').first()).toBeVisible();

  await compare.getByRole('checkbox', { name: 'Only differences' }).check();
  await compare.getByRole('button', { name: 'Collapse comparison' }).click();
  await expect(compare.locator('.library-compare-table')).toHaveCount(0);
  await compare.getByRole('button', { name: 'Expand comparison' }).click();
  await expect(compare.locator('.library-compare-table')).toBeVisible();

  await compare.getByRole('button', { name: 'Remove M6 × 20 from comparison' }).click();
  await expect(compare).toContainText('Add another size to compare.');
  await compare.getByRole('button', { name: 'Clear comparison' }).click();
  await expect(dialog.locator('.library-compare')).toHaveCount(0);

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await dialog.getByRole('button', { name: 'Copy dimensions' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('Designation\tM8 × 30');
  expect(copied).toContain('Length\t30');
  expect(errors).toEqual([]);
});

test('the resource center inserts a gate valve', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Valves');
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('en-1171-gate-valve');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: 'DN25' }));
  const doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, types: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('Gate Valve');
  expect(doc.types).toContain('revolve');
  expect(errors).toEqual([]);
});

test('the resource center inserts a ball valve', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('en-1983-ball-valve');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: 'DN20' }));
  const doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, spheres: a.store.doc.features.filter((f) => f.type === 'sphere').length };
  });
  expect(doc.name).toContain('Ball Valve');
  expect(doc.spheres).toBe(1);
  expect(errors).toEqual([]);
});

test('a family table can be exported to CSV', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-4014');
  const pending = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export CSV' }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toContain('ISO 4014');
  const text = await readFile((await download.path())!, 'utf8');
  expect(text.split(/\r?\n/)[0]).toBe('designation,d,L,s,k');
  expect(text).toContain('M6 × 20');
  expect(errors).toEqual([]);
});

test('the resource center remembers the last category and family', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  let dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Power Transmission');
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-54-gear');
  await page.keyboard.press('Escape');
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await expect(dialog.getByRole('combobox', { name: 'Library category' })).toHaveValue('Power Transmission');
  await expect(dialog.getByRole('combobox', { name: 'Library family' })).toHaveValue('iso-54-gear');
  expect(errors).toEqual([]);
});

test('the resource center renders a family preview thumbnail', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-7089');
  await expect(dialog.locator('.library-preview canvas')).toBeVisible({ timeout: 30000 });
  expect(errors).toEqual([]);
});

test('the resource center sorts size columns in both directions', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-4014');
  const rows = dialog.locator('tbody tr');
  await expect(rows.first()).toContainText('M3 × 10');

  await dialog.getByRole('button', { name: 'Sort by Length' }).click();
  await expect(rows.first()).toContainText('M3 × 10');
  await expect(dialog.locator('th[aria-sort="ascending"]')).toHaveCount(1);

  await dialog.getByRole('button', { name: 'Sort by Length' }).click();
  await expect(rows.first()).toContainText('M12 × 60');
  await expect(dialog.locator('th[aria-sort="descending"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('the resource center moves through sizes with the keyboard and inserts on Enter', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('iso-4014');

  const first = dialog.locator('tbody tr').first();
  await first.focus();
  await page.keyboard.press('ArrowDown');
  await expect(dialog.locator('.library-selected')).toContainText('M3 × 12');
  await expect(dialog.locator('tbody tr[data-row-key]').nth(1)).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(dialog).toHaveCount(0);
  const doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, designation: a.store.doc.libraryPart?.designation };
  });
  expect(doc.name).toContain('M3 × 12');
  expect(doc.designation).toBe('M3 × 12');
  expect(errors).toEqual([]);
});

test('clear filters resets category, search and standard', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Fasteners');
  await dialog.getByRole('textbox', { name: 'Search the part library' }).fill('M6');
  await dialog.getByRole('textbox', { name: 'Filter designation' }).fill('M6');
  await dialog.getByRole('button', { name: 'Clear filters' }).click();
  await expect(dialog.getByRole('combobox', { name: 'Library category' })).toHaveValue('');
  await expect(dialog.getByRole('textbox', { name: 'Search the part library' })).toHaveValue('');
  await expect(dialog.getByRole('textbox', { name: 'Filter designation' })).toHaveValue('');
  expect(errors).toEqual([]);
});

test('the library overview lists categories and counts', async ({ page }) => {
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
  const dialog = page.getByRole('dialog', { name: 'Part Resource Center' });
  await dialog.getByRole('button', { name: 'Library overview' }).click();
  const overview = page.getByRole('dialog', { name: 'Library overview' });
  await expect(overview).toBeVisible();
  await expect(overview.getByRole('cell', { name: 'Fasteners', exact: true })).toBeVisible();
  await expect(overview.getByText(/families, \d+ sizes\./)).toBeVisible();
  expect(errors).toEqual([]);
});

test('the new GB and JB high-use families are listed and can be inserted', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  const open = async () => {
    await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
    return page.getByRole('dialog', { name: 'Part Resource Center' });
  };
  let dialog = await open();
  await dialog.getByRole('combobox', { name: 'Standard system' }).selectOption('GB');
  const category = dialog.getByRole('combobox', { name: 'Library category' });
  const family = dialog.getByRole('combobox', { name: 'Library family' });

  await category.selectOption('Fasteners');
  for (const [id, standard] of [
    ['gb-897-stud', 'GB/T 897'],
    ['gb-898-stud', 'GB/T 898'],
    ['gb-899-stud', 'GB/T 899'],
    ['gb-70-2-button', 'GB/T 70.2'],
    ['gb-70-3-countersunk', 'GB/T 70.3'],
    ['gb-818-pan', 'GB/T 818'],
    ['gb-819-1-countersunk', 'GB/T 819.1'],
    ['gb-867-rivet', 'GB/T 867'],
  ]) {
    await expect(family.locator(`option[value="${id}"]`)).toHaveText(new RegExp(standard.replace(/\./g, '\\.')));
  }
  await family.selectOption('gb-819-1-countersunk');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: 'M6 × 20' }));
  let doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, types: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('Cross Recessed Countersunk Screw');
  expect(doc.types).toContain('revolve');
  expect(doc.types).toContain('extrude');

  dialog = await open();
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Pins');
  for (const [id, standard] of [['gb-117-taper-pin', 'GB/T 117'], ['gb-91-split-pin', 'GB/T 91'], ['gb-879-1-spring-pin', 'GB/T 879.1']]) {
    await expect(dialog.getByRole('combobox', { name: 'Library family' }).locator(`option[value="${id}"]`)).toHaveText(new RegExp(standard.replace(/\./g, '\\.')));
  }
  await dialog.getByRole('combobox', { name: 'Library family' }).selectOption('gb-91-split-pin');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: 'Ø4 × 40' }));
  doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, types: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('Split Pin');
  expect(doc.types).toContain('revolve');
  expect(doc.types).toContain('extrude');

  dialog = await open();
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Keys & Rings');
  const keysFamily = dialog.getByRole('combobox', { name: 'Library family' });
  for (const [id, standard] of [['gb-894-1-ext-ring', 'GB/T 894.1'], ['gb-893-1-int-ring', 'GB/T 893.1'], ['gb-1099-1-half-key', 'GB/T 1099.1']]) {
    await expect(keysFamily.locator(`option[value="${id}"]`)).toHaveText(new RegExp(standard.replace(/\./g, '\\.')));
  }
  await keysFamily.selectOption('gb-1099-1-half-key');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: '8 × 7 × 40' }));
  doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, types: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('Half-Round Key');
  expect(doc.types).toContain('extrude');

  dialog = await open();
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Springs');
  const springFamily = dialog.getByRole('combobox', { name: 'Library family' });
  await expect(springFamily.locator('option[value="gb-1239-2-compression-spring"]')).toHaveText(/GB\/T 1239\.2/);
  await springFamily.selectOption('gb-1239-2-compression-spring');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: 'Ø1.5 × 10 × 30' }));
  doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, types: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('Compression Spring');
  expect(doc.types).toContain('coil');

  dialog = await open();
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Seals');
  const sealFamily = dialog.getByRole('combobox', { name: 'Library family' });
  await expect(sealFamily.locator('option[value="gb-13871-1-oil-seal"]')).toHaveText(/GB\/T 13871\.1/);
  await expect(sealFamily.locator('option[value="gb-9126-1-gasket"]')).toHaveText(/GB\/T 9126\.1/);
  await sealFamily.selectOption('gb-13871-1-oil-seal');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: '10 × 20 × 7' }));
  doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, types: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('Rotary Shaft Lip Seal');
  expect(doc.types).toContain('revolve');

  dialog = await open();
  await dialog.getByRole('combobox', { name: 'Standard system' }).selectOption('JB/T');
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Operation Parts');
  const handwheelFamily = dialog.getByRole('combobox', { name: 'Library family' });
  await expect(handwheelFamily.locator('option[value="jb-7273-handwheel"]')).toHaveText(/JB\/T 7273\.3/);
  await handwheelFamily.selectOption('jb-7273-handwheel');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: 'Ø125' }));
  doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, types: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('Handwheel');
  expect(doc.types).toContain('revolve');
  expect(doc.types).toContain('extrude');
  expect(errors).toEqual([]);
});

test('the second GB batch adds washers, C-grade bolts and vessel fittings', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await openApp(page);
  await page.getByRole('button', { name: /New part/ }).click();
  await page.waitForFunction(() => (window as unknown as { __parametric?: unknown }).__parametric);
  const open = async () => {
    await page.evaluate(() => (window as unknown as W).__parametric.commands.run('resourceCenter'));
    return page.getByRole('dialog', { name: 'Part Resource Center' });
  };
  let dialog = await open();
  await dialog.getByRole('combobox', { name: 'Standard system' }).selectOption('GB');
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Fasteners');
  const family = dialog.getByRole('combobox', { name: 'Library family' });
  for (const [id, standard] of [
    ['gb-93-spring-washer', 'GB/T 93'],
    ['gb-95-washer', 'GB/T 95'],
    ['gb-41-hex-nut', 'GB/T 41'],
    ['gb-5780-hex-bolt', 'GB/T 5780'],
  ]) {
    await expect(family.locator(`option[value="${id}"]`)).toHaveText(new RegExp(standard.replace(/\./g, '\\.')));
  }
  await family.selectOption('gb-5780-hex-bolt');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: 'M8 × 20' }));
  let doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, types: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('Hex Bolt');
  expect(doc.types).toContain('extrude');

  dialog = await open();
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Pipe Fittings');
  const pipeFamily = dialog.getByRole('combobox', { name: 'Library family' });
  for (const [id, standard] of [
    ['gb-9124-1-wn-flange', 'GB/T 9124.1'],
    ['gb-9124-1-blind', 'GB/T 9124.1'],
    ['gb-12459-cap', 'GB/T 12459'],
    ['gb-12459-return-bend', 'GB/T 12459'],
  ]) {
    await expect(pipeFamily.locator(`option[value="${id}"]`)).toHaveText(new RegExp(standard.replace(/\./g, '\\.')));
  }
  await pipeFamily.selectOption('gb-12459-return-bend');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: 'DN25' }));
  doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, types: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('Return Bend');
  expect(doc.types).toContain('revolve');

  dialog = await open();
  await dialog.getByRole('combobox', { name: 'Library category' }).selectOption('Pressure Vessel Heads');
  const headFamily = dialog.getByRole('combobox', { name: 'Library family' });
  await expect(headFamily.locator('option[value="gb-25198-eha"]')).toHaveText(/GB\/T 25198/);
  await headFamily.selectOption('gb-25198-eha');
  await insertSelectedCopy(dialog, dialog.locator('tbody tr').filter({ hasText: 'EHA 500 × 8' }));
  doc = await page.evaluate(() => {
    const a = (window as unknown as W).__parametric;
    return { name: a.store.doc.name, types: a.store.doc.features.map((f) => f.type) };
  });
  expect(doc.name).toContain('Elliptical Head');
  expect(doc.types).toContain('revolve');
  expect(errors).toEqual([]);
});
