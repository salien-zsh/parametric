import { describe, expect, it } from 'vitest';
import { buildSheet } from '../src/drawing/sheet';
import { validDrawing } from '../src/model/validate-drawing';
import type { DrawingDoc, DrawingWeldType } from '../src/model/types';
import type { ProjectionResult } from '../src/kernel/protocol';

const info = { partName: 'Box', material: 'Steel', units: 'mm', date: '2026-01-01', formatLength: (mm: number) => String(mm), bom: [] };

const doc = (extra: Partial<DrawingDoc> = {}): DrawingDoc => ({
  sheet: 'A4', landscape: true, scale: 1, title: '', drawnBy: '', notes: '', views: [], ...extra,
});

const view = { id: 'v1', kind: 'front' as const, x: 100, y: 100, hidden: false, dims: false };
const projection: ProjectionResult = { id: 'v1', visible: ['M0 0L20 0L20 20L0 20Z'], hidden: [], bounds: [0, 0, 20, 20] };

describe('drawing text, revision clouds and weld symbols', () => {
  it('draws free text, leader text and their leader line', () => {
    const sheet = buildSheet(doc({
      views: [view],
      texts: [
        { id: 't1', x: 40, y: 40, text: 'NOTE 1' },
        { id: 't2', x: 160, y: 40, text: 'DETAIL', leader: { view: 'v1', p: [10, 10] } },
      ],
    }), new Map([['v1', projection]]), info);
    const texts = sheet.items.filter((it) => it.t === 'text' && (it.s === 'NOTE 1' || it.s === 'DETAIL'));
    expect(texts).toHaveLength(2);
    expect(texts[0]).toMatchObject({ x: 40, y: 40, s: 'NOTE 1' });
    // The leader runs from the projected point to the note.
    const leader = sheet.items.find((it) => it.t === 'line' && it.x2 === 160 && it.y2 === 40);
    expect(leader).toBeTruthy();
    // An arrowhead touches the feature end.
    expect(sheet.items.some((it) => it.t === 'tri')).toBe(true);
  });

  it('draws a revision cloud as a closed scalloped path with its label', () => {
    const sheet = buildSheet(doc({ revisions: [{ id: 'r1', x: 20, y: 30, w: 40, h: 20, label: 'A' }] }), new Map(), info);
    const cloud = sheet.items.find((it) => it.t === 'path' && it.d.includes('Q'));
    expect(cloud?.t).toBe('path');
    expect(cloud?.t === 'path' && cloud.d.startsWith('M')).toBe(true);
    expect(sheet.items.some((it) => it.t === 'text' && it.s === 'A')).toBe(true);
  });

  it('draws a weld symbol with reference line, glyph and size', () => {
    const sheet = buildSheet(doc({
      views: [view],
      welds: [{ id: 'w1', view: 'v1', p: [10, 10], offset: 18, type: 'fillet', size: 6, length: 25 }],
    }), new Map([['v1', projection]]), info);
    expect(sheet.items.some((it) => it.t === 'tri')).toBe(true);
    expect(sheet.items.some((it) => it.t === 'text' && it.s === '6')).toBe(true);
    expect(sheet.items.some((it) => it.t === 'text' && it.s === '-25')).toBe(true);
  });

  it('validates notes, clouds and welds but rejects impossible sizes', () => {
    expect(validDrawing(doc({
      texts: [{ id: 't1', x: 10, y: 10, text: 'OK', leader: { view: 'v1', p: [0, 0] } }],
      revisions: [{ id: 'r1', x: 10, y: 10, w: 20, h: 10 }],
      welds: [{ id: 'w1', view: 'v1', p: [0, 0], offset: 10, type: 'square', size: 4 }],
    }))).toBe(true);
    expect(validDrawing(doc({ texts: [{ id: 't1', x: 10, y: 10, text: 'x', angle: 9999 }] }))).toBe(false);
    expect(validDrawing(doc({ revisions: [{ id: 'r1', x: 10, y: 10, w: 0, h: 10 }] }))).toBe(false);
    expect(validDrawing(doc({ welds: [{ id: 'w1', view: 'v1', p: [0, 0], offset: 10, type: 'bad' as DrawingWeldType }] }))).toBe(false);
  });
});
