import { beforeAll, describe, expect, it } from 'vitest';
import init from 'replicad-opencascadejs';
import { ModelBuilder } from '../src/kernel/build';
import { setOc } from '../src/kernel/occ';
import { LIBRARY_FAMILIES } from '../src/resources/library';
import { req } from './helpers';

beforeAll(async () => {
  setOc(await init());
});

describe('resource library generators', () => {
  it('builds every family\'s first size into a solid', async () => {
    for (const family of LIBRARY_FAMILIES) {
      const doc = family.make(family.rows[0]);
      const builder = new ModelBuilder();
      const result = await builder.build(req(doc.features));
      expect(result.status.every((s) => s.ok), family.id).toBe(true);
      expect(builder.massProperties()!.volume, family.id).toBeGreaterThan(0);
    }
  });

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
