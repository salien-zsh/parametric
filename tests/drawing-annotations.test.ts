import { describe, expect, it } from 'vitest';
import { buildSheet, parseScaleLabel, type Item, type SheetInfo } from '../src/drawing/sheet';
import { toDxf } from '../src/drawing/dxf';
import type { DrawingDoc } from '../src/model/types';

const projection = { id: 'v1', visible: ['M 0 0 L 60 0 L 60 -40 L 0 -40 Z'], hidden: [], bounds: [0, -40, 60, 0] as [number, number, number, number] };
const info = (extra: Partial<SheetInfo> = {}): SheetInfo => ({
  partName: 'Plate', material: 'Steel', units: 'mm', date: '2026-01-01', formatLength: (mm) => String(mm), bom: [], ...extra,
});
const doc = (view: Partial<DrawingDoc['views'][number]> = {}): DrawingDoc => ({
  sheet: 'A4', landscape: true, scale: 1, title: '', drawnBy: '', notes: '',
  views: [{ id: 'v1', kind: 'front', x: 100, y: 80, hidden: false, dims: false, ...view }],
});

describe('centre marks and balloons', () => {
  it('draws a centre mark on each circle facing the view', () => {
    const sheet = buildSheet(doc({ centers: true }), new Map([['v1', projection]]), info({
      annotations: new Map([['v1', { circles: [{ x: 20, y: -20, r: 5 }, { x: 40, y: -20, r: 5 }], balloons: [] }]]),
    }));
    const thin = sheet.items.filter((it) => it.t === 'line' && it.w === 0.18);
    // Two crosses of two lines each, plus the dashed centre lines around them.
    expect(thin.length).toBeGreaterThanOrEqual(8);
    const dashed = sheet.items.filter((it) => it.t === 'line' && it.dash);
    expect(dashed.length).toBeGreaterThan(0);
  });

  it('draws balloons with the bill-of-materials numbers', () => {
    const sheet = buildSheet(doc({ balloons: true }), new Map([['v1', projection]]), info({
      annotations: new Map([['v1', { circles: [], balloons: [{ x: 20, y: -20, item: 1 }, { x: 40, y: -20, item: 2 }] }]]),
      bom: [{ item: 1, part: 'A', quantity: 1, material: 'Steel' }, { item: 2, part: 'B', quantity: 1, material: 'Steel' }],
    }));
    const circles = sheet.items.filter((it) => it.t === 'circle');
    expect(circles).toHaveLength(2);
    const numbers = sheet.items.filter((it) => it.t === 'text').map((it) => it.s);
    expect(numbers).toContain('1');
    expect(numbers).toContain('2');
  });
});

describe('manual annotations and derived-view marks', () => {
  it('turns a view on the sheet in 90° steps without turning its label', () => {
    const sheet = buildSheet(doc({ rotation: 90 }), new Map([['v1', projection]]), info());
    const path = sheet.items.find((it) => it.t === 'path');
    expect(path?.xf).toEqual({ angle: 90, cx: 100, cy: 80 });
    const label = sheet.items.find((it) => it.t === 'text' && it.s === 'FRONT');
    expect(label?.xf).toBeUndefined();
    const frame = sheet.frames[0];
    expect(frame.x1 - frame.x0).toBeCloseTo(40);
    expect(frame.y1 - frame.y0).toBeCloseTo(60);
    const half = buildSheet(doc({ rotation: 180 }), new Map([['v1', projection]]), info());
    expect(half.items.find((it) => it.t === 'path')?.xf?.angle).toBe(180);
    expect(half.frames[0].x1 - half.frames[0].x0).toBeCloseTo(60);
  });

  it('cuts a breakout region and shows the edges hidden behind it', () => {
    const hiddenProjection = { ...projection, hidden: ['M 10 -10 L 50 -10 L 50 -5 Z'] };
    const sheet = buildSheet(doc({ breakouts: [{ x: 0, y: -40, w: 30, h: 40 }] }), new Map([['v1', hiddenProjection]]), info());
    expect(sheet.items.filter((it) => it.t === 'rect' && it.fill)).toHaveLength(1);
    const promoted = sheet.items.filter((it) => it.t === 'path' && !it.dash && it.d.startsWith('M 10.0000 -10.0000'));
    expect(promoted).toHaveLength(1);
    const borders = sheet.items.filter((it) => it.t === 'rect' && !it.fill);
    expect(borders.some((it) => it.t === 'rect' && it.sw > 0.3)).toBe(true);
  });

  it('honours Fusion display styles and the view label switches', () => {
    const hiddenProjection = { ...projection, hidden: ['M 0 0 L 30 0'] };
    const paths = (view: Partial<DrawingDoc['views'][number]>) => buildSheet(doc(view), new Map([['v1', hiddenProjection]]), info()).items.filter((it) => it.t === 'path');
    const withHidden = paths({ displayStyle: 'hidden' });
    expect(withHidden.some((it) => it.t === 'path' && it.dash)).toBe(true);
    const visible = paths({ displayStyle: 'visible' });
    expect(visible).toHaveLength(1);
    const wireframe = paths({ displayStyle: 'wireframe' });
    expect(wireframe).toHaveLength(2);
    expect(wireframe.every((it) => it.t === 'path' && !it.dash)).toBe(true);

    const custom = buildSheet(doc({ label: 'MOUNTING FACE' }), new Map([['v1', projection]]), info()).items.filter((it) => it.t === 'text').map((it) => it.s);
    expect(custom).toContain('MOUNTING FACE');
    const noLabel = buildSheet(doc({ showLabel: false }), new Map([['v1', projection]]), info()).items.filter((it) => it.t === 'text').map((it) => it.s);
    expect(noLabel).not.toContain('FRONT');
  });

  it('draws a manual centreline and a centre mark', () => {
    const d = doc();
    d.centerlines = [
      { id: 'cl1', view: 'v1', a: [10, -20], b: [50, -20], kind: 'line' },
      { id: 'cl2', view: 'v1', a: [20, -20], b: [25, -20], kind: 'mark' },
    ];
    const sheet = buildSheet(d, new Map([['v1', projection]]), info());
    const dashed = sheet.items.filter((it) => it.t === 'line' && it.dash);
    expect(dashed).toHaveLength(3);
    // The line runs past both picked ends; the mark spans the circle.
    expect(dashed.some((it) => it.t === 'line' && it.x1 < 80)).toBe(true);
  });

  it('draws a symmetry centreline and a circular centreline', () => {
    const d = doc();
    d.centerlines = [
      { id: 'cl1', view: 'v1', a: [10, -10], b: [50, -10], kind: 'symmetry' },
      { id: 'cl2', view: 'v1', a: [20, -20], b: [25, -20], kind: 'circular' },
    ];
    const sheet = buildSheet(d, new Map([['v1', projection]]), info());
    const dashed = sheet.items.filter((it) => it.t === 'line' && it.dash);
    expect(dashed).toHaveLength(3);
    // The circular centreline runs well past the 5 mm rim.
    const horizontal = dashed.find((it) => it.t === 'line' && Math.abs(it.y1 - it.y2) < 0.01 && it.x2 - it.x1 > 18);
    expect(horizontal).toBeTruthy();
  });

  it('hides the parts list without dropping the rows', () => {
    const d = doc();
    d.showBom = false;
    const rows = [{ item: 1, part: 'A', quantity: 1, material: 'Steel' }];
    const hidden = buildSheet(d, new Map([['v1', projection]]), info({ bom: rows }));
    expect(hidden.items.some((it) => it.t === 'text' && it.s === 'ITEM')).toBe(false);
    const shown = buildSheet({ ...d, showBom: true }, new Map([['v1', projection]]), info({ bom: rows }));
    expect(shown.items.some((it) => it.t === 'text' && it.s === 'ITEM')).toBe(true);
  });

  it('hides the title block and inserts a separate change table', () => {
    const d = doc();
    const noTitle = buildSheet({ ...d, showTitleBlock: false }, new Map([['v1', projection]]), info());
    expect(noTitle.items.some((it) => it.t === 'text' && it.s === 'DRAWN BY')).toBe(false);
    const withRev = buildSheet({ ...d, showTitleBlock: false, showRevisionTable: true }, new Map([['v1', projection]]), info());
    expect(withRev.items.some((it) => it.t === 'text' && it.s === 'CHANGE NO')).toBe(true);
    const titled = buildSheet({ ...d, showTitleBlock: true }, new Map([['v1', projection]]), info());
    expect(titled.items.some((it) => it.t === 'text' && it.s === 'DRAWN BY')).toBe(true);
  });

  it('marks the cutting line and letters on the section source view', () => {
    const d = doc();
    d.views.push({ id: 'v2', kind: 'section', x: 160, y: 60, hidden: false, dims: false, section: { axis: 'x', offset: 0, flip: false, source: 'v1' } });
    const sheet = buildSheet(d, new Map([['v1', projection], ['v2', projection]]), info());
    const labels = sheet.items.filter((it) => it.t === 'text' && it.s === 'A');
    expect(labels).toHaveLength(2);
    const cut = sheet.items.find((it) => it.t === 'line' && it.x1 === 100 && it.y1 < 80 && it.y2 > 80);
    expect(cut).toBeTruthy();
  });

  it('circles the detail window on its source view', () => {
    const d = doc();
    d.views.push({ id: 'v2', kind: 'detail', x: 170, y: 60, hidden: false, dims: false, detail: { source: 'v1', x: 20, y: -20, radius: 5, scale: 2 } });
    const detailProjection = { ...projection, id: 'v2', bounds: [0, -10, 10, 0] as [number, number, number, number] };
    const sheet = buildSheet(d, new Map([['v1', projection], ['v2', detailProjection]]), info());
    const marks = sheet.items.filter((it) => it.t === 'circle' && Math.abs(it.x - 90) < 0.01 && Math.abs(it.y - 80) < 0.01 && it.r === 5);
    expect(marks).toHaveLength(1);
    expect(sheet.items.some((it) => it.t === 'text' && it.s === 'A')).toBe(true);
  });
});

describe('DXF export', () => {
  it('writes entities on named layers with y flipped', () => {
    const items: Item[] = [
      { t: 'line', x1: 10, y1: 20, x2: 30, y2: 20, w: 0.35 },
      { t: 'path', d: 'M 0 0 L 10 0 L 10 10 Z', tx: 5, ty: 7, s: 2, w: 0.35 },
      { t: 'rect', x: 1, y: 2, w: 50, h: 30, sw: 0.5 },
      { t: 'circle', x: 20, y: 20, r: 3, sw: 0.3 },
      { t: 'text', s: 'SECTION A-A', x: 12, y: 30, size: 2.6, anchor: 'middle' },
    ];
    const dxf = toDxf(items, 297, 210);
    expect(dxf.startsWith('0\nSECTION')).toBe(true);
    expect(dxf).toContain('ENTITIES');
    expect(dxf).toContain('LAYER');
    expect(dxf).toContain('VIEW');
    expect(dxf).toContain('BALLOON');
    expect(dxf).toContain('SECTION A-A');
    // The line at y = 20 becomes 210 - 20 = 190 in DXF.
    const tokens = dxf.split('\n');
    const at = tokens.indexOf('LINE');
    expect(tokens[at + 5]).toBe('20');
    expect(Number(tokens[at + 6])).toBeCloseTo(190, 6);
    // Path points are transformed by tx/ty/s and flipped too: (10,10) -> (25,27) -> 183.
    expect(dxf.split('\n').filter((t) => t === 'LINE').length).toBeGreaterThanOrEqual(8);
  });

  it('exports a whole sheet', () => {
    const sheet = buildSheet(doc({ centers: true }), new Map([['v1', projection]]), info({
      annotations: new Map([['v1', { circles: [{ x: 20, y: -20, r: 4 }], balloons: [] }]]),
    }));
    const dxf = toDxf(sheet.items, sheet.w, sheet.h);
    expect(dxf.endsWith('0\nEOF\n')).toBe(true);
    expect(dxf.split('\n').filter((t) => t === 'TEXT').length).toBeGreaterThan(3);
  });
});

describe('title block fields', () => {
  it('shows the drawing number and revision', () => {
    const sheet = buildSheet({ ...doc(), number: 'DWG-001', revision: 'B' }, new Map([['v1', projection]]), info());
    const texts = sheet.items.filter((it) => it.t === 'text').map((it) => it.s);
    expect(texts).toContain('DWG-001');
    expect(texts).toContain('B');
    expect(texts).toContain('DWG NO');
    expect(texts).toContain('REV');
  });
});

describe('sheet notes', () => {
  it('prints the notes at the top left', () => {
    const sheet = buildSheet({ ...doc(), notes: 'Deburr all edges\nTolerance ISO 2768-m' }, new Map([['v1', projection]]), info());
    const texts = sheet.items.filter((it) => it.t === 'text').map((it) => it.s);
    expect(texts).toContain('NOTES');
    expect(texts).toContain('Deburr all edges');
    expect(texts).toContain('Tolerance ISO 2768-m');
  });
});

describe('bill of materials', () => {
  it('shows a description column from the part drawing title', () => {
    const sheet = buildSheet(doc(), new Map([['v1', projection]]), info({
      bom: [{ item: 1, part: 'Plate', description: 'Base plate', quantity: 2, material: 'Steel' }],
    }));
    const texts = sheet.items.filter((it) => it.t === 'text').map((it) => it.s);
    expect(texts).toContain('DESCRIPTION');
    expect(texts).toContain('Base plate');
    expect(texts).toContain('QTY');
  });
});

describe('bill of materials size', () => {
  it('caps the table at the ten rows the layout reserves', () => {
    const bom = Array.from({ length: 20 }, (_, i) => ({ item: i + 1, part: `Part${i + 1}`, quantity: 1, material: 'Steel' }));
    const sheet = buildSheet(doc(), new Map([['v1', projection]]), info({ bom }));
    const texts = sheet.items.filter((it) => it.t === 'text').map((it) => it.s);
    expect(texts).toContain('Part10');
    expect(texts).not.toContain('Part11');
    expect(texts).not.toContain('Part20');
  });
});

describe('exploded assembly drawings', () => {
  it('marks the isometric view as exploded', () => {
    const explodedDoc = doc({ id: 'v1', kind: 'isometric', showLabel: true });
    const sheet = buildSheet(explodedDoc, new Map([['v1', projection]]), info({ exploded: true }));
    const texts = sheet.items.filter((it) => it.t === 'text').map((it) => it.s);
    expect(texts).toContain('ISOMETRIC (EXPLODED)');
  });
});

describe('manual dimensions', () => {
  it('draws a linear dimension with its true model length', () => {
    const withDim: DrawingDoc = {
      ...doc(),
      dimensions: [{ id: 'dim1', view: 'v1', a: [0, 0], b: [60, 0], offset: 10 }],
    };
    const sheet = buildSheet(withDim, new Map([['v1', projection]]), info());
    const texts = sheet.items.filter((it) => it.t === 'text').map((it) => it.s);
    expect(texts).toContain('60');
    // Two arrow heads and the dimension line.
    expect(sheet.items.filter((it) => it.t === 'tri').length).toBeGreaterThanOrEqual(2);
    expect(sheet.items.filter((it) => it.t === 'line').length).toBeGreaterThanOrEqual(3);
  });

  it('uses the sheet style for arrow size, text height, gap and line width', () => {
    const withDim: DrawingDoc = {
      ...doc(),
      style: { font: 'gb', arrowSize: 4, textHeight: 5, lineGap: 2, lineWidth: 0.5 },
      dimensions: [{ id: 'dim1', view: 'v1', a: [0, 0], b: [60, 0], offset: 10 }],
    };
    const sheet = buildSheet(withDim, new Map([['v1', projection]]), info());
    const label = sheet.items.find((it) => it.t === 'text' && it.s === '60');
    expect(label && label.t === 'text' ? label.size : 0).toBeCloseTo(5, 6);
    const arrows = sheet.items.filter((it) => it.t === 'tri') as Extract<Item, { t: 'tri' }>[];
    // Each arrowhead reaches 4 mm back from its tip.
    for (const a of arrows) {
      expect(Math.max(a.a[0], a.b[0], a.c[0]) - Math.min(a.a[0], a.b[0], a.c[0])).toBeCloseTo(4, 6);
    }
    expect(sheet.items.filter((it) => it.t === 'line' && it.w === 0.5).length).toBeGreaterThanOrEqual(3);
  });

  it('shows an override text instead of the measured value', () => {
    const withDim: DrawingDoc = {
      ...doc(),
      dimensions: [{ id: 'dim1', view: 'v1', a: [0, 0], b: [60, 0], offset: 10, text: '60 REF' }],
    };
    const texts = buildSheet(withDim, new Map([['v1', projection]]), info()).items
      .filter((it) => it.t === 'text').map((it) => it.s);
    expect(texts).toContain('60 REF');
    expect(texts).not.toContain('60');
  });

  it('measures only one axis for horizontal and vertical dimensions', () => {
    const withDims: DrawingDoc = {
      ...doc(),
      dimensions: [
        { id: 'dim1', view: 'v1', a: [0, 0], b: [60, -40], offset: 10, kind: 'horizontal' },
        { id: 'dim2', view: 'v1', a: [0, 0], b: [60, -40], offset: 10, kind: 'vertical' },
      ],
    };
    const texts = buildSheet(withDims, new Map([['v1', projection]]), info()).items
      .filter((it) => it.t === 'text').map((it) => it.s);
    expect(texts).toContain('60');
    expect(texts).toContain('40');
  });

  it('draws diameter and radius dimensions from a centre and rim point', () => {
    const withDims: DrawingDoc = {
      ...doc(),
      dimensions: [
        { id: 'dim1', view: 'v1', a: [20, -20], b: [25, -20], offset: 10, kind: 'diameter' },
        { id: 'dim2', view: 'v1', a: [40, -20], b: [45, -20], offset: 10, kind: 'radius' },
      ],
    };
    const texts = buildSheet(withDims, new Map([['v1', projection]]), info()).items
      .filter((it) => it.t === 'text').map((it) => it.s);
    expect(texts).toContain('Ø10');
    expect(texts).toContain('R5');
  });

  it('prints a symmetric tolerance and fit class after the value', () => {
    const withDim: DrawingDoc = {
      ...doc(),
      dimensions: [{ id: 'dim1', view: 'v1', a: [0, 0], b: [60, 0], offset: 10, tolerance: { upper: 0.02, lower: -0.02, fit: 'H7' } }],
    };
    const texts = buildSheet(withDim, new Map([['v1', projection]]), info()).items
      .filter((it) => it.t === 'text').map((it) => it.s);
    expect(texts).toContain('60 H7 ±0.02');
  });

  it('prints unequal upper and lower deviations as a stack', () => {
    const withDim: DrawingDoc = {
      ...doc(),
      dimensions: [{ id: 'dim1', view: 'v1', a: [0, 0], b: [60, 0], offset: 10, tolerance: { upper: 0.02, lower: -0.01 } }],
    };
    const sheet = buildSheet(withDim, new Map([['v1', projection]]), info());
    const labels = sheet.items.filter((it): it is Extract<Item, { t: 'text' }> => it.t === 'text');
    const texts = labels.map((it) => it.s);
    expect(texts).toContain('60');
    expect(texts).toContain('+0.02');
    expect(texts).toContain('-0.01');
    // The deviation block is stacked, so the combined inline form is gone.
    expect(texts).not.toContain('60 +0.02/-0.01');
    const main = labels.find((it) => it.s === '60')!;
    const upper = labels.find((it) => it.s === '+0.02')!;
    const lower = labels.find((it) => it.s === '-0.01')!;
    expect(upper.x).toBeGreaterThan(main.x);
    expect(lower.x).toBeGreaterThan(main.x);
    expect(upper.y).toBeLessThan(lower.y);
  });

  it('stacks deviations across the text direction for vertical dimensions', () => {
    const withDim: DrawingDoc = {
      ...doc(),
      dimensions: [
        { id: 'dim1', view: 'v1', a: [0, 0], b: [0, 60], offset: 10, kind: 'vertical', tolerance: { upper: 0.02, lower: -0.01 } },
      ],
    };
    const texts = buildSheet(withDim, new Map([['v1', projection]]), info()).items
      .filter((it): it is Extract<Item, { t: 'text' }> => it.t === 'text')
      .filter((it) => ['60', '+0.02', '-0.01'].includes(it.s));
    expect(texts).toHaveLength(3);
    expect(texts.every((it) => it.rotate === -90)).toBe(true);
    const upper = texts.find((it) => it.s === '+0.02')!;
    const lower = texts.find((it) => it.s === '-0.01')!;
    expect(upper.x).toBeLessThan(lower.x);
    expect(upper.size).toBeLessThan(texts.find((it) => it.s === '60')!.size);
  });

  it('draws a GB/T 131 surface-roughness symbol with its value', () => {
    const withRoughness: DrawingDoc = {
      ...doc(),
      roughness: [{ id: 'r1', view: 'v1', p: [0, 0], offset: 10, symbol: 'material', parameter: 'Ra', value: 3.2 }],
    };
    const items = buildSheet(withRoughness, new Map([['v1', projection]]), info()).items;
    const texts = items.filter((it) => it.t === 'text').map((it) => it.s);
    expect(texts).toContain('Ra 3.2');
    // Leader, short and long legs, material bar and the horizontal value line.
    expect(items.filter((it) => it.t === 'line').length).toBeGreaterThanOrEqual(5);
    expect(items.some((it) => it.t === 'tri')).toBe(true);
  });

  it('places a GB roughness symbol at the chosen leader end', () => {
    const withRoughness: DrawingDoc = {
      ...doc(),
      roughness: [{ id: 'r1', view: 'v1', p: [0, 0], end: [30, -20], offset: 10, symbol: 'material', parameter: 'Ra', value: 3.2 }],
    };
    const items = buildSheet(withRoughness, new Map([['v1', projection]]), info()).items;
    // The view origin is at (70, 100); the leader must end at the free point, not the default offset.
    const leader = items.find((it) => it.t === 'line'
      && Math.abs(it.x1 - 70) < 0.01 && Math.abs(it.y1 - 100) < 0.01
      && Math.abs(it.x2 - 100) < 0.01 && Math.abs(it.y2 - 80) < 0.01);
    expect(leader).toBeTruthy();
  });

  it('draws the prohibition circle and converts roughness values for inch sheets', () => {
    const withRoughness: DrawingDoc = {
      ...doc(),
      roughness: [{ id: 'r1', view: 'v1', p: [0, 0], offset: 10, symbol: 'prohibited', parameter: 'Ra', value: 3.2 }],
    };
    const items = buildSheet(withRoughness, new Map([['v1', projection]]), info({ units: 'in' })).items;
    expect(items.filter((it) => it.t === 'circle')).toHaveLength(1);
    expect(items.filter((it) => it.t === 'text').map((it) => it.s)).toContain('Ra 125.98 µin');
  });

  it('draws a GB datum triangle, leader and lettered box', () => {
    const withDatum: DrawingDoc = {
      ...doc(),
      datums: [{ id: 'a1', view: 'v1', p: [0, 0], offset: 12, label: 'B' }],
    };
    const items = buildSheet(withDatum, new Map([['v1', projection]]), info()).items;
    expect(items.some((it) => it.t === 'tri')).toBe(true);
    expect(items.some((it) => it.t === 'rect' && it.w === 8 && it.h === 8)).toBe(true);
    expect(items.filter((it) => it.t === 'text').map((it) => it.s)).toContain('B');
  });

  it('draws a feature-control frame with its symbol, tolerance and datums', () => {
    const framed: DrawingDoc = {
      ...doc(),
      featureFrames: [{ id: 'f1', view: 'v1', p: [0, 0], offset: 14, symbol: 'position', tolerance: 0.2, diameter: true, datum: 'A|C' }],
    };
    const items = buildSheet(framed, new Map([['v1', projection]]), info()).items;
    expect(items.some((it) => it.t === 'rect' && it.h === 8)).toBe(true);
    expect(items.filter((it) => it.t === 'text').map((it) => it.s)).toEqual(expect.arrayContaining(['A', 'C']));
    // The position icon is a circle crossed by two lines; the leader carries an arrowhead.
    expect(items.filter((it) => it.t === 'circle').length).toBeGreaterThanOrEqual(1);
    expect(items.filter((it) => it.t === 'tri').length).toBeGreaterThanOrEqual(1);
  });

  it('renders every supported geometric characteristic', () => {
    const symbols: DrawingDoc['featureFrames'] = (['straightness', 'flatness', 'circularity', 'cylindricity', 'perpendicularity', 'parallelism', 'position', 'concentricity'] as const)
      .map((symbol, i) => ({ id: `f${i}`, view: 'v1', p: [0, 0], offset: 14, symbol, tolerance: 0.1 }));
    const items = buildSheet({ ...doc(), featureFrames: symbols }, new Map([['v1', projection]]), info()).items;
    expect(items.filter((it) => it.t === 'rect' && it.h === 8)).toHaveLength(8);
  });

  it('circles material-condition modifiers after the tolerance and each datum', () => {
    const framed: DrawingDoc = {
      ...doc(),
      featureFrames: [{
        id: 'f1', view: 'v1', p: [0, 0], offset: 14, symbol: 'position', tolerance: 0.2,
        diameter: true, modifier: 'maximum', datum: 'A', datumModifier: 'maximum',
      }],
    };
    const items = buildSheet(framed, new Map([['v1', projection]]), info()).items;
    const texts = items.filter((it) => it.t === 'text').map((it) => it.s);
    // One circled M after the tolerance and one after datum A, each with an M inside.
    expect(texts.filter((s) => s === 'M')).toHaveLength(2);
    expect(items.some((it) => it.t === 'text' && it.s === 'A')).toBe(true);
  });

  it('stacks a second row under one shared symbol cell', () => {
    const framed: DrawingDoc = {
      ...doc(),
      featureFrames: [{
        id: 'f1', view: 'v1', p: [0, 0], offset: 14, symbol: 'position', tolerance: 0.2,
        diameter: true, datum: 'A', rows: [{ tolerance: 0.1, datum: 'A', modifier: 'minimum' }],
      }],
    };
    const items = buildSheet(framed, new Map([['v1', projection]]), info()).items;
    expect(items.some((it) => it.t === 'rect' && it.h === 16)).toBe(true);
    expect(items.filter((it) => it.t === 'text').map((it) => it.s)).toEqual(expect.arrayContaining(['L']));
    // One position icon, not one per row.
    expect(items.filter((it) => it.t === 'circle').length).toBeGreaterThanOrEqual(2);
  });
});

describe('GB sheet frame', () => {
  it('draws the trim edge, a 25 mm binding edge and the 180 x 56 title block', () => {
    const sheet = buildSheet({ ...doc(), frame: 'gb' }, new Map([['v1', projection]]), info());
    const rects = sheet.items.filter((it) => it.t === 'rect');
    expect(rects).toContainEqual({ t: 'rect', x: 0, y: 0, w: 297, h: 210, sw: 0.25 });
    expect(rects).toContainEqual({ t: 'rect', x: 25, y: 5, w: 267, h: 200, sw: 0.7 });
    expect(rects).toContainEqual({ t: 'rect', x: 112, y: 149, w: 180, h: 56, sw: 0.7 });
  });

  it('fills the change and signature tables of the complete title block', () => {
    const sheet = buildSheet({ ...doc(), frame: 'gb', revision: 'R2', drawnBy: 'Li' }, new Map([['v1', projection]]), info());
    const texts = sheet.items.filter((it) => it.t === 'text').map((it) => it.s);
    for (const key of ['MARK', 'COUNT', 'ZONE', 'CHANGE NO', 'SIGN', 'DATE', 'PROCESS', 'STANDARD', 'APPROVE', 'WEIGHT (kg)']) {
      expect(texts).toContain(key);
    }
    expect(texts).toContain('R2');
    expect(texts).toContain('Li');
  });

  it('fills the signature roles and the extra change-table rows', () => {
    const sheet = buildSheet({
      ...doc(), frame: 'gb', checkedBy: 'Chen', processedBy: 'Li', standardizedBy: 'Zhao',
      approvedBy: 'Sun', stage: 'A1', weight: '2.53',
      changeRows: [{ mark: 'R3', count: '2', zone: 'B3', fileNo: 'ECN-7', sign: 'Wang', date: '2026-05-06' }],
    }, new Map([['v1', projection]]), info());
    const texts = sheet.items.flatMap((it) => (it.t === 'text' ? [it.s] : []));
    for (const value of ['Chen', 'Li', 'Zhao', 'Sun', 'A1', '2.53', 'R3', '2', 'B3', 'ECN-7', 'Wang', '2026-05-06']) {
      expect(texts).toContain(value);
    }
  });

  it('numbers the border zones and letters both sides', () => {
    const sheet = buildSheet({ ...doc(), frame: 'gb' }, new Map([['v1', projection]]), info());
    const textItems = sheet.items.flatMap((it) => (it.t === 'text' ? [it] : []));
    const top = textItems.filter((it) => it.size === 1.8 && it.y < 5).sort((a, b) => a.x - b.x).map((it) => it.s);
    expect(top).toEqual(['1', '2', '3', '4', '5']);
    const left = textItems.filter((it) => it.size === 1.8 && it.x < 20 && it.y > 5).map((it) => it.s).sort();
    expect(left).toEqual(['A', 'B', 'C', 'D']);
  });
});

describe('tolerance callouts', () => {
  it('draws the framed text with a leader to its point', () => {
    const withNote: DrawingDoc = {
      ...doc(),
      callouts: [{ id: 'note1', view: 'v1', p: [0, 0], text: 'POS 0.2 A' }],
    };
    const sheet = buildSheet(withNote, new Map([['v1', projection]]), info());
    const texts = sheet.items.filter((it) => it.t === 'text').map((it) => it.s);
    expect(texts).toContain('POS 0.2 A');
    expect(sheet.items.filter((it) => it.t === 'rect').length).toBeGreaterThanOrEqual(1);
    expect(sheet.items.filter((it) => it.t === 'line').length).toBeGreaterThanOrEqual(1);
  });
});

describe('hole callouts', () => {
  it('draws a diameter callout from a hole when the view asks for them', () => {
    const sheet = buildSheet(doc({ holes: true }), new Map([['v1', projection]]), info({
      annotations: new Map([['v1', { circles: [], balloons: [], holes: [{ x: 20, y: -20, r: 5 }] }]]),
    }));
    const texts = sheet.items.filter((it) => it.t === 'text').map((it) => it.s);
    expect(texts).toContain('Ø10');
    expect(sheet.items.filter((it) => it.t === 'line' && it.w === 0.18).length).toBeGreaterThanOrEqual(2);
  });
});

describe('thread callouts', () => {
  it('uses the supplied thread label instead of the diameter', () => {
    const sheet = buildSheet(doc({ holes: true }), new Map([['v1', projection]]), info({
      annotations: new Map([['v1', { circles: [], balloons: [], holes: [{ x: 20, y: -20, r: 2.5, label: 'M6 × 1.0' }] }]]),
    }));
    const texts = sheet.items.filter((it) => it.t === 'text').map((it) => it.s);
    expect(texts).toContain('M6 × 1.0');
  });
});

describe('view visibility', () => {
  it('hidden views keep their data but leave the sheet and its frames', () => {
    const sheet = buildSheet(doc({ visible: false }), new Map([['v1', projection]]), info());
    expect(sheet.items.some((it) => it.t === 'path' && it.view === 'v1')).toBe(false);
    expect(sheet.items.some((it) => it.t === 'text' && it.s === 'FRONT')).toBe(false);
    expect(sheet.frames).toHaveLength(0);
  });

  it('views are visible unless the browser eye was switched off', () => {
    const sheet = buildSheet(doc(), new Map([['v1', projection]]), info());
    expect(sheet.items.some((it) => it.t === 'path' && it.view === 'v1')).toBe(true);
    expect(sheet.frames).toHaveLength(1);
  });
});

describe('custom drawing scales', () => {  it('reads ratios, fractions and bare factors as drawing scales', () => {
    expect(parseScaleLabel('2:1')).toBe(2);
    expect(parseScaleLabel('1:2.5')).toBeCloseTo(0.4);
    expect(parseScaleLabel('1：5')).toBeCloseTo(0.2);
    expect(parseScaleLabel('1/4')).toBeCloseTo(0.25);
    expect(parseScaleLabel('3')).toBe(3);
  });

  it('rejects empty, zero and malformed scales', () => {
    expect(parseScaleLabel('')).toBeNull();
    expect(parseScaleLabel('1:0')).toBeNull();
    expect(parseScaleLabel('wide')).toBeNull();
    expect(parseScaleLabel('-1:2')).toBeNull();
  });
});
