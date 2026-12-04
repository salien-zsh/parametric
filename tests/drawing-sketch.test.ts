import { describe, expect, it } from 'vitest';
import { buildSheet } from '../src/drawing/sheet';
import { validDrawing } from '../src/model/validate-drawing';
import type { DrawingDoc } from '../src/model/types';

const doc = (sketch: NonNullable<DrawingDoc['sketches']>[number]): DrawingDoc => ({
  sheet: 'A4', landscape: true, scale: 1, title: '', drawnBy: '', notes: '',
  views: [], sketches: [sketch],
});

const info = { partName: 'Box', material: 'Steel', units: 'mm', date: '2026-01-01', formatLength: (mm: number) => String(mm), bom: [] };

describe('drawing sketches', () => {
  it('draws lines, rectangles and circles as paper-space line work', () => {
    const sheet = buildSheet(doc({
      id: 's1',
      entities: [
        { kind: 'line', a: [20, 20], b: [80, 20] },
        { kind: 'rectangle', a: [30, 40], b: [70, 60] },
        { kind: 'circle', c: [100, 50], r: 10 },
      ],
    }), new Map(), info);
    const lines = sheet.items.filter((it) => it.t === 'line');
    const rects = sheet.items.filter((it) => it.t === 'rect');
    const circles = sheet.items.filter((it) => it.t === 'circle');
    expect(lines.some((it) => it.t === 'line' && it.x1 === 20 && it.x2 === 80)).toBe(true);
    expect(rects.some((it) => it.t === 'rect' && it.x === 30 && it.w === 40)).toBe(true);
    expect(circles.some((it) => it.t === 'circle' && it.x === 100 && it.r === 10)).toBe(true);
  });

  it('accepts valid sketch entities and rejects a zero-radius circle', () => {
    expect(validDrawing(doc({ id: 's1', entities: [{ kind: 'circle', c: [10, 10], r: 5 }] }))).toBe(true);
    expect(validDrawing(doc({ id: 's1', entities: [{ kind: 'circle', c: [10, 10], r: 0 }] }))).toBe(false);
    expect(validDrawing(doc({ id: 's1', entities: [{ kind: 'rectangle', a: [0, 0], b: [10, 5] }] }))).toBe(true);
  });
});
