import { beforeAll, describe, expect, it } from 'vitest';
import init from 'replicad-opencascadejs';
import { ModelBuilder } from '../src/kernel/build';
import { setOc } from '../src/kernel/occ';
import { LIBRARY_FAMILIES, libraryStatistics, addUserFamily, findFamily, parseCsvFamily, removeUserFamily } from '../src/resources/library';
import { req } from './helpers';

beforeAll(async () => {
  setOc(await init());
});

describe('resource library generators', () => {
  it('builds every family\'s first size into a solid', async () => {
    for (const family of LIBRARY_FAMILIES) {
      // These three share the plate generator already exercised through EN 1092.
      if (['gb-9124-1-flange', 'jb-81-flange', 'hg-20593-flange'].includes(family.id)) continue;
      const doc = family.make(family.rows[0]);
      const builder = new ModelBuilder();
      const result = await builder.build(req(doc.features));
      expect(result.status.every((s) => s.ok), family.id).toBe(true);
      expect(builder.massProperties()!.volume, family.id).toBeGreaterThan(0);
    }
  }, 180000);

  it('sizes a washer and a nut from their family table', async () => {
    const washer = LIBRARY_FAMILIES.find((f) => f.id === 'iso-7089')!;
    const row = washer.rows.find((r) => r.params.d1 === 6.4)!;
    const wb = new ModelBuilder();
    await wb.build(req(washer.make(row).features));
    const expected = (Math.PI / 4) * (Number(row.params.d2) ** 2 - Number(row.params.d1) ** 2) * Number(row.params.t);
    expect(wb.massProperties()!.volume).toBeCloseTo(expected, 1);

    const nut = LIBRARY_FAMILIES.find((f) => f.id === 'iso-4032')!;
    const nr = nut.rows.find((r) => r.params.d === 6)!;
    const nb = new ModelBuilder();
    await nb.build(req(nut.make(nr).features));
    const d = Number(nr.params.d), s = Number(nr.params.s), m = Number(nr.params.m);
    const hexArea = (Math.sqrt(3) / 2) * s * s;
    expect(nb.massProperties()!.volume).toBeCloseTo((hexArea - (Math.PI / 4) * d * d) * m, 0);
  });
});

describe('profile family tables', () => {
  it('sizes a round tube from its outer diameter and wall', async () => {
    const tube = LIBRARY_FAMILIES.find((f) => f.id === 'en-tube')!;
    const row = tube.rows[0];
    const D = Number(row.params.D), t = Number(row.params.t), L = Number(row.params.L);
    const b = new ModelBuilder();
    await b.build(req(tube.make(row).features));
    const expected = (Math.PI / 4) * (D ** 2 - (D - 2 * t) ** 2) * L;
    expect(b.massProperties()!.volume).toBeCloseTo(expected, 0);
  });

  it('sizes an equal angle from its legs', async () => {
    const angle = LIBRARY_FAMILIES.find((f) => f.id === 'en-equal-angle')!;
    const row = angle.rows[0];
    const a = Number(row.params.a), t = Number(row.params.t), L = Number(row.params.L);
    const b = new ModelBuilder();
    await b.build(req(angle.make(row).features));
    expect(b.massProperties()!.volume).toBeCloseTo((2 * a * t - t * t) * L, 0);
  });
});

describe('keys and bushings', () => {
  it('sizes a parallel key and a sleeve bushing from their tables', async () => {
    const key = LIBRARY_FAMILIES.find((f) => f.id === 'din-6885')!;
    const kr = key.rows[0];
    const kb = new ModelBuilder();
    await kb.build(req(key.make(kr).features));
    expect(kb.massProperties()!.volume).toBeCloseTo(Number(kr.params.b) * Number(kr.params.h) * Number(kr.params.L), 1);

    const bush = LIBRARY_FAMILIES.find((f) => f.id === 'iso-4379')!;
    const br = bush.rows[0];
    const bb = new ModelBuilder();
    await bb.build(req(bush.make(br).features));
    const d = Number(br.params.d), D = Number(br.params.D), L = Number(br.params.L);
    expect(bb.massProperties()!.volume).toBeCloseTo((Math.PI / 4) * (D * D - d * d) * L, 0);
  });
});

describe('retaining rings', () => {
  it('leaves a split gap in the ring', async () => {
    const ring = LIBRARY_FAMILIES.find((f) => f.id === 'din-471')!;
    const row = ring.rows[0];
    const d = Number(row.params.d), b = Number(row.params.b), s = Number(row.params.s);
    const inner = d / 2 - s / 2, outer = inner + b;
    const full = Math.PI * (outer * outer - inner * inner) * s;
    const builder = new ModelBuilder();
    await builder.build(req(ring.make(row).features));
    const volume = builder.massProperties()!.volume;
    // A 340° revolve leaves a 20° split gap.
    expect(volume).toBeCloseTo(full * (340 / 360), 0);
  });
});

describe('connection points', () => {
  it('derives axis, seat and tip from a bolt row', () => {
    const family = LIBRARY_FAMILIES.find((f) => f.id === 'iso-4014')!;
    const row = family.rows.find((r) => r.designation === 'M6 × 20')!;
    const points = family.connectionPoints!(row);
    expect(points.map((p) => p.name)).toEqual(['Axis', 'Seat', 'Tip']);
    expect(points[1].origin[2]).toBeCloseTo(Number(row.params.k), 6);
    expect(points[2].origin[2]).toBeCloseTo(Number(row.params.k) + Number(row.params.L), 6);
    expect(points[0].direction).toEqual([0, 0, 1]);
  });
});

describe('ball bearings', () => {
  it('builds rings and a full set of balls', async () => {
    const family = LIBRARY_FAMILIES.find((f) => f.id === 'iso-15-bearing')!;
    const row = family.rows.find((r) => r.designation === '6200')!;
    const doc = family.make(row);
    expect(doc.features.filter((f) => f.type === 'sphere')).toHaveLength(8);
    const builder = new ModelBuilder();
    await builder.build(req(doc.features));
    expect(builder.massProperties()!.volume).toBeGreaterThan(1000);
    expect(doc.name).toContain('Ball Bearing');
  });
});

describe('structural and pipe families', () => {
  it('sizes an I-beam, an unequal angle and a pipe from their tables', async () => {
    const ipe = LIBRARY_FAMILIES.find((f) => f.id === 'en-ipe')!;
    const ir = ipe.rows[0];
    const ib = new ModelBuilder();
    await ib.build(req(ipe.make(ir).features));
    const h = Number(ir.params.h), b = Number(ir.params.b), tw = Number(ir.params.tw), tf = Number(ir.params.tf), L = Number(ir.params.L);
    expect(ib.massProperties()!.volume).toBeCloseTo((2 * b * tf + (h - 2 * tf) * tw) * L, 0);

    const angle = LIBRARY_FAMILIES.find((f) => f.id === 'en-unequal-angle')!;
    const ar = angle.rows[0];
    const ab = new ModelBuilder();
    await ab.build(req(angle.make(ar).features));
    const a = Number(ar.params.a), b2 = Number(ar.params.b), t = Number(ar.params.t), L2 = Number(ar.params.L);
    expect(ab.massProperties()!.volume).toBeCloseTo((a * t + (b2 - t) * t) * L2, 0);

    const pipe = LIBRARY_FAMILIES.find((f) => f.id === 'en-10216-pipe')!;
    const pr = pipe.rows[0];
    const pb = new ModelBuilder();
    await pb.build(req(pipe.make(pr).features));
    const d = Number(pr.params.d), tw2 = Number(pr.params.t), L3 = Number(pr.params.L);
    expect(pb.massProperties()!.volume).toBeCloseTo((Math.PI / 4) * (d * d - (d - 2 * tw2) ** 2) * L3, 0);
  });
});

describe('CSV user libraries', () => {
  it('parses a table and registers a user family from a template', async () => {
    const template = LIBRARY_FAMILIES.find((f) => f.id === 'iso-4014')!;
    const csv = 'designation,d,L,s,k\nM8 x 30,8,30,13,5.3\nM10 x 40,10,40,16,6.4\n';
    const parsed = parseCsvFamily(csv, template);
    expect(parsed.error).toBeNull();
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[1].params).toMatchObject({ d: 10, L: 40, s: 16, k: 6.4 });
    const family = addUserFamily({ name: 'Custom Bolts', standard: 'ACME', category: template.category, templateId: template.id, rows: parsed.rows })!;
    expect(family.name).toBe('Custom Bolts');
    expect(findFamily(family.id)?.rows).toHaveLength(2);
    LIBRARY_FAMILIES.splice(LIBRARY_FAMILIES.indexOf(family), 1);
  });

  it('reports a missing designation or parameter column', () => {
    const template = LIBRARY_FAMILIES.find((f) => f.id === 'iso-4014')!;
    expect(parseCsvFamily('d,L,s,k\n8,30,13,5.3\n', template).error).toBeTruthy();
    expect(parseCsvFamily('designation,d\nM8,8\n', template).error).toBeTruthy();
  });
});

describe('transmission and shaft families', () => {
  it('builds a spur gear, sprocket and stepped shaft from their tables', async () => {
    for (const id of ['iso-54-gear', 'iso-606-sprocket', 'iso-775-shaft']) {
      const family = LIBRARY_FAMILIES.find((f) => f.id === id)!;
      const builder = new ModelBuilder();
      const result = await builder.build(req(family.make(family.rows[0]).features));
      expect(result.status.every((s) => s.ok), id).toBe(true);
      expect(builder.massProperties()!.volume, id).toBeGreaterThan(0);
    }
  });
});

describe('user family management', () => {
  it('removes an imported family and its persisted row list', () => {
    const template = LIBRARY_FAMILIES.find((f) => f.id === 'iso-4014')!;
    const parsed = parseCsvFamily('designation,d,L,s,k\nM6 x 20,6,20,10,4\n', template);
    const family = addUserFamily({ name: 'Temp Bolts', standard: 'TMP', category: template.category, templateId: template.id, rows: parsed.rows })!;
    expect(findFamily(family.id)).toBeTruthy();
    expect(removeUserFamily(family.id)).toBe(true);
    expect(findFamily(family.id)).toBeUndefined();
  });
});

describe('plate flange standards', () => {
  it('ships GB, JB and HG PN16 plate tables with real plate geometry', () => {
    for (const id of ['gb-9124-1-flange', 'jb-81-flange', 'hg-20593-flange']) {
      const family = LIBRARY_FAMILIES.find((f) => f.id === id);
      expect(family, id).toBeTruthy();
      expect(family!.rows.length, id).toBe(id === 'hg-20593-flange' ? 19 : 23);
      const first = family!.rows[0];
      expect(first.designation, id).toBe('DN15');
      expect(first.params.D, id).toBe(95);
      expect(first.params.K, id).toBe(65);
      expect(first.params.n, id).toBe(4);
      expect(first.params.B, id).toBe(19);
      if (id === 'gb-9124-1-flange') {
        const dn40 = family!.rows.find((r) => r.designation === 'DN40')!;
        const dn65 = family!.rows.find((r) => r.designation === 'DN65')!;
        expect(dn40.params.C).toBe(16);
        expect(dn65.params.n).toBe(4);
        expect(family!.rows.find((r) => r.designation === 'DN200')!.params.n).toBe(12);
        const dn1000 = family!.rows.find((r) => r.designation === 'DN1000')!;
        expect(family!.rows.find((r) => r.designation === 'DN450')!.params.C).toBe(42);
        expect(dn1000.params.D).toBe(1255);
        expect(dn1000.params.K).toBe(1170);
        expect(dn1000.params.n).toBe(28);
        expect(dn1000.params.C).toBe(90);
      }
      if (id === 'hg-20593-flange') {
        const last = family!.rows[family!.rows.length - 1];
        expect(last.designation).toBe('DN600');
        expect(last.params.C).toBe(52);
        expect(family!.rows.some((r) => r.designation === 'DN1000')).toBe(false);
      }
      if (id !== 'gb-9124-1-flange') continue;
      const doc = family!.make(first);
      const sketch = doc.features.find((f) => f.type === 'sketch' && f.id === 's1');
      const pts = sketch && sketch.type === 'sketch' ? sketch.entities.filter((e) => e.t === 'point') : [];
      const ys = pts.map((p) => (p as { y: number }).y);
      // The section is plate thickness C plus the raised face f1, not a tall hub.
      expect(Math.max(...ys), id).toBeCloseTo(Number(first.params.C) + Number(first.params.f));
    }
  });

  it('extends EN, GB and JB PN16 plate tables to DN1000', () => {
    for (const id of ['en-1092-flange', 'gb-9124-1-flange', 'jb-81-flange']) {
      const family = LIBRARY_FAMILIES.find((f) => f.id === id)!;
      expect(family.rows.length, id).toBe(23);
      expect(family.rows[family.rows.length - 1].designation, id).toBe('DN1000');
      if (id === 'en-1092-flange') {
        expect(family.rows.find((r) => r.designation === 'DN600')!.params.C).toBe(52);
      }
      if (id === 'jb-81-flange') {
        expect(family.rows.find((r) => r.designation === 'DN1000')!.params.d).toBe(1110);
      }
    }
  });
});

describe('flange bolt holes', () => {
  it('cuts a bolt-hole pattern through the flange plate', async () => {
    for (const id of ['en-1092-flange', 'en-1092-blind']) {
      const family = LIBRARY_FAMILIES.find((f) => f.id === id)!;
      const doc = family.make(family.rows[0]);
      const cut = doc.features.find((f) => f.type === 'extrude' && f.cut);
      expect(cut, id).toBeTruthy();
      const builder = new ModelBuilder();
      const result = await builder.build(req(doc.features));
      expect(result.status.every((s) => s.ok && !s.warning), id).toBe(true);
      expect(builder.massProperties()!.volume, id).toBeGreaterThan(0);
    }
  });

  it('cuts the full 28-hole pattern through a GB DN1000 plate flange', async () => {
    const family = LIBRARY_FAMILIES.find((f) => f.id === 'gb-9124-1-flange')!;
    const row = family.rows.find((r) => r.designation === 'DN1000')!;
    const doc = family.make(row);
    const holes = doc.features.find((f) => f.type === 'sketch' && f.id === 's2');
    expect(holes && holes.type === 'sketch' ? holes.entities.filter((e) => e.t === 'circle').length : 0).toBe(28);
    const builder = new ModelBuilder();
    const result = await builder.build(req(doc.features));
    expect(result.status.every((s) => s.ok && !s.warning)).toBe(true);
    expect(builder.massProperties()!.volume).toBeGreaterThan(0);
  });
});

describe('flange hole parameters', () => {
  it('uses the table bolt-hole count and diameter', () => {
    const family = LIBRARY_FAMILIES.find((f) => f.id === 'en-1092-flange')!;
    const row = { ...family.rows[0], params: { ...family.rows[0].params, n: 6, dh: 16 } };
    const doc = family.make(row);
    const holes = doc.features.find((f) => f.type === 'sketch' && f.id === 's2');
    expect(holes && holes.type === 'sketch' ? holes.entities.filter((e) => e.t === 'circle').length : 0).toBe(6);
    const cut = doc.features.find((f) => f.type === 'extrude' && f.cut);
    expect(cut && cut.type === 'extrude' ? cut.depth : 0).toBeGreaterThan(0);
  });
});

describe('keyed shaft', () => {
  it('carries a keyway and builds a solid with a reduced volume', async () => {
    const family = LIBRARY_FAMILIES.find((f) => f.id === 'din-748-keyed-shaft')!;
    const doc = family.make(family.rows[0]);
    const shaft = doc.features[0];
    expect(shaft.type).toBe('shaft');
    expect(shaft.type === 'shaft' && shaft.keyway).not.toBeNull();
    const builder = new ModelBuilder();
    const result = await builder.build(req(doc.features));
    expect(result.status.every((s) => s.ok)).toBe(true);
    expect(builder.massProperties()!.volume).toBeGreaterThan(0);
  });
});

describe('GB standard expansion', () => {
  it('ships new GB bearing, seal, key, pipe and profile families', () => {
    const expected: Record<string, [string, number]> = {
      'gb-276-bearing': ['GB/T 276-2013', 20],
      'gb-3452-1-oring': ['GB/T 3452.1-2005', 8],
      'gb-1096-key': ['GB/T 1096-2003', 7],
      'gb-8163-pipe': ['GB/T 8163-2018', 13],
      'gb-706-angle': ['GB/T 706-2016', 8],
      'gb-706-channel': ['GB/T 706-2016', 7],
      'gb-706-ibeam': ['GB/T 706-2016', 6],
      'gb-12459-elbow90': ['GB/T 12459-2025', 15],
      'gb-12459-elbow45': ['GB/T 12459-2025', 15],
      'gb-12459-tee': ['GB/T 12459-2025', 15],
      'gb-12459-reducer': ['GB/T 12459-2025', 14],
    };
    for (const [id, [standard, rows]] of Object.entries(expected)) {
      const family = LIBRARY_FAMILIES.find((f) => f.id === id);
      expect(family, id).toBeTruthy();
      expect(family!.standard, id).toBe(standard);
      expect(family!.rows.length, id).toBe(rows);
    }
  });

  it('extends GB fasteners and pins to M24 and Ø20', () => {
    const cases: [string, string][] = [
      ['gb-5782', 'M24 × 120'],
      ['gb-5783', 'M24 × 100'],
      ['gb-6170', 'M24'],
      ['gb-97-1', 'M24'],
      ['gb-70-1', 'M24 × 100'],
      ['gb-119-1', 'Ø20 × 80'],
    ];
    for (const [id, designation] of cases) {
      const family = LIBRARY_FAMILIES.find((f) => f.id === id);
      expect(family, id).toBeTruthy();
      expect(family!.rows.some((r) => r.designation === designation), `${id} ${designation}`).toBe(true);
    }
  });

  it('carries representative GB profile and pipe dimensions', () => {
    const channel = findFamily('gb-706-channel')!;
    expect(channel.rows.find((r) => r.designation === '[200 × 73 × 7 × 1000')!.params).toMatchObject({ h: 200, b: 73, tw: 7, tf: 11 });
    const angle = findFamily('gb-706-angle')!;
    expect(angle.rows.find((r) => r.designation === 'L 100 × 8 × 1000')!.params).toMatchObject({ a: 100, t: 8 });
    const pipe = findFamily('gb-8163-pipe')!;
    expect(pipe.rows.find((r) => r.designation === '325 × 8 × 1000')!.params).toMatchObject({ d: 325, t: 8 });
    const elbow90 = findFamily('gb-12459-elbow90')!;
    expect(elbow90.rows.find((r) => r.designation === 'DN300')!.params).toMatchObject({ d: 323.9, A: 457, angle: 90 });
    const elbow45 = findFamily('gb-12459-elbow45')!;
    expect(elbow45.rows.find((r) => r.designation === 'DN300 45')!.params).toMatchObject({ R: 457, B: 190, angle: 45 });
    const tee = findFamily('gb-12459-tee')!;
    expect(tee.rows.find((r) => r.designation === 'DN200')!.params).toMatchObject({ d: 219.1, C: 178, M: 178 });
    const reducer = findFamily('gb-12459-reducer')!;
    expect(reducer.rows.find((r) => r.designation === 'DN300 × DN250')!.params).toMatchObject({ d1: 323.9, d2: 273, L: 203 });
  });
});

describe('expanded standard library', () => {
  it('registers three couplings, two lifting families and a manhole family', () => {
    const expected: [string, number][] = [
      ['gb-4323-lt-coupling', 6], ['gb-5014-lx-coupling', 4], ['gb-5843-gy-coupling', 5],
      ['gb-825-eye-bolt', 8], ['gb-25854-d-shackle', 6], ['hg-21515-manhole', 4],
      ['gb-12459-reducing-tee', 7], ['gb-12234-gate-valve', 9], ['gb-10595-idler', 8], ['gb-10433-weld-stud', 6],
    ];
    for (const [id, count] of expected) {
      const family = findFamily(id);
      expect(family, id).toBeTruthy();
      expect(family!.rows.length, id).toBe(count);
    }
  });

  it('builds the largest coupling, eye bolt, shackle and manhole without warnings', async () => {
    for (const id of ['gb-4323-lt-coupling', 'gb-5014-lx-coupling', 'gb-5843-gy-coupling', 'gb-825-eye-bolt', 'gb-25854-d-shackle', 'hg-21515-manhole', 'gb-12459-reducing-tee', 'gb-12234-gate-valve', 'gb-10595-idler', 'gb-10433-weld-stud']) {
      const family = findFamily(id)!;
      const row = family.rows[family.rows.length - 1];
      const builder = new ModelBuilder();
      const result = await builder.build(req(family.make(row).features));
      expect(result.status.every((s) => s.ok && !s.warning), `${id} ${row.designation}`).toBe(true);
      expect(builder.massProperties()!.volume, `${id} ${row.designation}`).toBeGreaterThan(0);
    }
  });
});

describe('library statistics', () => {
  it('counts families, sizes and standards per category', () => {
    const stats = libraryStatistics();
    expect(stats.families).toBe(LIBRARY_FAMILIES.length);
    expect(stats.sizes).toBeGreaterThan(stats.families);
    expect(stats.categories.reduce((n, c) => n + c.families, 0)).toBe(stats.families);
    expect(stats.categories.reduce((n, c) => n + c.sizes, 0)).toBe(stats.sizes);
    for (const category of stats.categories) expect(category.standards.length).toBeGreaterThan(0);
  });
});
