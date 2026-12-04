import { beforeAll, describe, expect, it } from 'vitest';
import init from 'replicad-opencascadejs';
import { ModelBuilder } from '../src/kernel/build';
import { setOc } from '../src/kernel/occ';
import { buildSheet, parseLoops } from '../src/drawing/sheet';
import type { DrawingDoc } from '../src/model/types';
import { extrude, rect, req, sketch } from './helpers';

beforeAll(async () => {
  setOc(await init());
});

const box = async () => {
  const builder = new ModelBuilder();
  await builder.build(req([sketch('s1', rect(0, 0, 60, 40)), extrude('e1', 's1', 20)]) as never);
  return builder;
};

describe('break views', () => {
  it('removes a band and closes the view up horizontally', async () => {
    const builder = await box();
    const [full] = builder.project([{ id: 'v1', dir: [0, 0, 1], x: [1, 0, 0] }]);
    const [broken] = builder.project([{
      id: 'v2', dir: [0, 0, 1], x: [1, 0, 0],
      breaks: [{ orientation: 'horizontal', start: 20, end: 30, gap: 5 }],
    }]);
    // 60 wide, minus the 10 mm band, plus the 5 mm gap left between the parts.
    expect(broken.bounds![2] - broken.bounds![0]).toBeCloseTo(55, 2);
    expect(full.bounds![2] - full.bounds![0]).toBeCloseTo(60, 2);
    // The shortened view still contains both outer edges of the box.
    const paths = parseLoops([...broken.visible, ...broken.hidden]);
    const xs = paths.flat().map(([x]) => x);
    expect(Math.min(...xs)).toBeCloseTo(0, 2);
    expect(Math.max(...xs)).toBeCloseTo(55, 2);
  });

  it('removes a band and closes the view up vertically', async () => {
    const builder = await box();
    const [broken] = builder.project([{
      id: 'v3', dir: [0, 0, 1], x: [1, 0, 0],
      breaks: [{ orientation: 'vertical', start: 10, end: 20, gap: 4 }],
    }]);
    // 40 high, minus the 10 mm band, plus the 4 mm gap.
    expect(broken.bounds![3] - broken.bounds![1]).toBeCloseTo(34, 2);
  });

  it('supports more than one break in the same view', async () => {
    const builder = await box();
    const [broken] = builder.project([{
      id: 'v4', dir: [0, 0, 1], x: [1, 0, 0],
      breaks: [
        { orientation: 'horizontal', start: 10, end: 20, gap: 3 },
        { orientation: 'horizontal', start: 40, end: 48, gap: 3 },
      ],
    }]);
    // 60 - 10 - 8 + 3 + 3.
    expect(broken.bounds![2] - broken.bounds![0]).toBeCloseTo(48, 2);
  });

  it('draws the shortened frame and freehand break lines', async () => {
    const builder = await box();
    const [projection] = builder.project([{
      id: 'v5', dir: [0, 0, 1], x: [1, 0, 0],
      breaks: [{ orientation: 'horizontal', start: 20, end: 30, gap: 5 }],
    }]);
    const doc: DrawingDoc = {
      sheet: 'A4', landscape: true, scale: 1, title: '', drawnBy: '', notes: '',
      views: [{
        id: 'v5', kind: 'front', x: 100, y: 80, hidden: true, dims: false,
        breaks: [{ orientation: 'horizontal', start: 20, end: 30, gap: 5 }],
      }],
    };
    const info = { partName: 'Box', material: 'Steel', units: 'mm', date: '2026-01-01', formatLength: (mm: number) => String(mm), bom: [] };
    const sheet = buildSheet(doc, new Map([['v5', projection]]), info);
    const frame = sheet.frames[0];
    expect(frame.x1 - frame.x0).toBeCloseTo(55, 2);
    // Two wavy break lines, made of many short 0.5 mm segments.
    expect(sheet.items.filter((it) => it.t === 'line' && it.w === 0.5).length).toBeGreaterThan(8);
  });
});
