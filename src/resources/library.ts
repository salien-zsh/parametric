// Standard-part resource library: family tables plus the generators that turn
// one table row into a part. Geometry is never stored in the table, so a new
// size only needs a new row.

import { newDocument } from '../model/document';
import type { Feature, PartDocument, SkEntity, SketchFeature } from '../model/types';
import { tr } from '../i18n';

export type LibraryParamKind = 'length' | 'count' | 'text' | 'angle';

export interface LibraryParam {
  key: string;
  label: string;
  kind: LibraryParamKind;
}

export interface LibraryRow {
  /** e.g. M6 × 20 */
  designation: string;
  params: Record<string, number | string>;
}

export interface LibraryConnectionPoint {
  id: string;
  name: string;
  kind: 'axis' | 'plane' | 'point';
  /** Position in part coordinates (mm). */
  origin: [number, number, number];
  /** Axis/face normal in part coordinates. */
  direction?: [number, number, number];
}

export interface LibraryFamily {
  id: string;
  category: string;
  standard: string;
  name: string;
  description: string;
  params: LibraryParam[];
  rows: LibraryRow[];
  make: (row: LibraryRow) => PartDocument;
  /** Built-in generator template for an imported user family. */
  templateId?: string;
  /** Where the part can mate: derived from the row's dimensions. */
  connectionPoints?: (row: LibraryRow) => LibraryConnectionPoint[];
}

const polygon = (prefix: string, pts: [number, number][]): SkEntity[] => {
  const entities: SkEntity[] = pts.map(([x, y], i) => ({ id: `${prefix}p${i}`, t: 'point', x, y }));
  pts.forEach((_, i) => entities.push({ id: `${prefix}l${i}`, t: 'line', a: `${prefix}p${i}`, b: `${prefix}p${(i + 1) % pts.length}` }));
  return entities;
};

/** Regular hexagon with the given width across flats. */
export const hexPoints = (acrossFlats: number, prefix = 'h'): SkEntity[] => {
  const r = acrossFlats / Math.sqrt(3);
  return polygon(prefix, Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i;
    return [Math.cos(a) * r, Math.sin(a) * r] as [number, number];
  }));
};

const baseSketch = (id: string, entities: SkEntity[], plane: SketchFeature['plane'] = { kind: 'base', plane: 'front' }): SketchFeature =>
  ({ id, name: id, type: 'sketch', plane, entities, constraints: [] });

const circleAt = (prefix: string, x: number, y: number, r: number): SkEntity[] => [
  { id: `${prefix}c`, t: 'point', x, y },
  { id: `${prefix}circle`, t: 'circle', c: `${prefix}c`, r },
];

const material = (doc: PartDocument, name: string, density: number, color = '#9aa3ad') => {
  doc.material = { name, density };
  doc.color = color;
  return doc;
};

export function makeHexBolt(row: LibraryRow): PartDocument {
  const d = Number(row.params.d);
  const L = Number(row.params.L);
  const s = Number(row.params.s);
  const k = Number(row.params.k);
  const doc = newDocument(`Hex Bolt ${row.designation}`);
  const head = baseSketch('s1', hexPoints(s, 'hh'));
  const shankPlane: Feature = { id: 'p1', name: tr("Shank plane"), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'front' }, offset: k, flip: false };
  const shank = baseSketch('s2', circleAt('sc', 0, 0, d / 2), { kind: 'feature', id: 'p1' });
  const headExtrude: Feature = { id: 'f1', name: tr("Head"), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: k, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const shankExtrude: Feature = { id: 'f2', name: tr("Shank"), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [head, headExtrude, shankPlane, shank, shankExtrude];
  doc.nextId = 20;
  return material(doc, 'Steel 8.8', 7850);
}

export function makeHexNut(row: LibraryRow): PartDocument {
  const d = Number(row.params.d);
  const s = Number(row.params.s);
  const m = Number(row.params.m);
  const doc = newDocument(`Hex Nut ${row.designation}`);
  const profile = baseSketch('s1', [...hexPoints(s, 'nh'), ...circleAt('nc', 0, 0, d / 2)]);
  const extrude: Feature = { id: 'f1', name: tr("Nut"), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: m, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [profile, extrude];
  doc.nextId = 10;
  return material(doc, 'Steel 8', 7850);
}

export function makePushInFitting(row: LibraryRow): PartDocument {
  const s = Number(row.params.s), h = Number(row.params.h), tD = Number(row.params.tD), tL = Number(row.params.tL), bore = Number(row.params.bore);
  const doc = newDocument('Push-in Fitting ' + row.designation);
  const lowerPlane: Feature = { id: 'p1', name: tr('Lower plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'front' }, offset: -tL, flip: false };
  const lower = baseSketch('s1', circleAt('pl', 0, 0, tD / 2), { kind: 'feature', id: 'p1' });
  const lowerStub: Feature = { id: 'f1', name: tr('Lower stub'), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: tL, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const body = baseSketch('s2', hexPoints(s, 'pf'));
  const bodyExtrude: Feature = { id: 'f2', name: tr('Body'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: h, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const upperPlane: Feature = { id: 'p2', name: tr('Upper plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'front' }, offset: h, flip: false };
  const upper = baseSketch('s3', circleAt('pu', 0, 0, tD / 2), { kind: 'feature', id: 'p2' });
  const upperStub: Feature = { id: 'f3', name: tr('Upper stub'), type: 'extrude', sketch: 's3', cut: false, end: 'blind', depth: tL, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const through = baseSketch('s4', circleAt('pb', 0, 0, bore / 2));
  const throughCut: Feature = { id: 'f4', name: tr('Through bore'), type: 'extrude', sketch: 's4', cut: true, end: 'blind', depth: h + 2 * tL + 4, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [lowerPlane, lower, lowerStub, body, bodyExtrude, upperPlane, upper, upperStub, through, throughCut];
  doc.nextId = 20;
  return material(doc, 'Brass', 8500, '#c9a96a');
}

export function makeVRing(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), D = Number(row.params.D), b = Number(row.params.b);
  const doc = newDocument('V-Ring ' + row.designation);
  // Slanted rubber ring that hugs the shaft and seals against a face.
  const profile = baseSketch('s1', polygon('vr', [[d / 2, 0], [D / 2, 0], [D / 2, b * 0.35], [d / 2 + b * 0.4, b]]));
  const revolve: Feature = { id: 'f1', name: tr("V-ring"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'NBR', 1200, '#2f3033');
}

export function makeFlangeBolt(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L), s = Number(row.params.s), k = Number(row.params.k);
  const fd = Number(row.params.fd), fh = Number(row.params.fh);
  const doc = newDocument('Flange Bolt ' + row.designation);
  const flangePlane: Feature = { id: 'p1', name: tr('Flange plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'front' }, offset: -fh, flip: false };
  const flange = baseSketch('s1', [...circleAt('fo', 0, 0, fd / 2), ...circleAt('fi', 0, 0, d / 2)], { kind: 'feature', id: 'p1' });
  const flangeExtrude: Feature = { id: 'f1', name: tr('Flange'), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: fh, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const head = baseSketch('s2', hexPoints(s, 'fh'));
  const headExtrude: Feature = { id: 'f2', name: tr('Head'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: k, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const shankPlane: Feature = { id: 'p2', name: tr('Shank plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'front' }, offset: k, flip: false };
  const shank = baseSketch('s3', circleAt('fs', 0, 0, d / 2), { kind: 'feature', id: 'p2' });
  const shankExtrude: Feature = { id: 'f3', name: tr('Shank'), type: 'extrude', sketch: 's3', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [flangePlane, flange, flangeExtrude, head, headExtrude, shankPlane, shank, shankExtrude];
  doc.nextId = 20;
  return material(doc, 'Steel 8.8', 7850);
}

export function makePneumaticCylinder(row: LibraryRow): PartDocument {
  const D = Number(row.params.D), L = Number(row.params.L);
  const rodD = Number(row.params.rodD), rodL = Number(row.params.rodL);
  const doc = newDocument('Pneumatic Cylinder ' + row.designation);
  const d = D / 2, r = rodD / 2, c = Math.max(2, D * 0.08), cd = d * 1.12;
  const profile = baseSketch('s1', polygon('pc', [
    [0, 0], [0, cd], [c, cd], [c, d], [L - c, d], [L - c, cd], [L, cd], [L, r], [L + rodL, r], [L + rodL, 0],
  ]));
  const revolve: Feature = { id: 'f1', name: tr('Cylinder'), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'x' }, end: 'blind', angle: 360, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'Aluminium', 2700, '#b7bfc7');
}

export function makeFlangeNut(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), s = Number(row.params.s), m = Number(row.params.m);
  const fh = Number(row.params.fh), fd = Number(row.params.fd);
  const doc = newDocument(`Flange Nut ${row.designation}`);
  const nut = baseSketch('s1', [...hexPoints(s, 'fh'), ...circleAt('fc', 0, 0, d / 2)]);
  const nutExtrude: Feature = { id: 'f1', name: tr("Nut"), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: m, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const flange = baseSketch('s2', [...circleAt('fo', 0, 0, fd / 2), ...circleAt('fi', 0, 0, d / 2)]);
  const flangeExtrude: Feature = { id: 'f2', name: tr("Flange"), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: fh, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [nut, nutExtrude, flange, flangeExtrude];
  doc.nextId = 10;
  return material(doc, 'Steel 8', 7850);
}

export function makeSquareNut(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), s = Number(row.params.s), m = Number(row.params.m);
  const doc = newDocument(`Square Nut ${row.designation}`);
  const profile = baseSketch('s1', [
    ...polygon('sq', [[-s / 2, -s / 2], [s / 2, -s / 2], [s / 2, s / 2], [-s / 2, s / 2]]),
    ...circleAt('qc', 0, 0, d / 2),
  ]);
  const extrude: Feature = { id: 'f1', name: tr("Nut"), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: m, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [profile, extrude];
  doc.nextId = 10;
  return material(doc, 'Steel 8', 7850);
}

export function makeRoundBar(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L);
  const doc = newDocument(`Round Bar ${row.designation}`);
  return prism(doc, circleAt('rb', 0, 0, d / 2), L, 'Bar');
}

export function makeSquareBar(row: LibraryRow): PartDocument {
  const s = Number(row.params.s), L = Number(row.params.L);
  const doc = newDocument(`Square Bar ${row.designation}`);
  return prism(doc, polygon('sb', [[-s / 2, -s / 2], [s / 2, -s / 2], [s / 2, s / 2], [-s / 2, s / 2]]), L, 'Bar');
}

export function makeFlatBar(row: LibraryRow): PartDocument {
  const w = Number(row.params.w), t = Number(row.params.t), L = Number(row.params.L);
  const doc = newDocument(`Flat Bar ${row.designation}`);
  return prism(doc, polygon('fb', [[-w / 2, -t / 2], [w / 2, -t / 2], [w / 2, t / 2], [-w / 2, t / 2]]), L, 'Bar');
}

export function makeHexBar(row: LibraryRow): PartDocument {
  const s = Number(row.params.s), L = Number(row.params.L);
  const doc = newDocument('Hex Bar ' + row.designation);
  return prism(doc, hexPoints(s, 'hb'), L, 'Bar');
}

export function makePipeSaddle(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), W = Number(row.params.W), H = Number(row.params.H), L = Number(row.params.L);
  const doc = newDocument(`Pipe Saddle ${row.designation}`);
  const block = baseSketch('s1', polygon('ps', [[-W / 2, 0], [W / 2, 0], [W / 2, H], [-W / 2, H]]));
  const base: Feature = { id: 'f1', name: tr("Saddle"), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  // Half-round seat: cut a cylinder from the top edge through the length.
  const seat = baseSketch('s2', circleAt('pc', 0, H, d / 2));
  const notch: Feature = { id: 'f2', name: tr("Seat"), type: 'extrude', sketch: 's2', cut: true, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [block, base, seat, notch];
  doc.nextId = 10;
  return material(doc, 'Steel S235', 7850, '#8e9aa8');
}

export function makeEyeBolt(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), R = Number(row.params.R), L = Number(row.params.L);
  const doc = newDocument(`Eye Bolt ${row.designation}`);
  // Eye ring: a full torus whose hole axis is X.
  const ring = baseSketch('s1', circleAt('er', 0, R, d / 2));
  const ringFeature: Feature = { id: 'f1', name: tr("Eye"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'x' }, end: 'blind', angle: 360, flip: false, thin: null };
  // Shank runs down from the bottom of the ring.
  const shankPlane: Feature = { id: 'p1', name: tr("Shank plane"), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: -(R + L), flip: false };
  const shank = baseSketch('s2', circleAt('es', 0, 0, d / 2), { kind: 'feature', id: 'p1' });
  const shankFeature: Feature = { id: 'f2', name: tr("Shank"), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [ring, ringFeature, shankPlane, shank, shankFeature];
  doc.nextId = 10;
  return material(doc, 'Steel 8.8', 7850, '#9aa3ad');
}

export function makeWingNut(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), s = Number(row.params.s), m = Number(row.params.m), w = Number(row.params.w);
  const doc = newDocument(`Wing Nut ${row.designation}`);
  // Hex body with two trapezoidal wings in the same sketch and extrusion.
  const profile = baseSketch('s1', [
    ...hexPoints(s, 'wn'),
    ...circleAt('wc', 0, 0, d / 2),
    ...polygon('wl', [
      [-s / 2, -w / 3], [-s / 2 - w, -w / 2], [-s / 2 - w, w / 2], [-s / 2, w / 3],
    ]),
    ...polygon('wr', [
      [s / 2, -w / 3], [s / 2 + w, -w / 2], [s / 2 + w, w / 2], [s / 2, w / 3],
    ]),
  ]);
  const extrude: Feature = { id: 'f1', name: tr("Wing nut"), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: m, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [profile, extrude];
  doc.nextId = 10;
  return material(doc, 'Steel 6', 7850, '#9aa3ad');
}

export function makeUBolt(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), R = Number(row.params.R), L = Number(row.params.L);
  const doc = newDocument(`U-Bolt ${row.designation}`);
  // Half torus around X: the bend opens along -Z with its ends at y = +-R.
  const bend = baseSketch('s1', circleAt('ub', 0, R, d / 2));
  const bendFeature: Feature = { id: 'f1', name: tr("Bend"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'x' }, end: 'blind', angle: 180, flip: false, thin: null };
  // Two straight legs share one sketch and one extrusion below the bend.
  const legPlane: Feature = { id: 'p1', name: tr("Leg plane"), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'front' }, offset: -L, flip: false };
  const legs = baseSketch('s2', [...circleAt('u1', 0, R, d / 2), ...circleAt('u2', 0, -R, d / 2)], { kind: 'feature', id: 'p1' });
  const legsFeature: Feature = { id: 'f2', name: tr("Legs"), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [bend, bendFeature, legPlane, legs, legsFeature];
  doc.nextId = 10;
  return material(doc, 'Steel 8.8', 7850, '#9aa3ad');
}

export function makeSplitPin(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), R = Number(row.params.R), L = Number(row.params.L);
  const doc = newDocument(`Split Pin ${row.designation}`);
  // The legs sit close together on a real split pin; R is the table's bend
  // radius, clamped so the eye does not turn into a U-bolt.
  const eye = Math.max(d / 2, Math.min(R, d * 1.2));
  // Half-torus eye in the YZ plane plus two straight legs along Y, so the
  // legs finish exactly at the bend tangent points.
  const bend = baseSketch('s1', circleAt('spb', 0, eye, d / 2));
  const bendFeature: Feature = { id: 'f1', name: tr('Bend'), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'x' }, end: 'blind', angle: 180, flip: false, thin: null };
  const legPlane: Feature = { id: 'p1', name: tr('Leg plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'front' }, offset: -L, flip: false };
  const legs = baseSketch('s2', [...circleAt('spl', 0, eye, d / 2), ...circleAt('spr', 0, -eye, d / 2)], { kind: 'feature', id: 'p1' });
  const legsFeature: Feature = { id: 'f2', name: tr('Legs'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [bend, bendFeature, legPlane, legs, legsFeature];
  doc.nextId = 10;
  return material(doc, 'Steel 8.8', 7850, '#9aa3ad');
}

export function makeGearRack(row: LibraryRow): PartDocument {
  const m = Number(row.params.m), z = Number(row.params.z), b = Number(row.params.b);
  const doc = newDocument('Gear Rack ' + row.designation);
  const pitch = Math.PI * m;
  const L = pitch * z;
  const baseH = 2 * m;
  const tipH = baseH + 2 * m;
  const pts: [number, number][] = [[0, 0], [L, 0], [L, baseH]];
  for (let i = z - 1; i >= 0; i--) {
    const x = i * pitch;
    pts.push([x + pitch * 0.75, tipH], [x + pitch * 0.25, tipH], [x, baseH]);
  }
  return prism(doc, polygon('gr', pts), b, 'Rack');
}

export function makeFlangedBearingUnit(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), D = Number(row.params.D), W = Number(row.params.W);
  const t = Number(row.params.t), H = Number(row.params.H), dh = Number(row.params.dh), pcd = Number(row.params.pcd);
  const doc = newDocument('Flanged Bearing Unit ' + row.designation);
  const half = pcd / 2;
  const plate = baseSketch('s1', [
    ...polygon('fp', [[-W / 2, -W / 2], [W / 2, -W / 2], [W / 2, W / 2], [-W / 2, W / 2]]),
    ...circleAt('f1', half, half, dh / 2), ...circleAt('f2', -half, half, dh / 2),
    ...circleAt('f3', half, -half, dh / 2), ...circleAt('f4', -half, -half, dh / 2),
  ]);
  const plateExtrude: Feature = { id: 'f1', name: tr('Flange plate'), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: t, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const housing = baseSketch('s2', [...circleAt('ho', 0, 0, D / 2), ...circleAt('hi', 0, 0, d / 2)]);
  const housingExtrude: Feature = { id: 'f2', name: tr('Housing'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: H, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [plate, plateExtrude, housing, housingExtrude];
  doc.nextId = 10;
  return material(doc, 'Cast Iron', 7200, '#8f99a5');
}

export function makeCapNut(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), s = Number(row.params.s), m = Number(row.params.m);
  const doc = newDocument('Cap Nut ' + row.designation);
  const body = baseSketch('s1', hexPoints(s, 'cn'));
  const bodyExtrude: Feature = { id: 'f1', name: tr('Nut'), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: m, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const bore = baseSketch('s2', circleAt('cb', 0, 0, d / 2));
  const boreCut: Feature = { id: 'f2', name: tr('Bore'), type: 'extrude', sketch: 's2', cut: true, end: 'blind', depth: m * 0.65, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const dome: Feature = { id: 'f3', name: tr('Dome'), type: 'sphere', radius: s * 0.32, center: [0, 0, m] };
  doc.features = [body, bodyExtrude, bore, boreCut, dome];
  doc.nextId = 10;
  return material(doc, 'Steel 8', 7850, '#9aa3ad');
}

export function makeLockNut(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), s = Number(row.params.s), m = Number(row.params.m);
  const cd = Number(row.params.cd), ch = Number(row.params.ch);
  const doc = newDocument('Lock Nut ' + row.designation);
  const body = baseSketch('s1', [...hexPoints(s, 'ln'), ...circleAt('lc', 0, 0, d / 2)]);
  const bodyExtrude: Feature = { id: 'f1', name: tr('Nut'), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: m, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const collarPlane: Feature = { id: 'p1', name: tr('Collar plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'front' }, offset: m, flip: false };
  const collar = baseSketch('s2', [...circleAt('co', 0, 0, cd / 2), ...circleAt('ci', 0, 0, d / 2)], { kind: 'feature', id: 'p1' });
  const collarExtrude: Feature = { id: 'f2', name: tr('Nylon collar'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: ch, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [body, bodyExtrude, collarPlane, collar, collarExtrude];
  doc.nextId = 10;
  return material(doc, 'Steel 8 / Nylon', 7850, '#9aa3ad');
}

export function makePlainWasher(row: LibraryRow): PartDocument {
  const d1 = Number(row.params.d1);
  const d2 = Number(row.params.d2);
  const t = Number(row.params.t);
  const doc = newDocument(`Washer ${row.designation}`);
  const profile = baseSketch('s1', polygon('wr', [[d1 / 2, 0], [d2 / 2, 0], [d2 / 2, t], [d1 / 2, t]]));
  const revolve: Feature = { id: 'f1', name: tr("Washer"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'Steel', 7850, '#b7bdc5');
}

export function makeDowelPin(row: LibraryRow): PartDocument {
  const d = Number(row.params.d);
  const L = Number(row.params.L);
  const doc = newDocument(`Dowel Pin ${row.designation}`);
  const profile = baseSketch('s1', circleAt('dp', 0, 0, d / 2));
  const extrude: Feature = { id: 'f1', name: tr("Pin"), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [profile, extrude];
  doc.nextId = 10;
  return material(doc, 'Steel', 7850, '#c2c8cf');
}

export function makeOring(row: LibraryRow): PartDocument {
  const d1 = Number(row.params.d1);
  const d2 = Number(row.params.d2);
  const doc = newDocument(`O-Ring ${row.designation}`);
  // Torus: a cord-diameter circle swept around the ring centreline.
  const centre = (d1 + d2) / 2;
  const profile = baseSketch('s1', circleAt('or', centre, 0, d2 / 2));
  const revolve: Feature = { id: 'f1', name: tr("O-Ring"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'NBR', 1200, '#2f3033');
}

const prism = (doc: PartDocument, entities: SkEntity[], length: number, name: string, color?: string) => {
  const profile = baseSketch('s1', entities);
  const extrude: Feature = { id: 'f1', name, type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: length, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [profile, extrude];
  doc.nextId = 10;
  return material(doc, 'Steel S235', 7850, color ?? '#8e9aa8');
};

export function makeEqualAngle(row: LibraryRow): PartDocument {
  const a = Number(row.params.a), t = Number(row.params.t), L = Number(row.params.L);
  const doc = newDocument(`Equal Angle ${row.designation}`);
  return prism(doc, polygon('an', [[0, 0], [a, 0], [a, t], [t, t], [t, a], [0, a]]), L, 'Angle');
}

export function makeChannel(row: LibraryRow): PartDocument {
  const h = Number(row.params.h), b = Number(row.params.b), tw = Number(row.params.tw), tf = Number(row.params.tf), L = Number(row.params.L);
  const doc = newDocument(`Channel ${row.designation}`);
  return prism(doc, polygon('ch', [[0, 0], [b, 0], [b, tf], [tw, tf], [tw, h - tf], [b, h - tf], [b, h], [0, h]]), L, 'Channel');
}

export function makeRectTube(row: LibraryRow): PartDocument {
  const h = Number(row.params.h), b = Number(row.params.b), t = Number(row.params.t), L = Number(row.params.L);
  const doc = newDocument(`Rect Tube ${row.designation}`);
  const outer = polygon('rt', [[0, 0], [b, 0], [b, h], [0, h]]);
  const inner = polygon('ri', [[t, t], [b - t, t], [b - t, h - t], [t, h - t]]);
  return prism(doc, [...outer, ...inner], L, 'Tube', '#9aa3ad');
}

export function makeRoundTube(row: LibraryRow): PartDocument {
  const D = Number(row.params.D), t = Number(row.params.t), L = Number(row.params.L);
  const doc = newDocument(`Round Tube ${row.designation}`);
  return prism(doc, [...circleAt('ro', 0, 0, D / 2), ...circleAt('ri2', 0, 0, D / 2 - t)], L, 'Tube', '#9aa3ad');
}

export function makeSocketScrew(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L), dk = Number(row.params.dk), k = Number(row.params.k);
  const doc = newDocument(`Socket Screw ${row.designation}`);
  const head = baseSketch('s1', circleAt('sh', 0, 0, dk / 2));
  const plane: Feature = { id: 'p1', name: tr("Shank plane"), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'front' }, offset: k, flip: false };
  const shank = baseSketch('s2', circleAt('ss', 0, 0, d / 2), { kind: 'feature', id: 'p1' });
  const headExtrude: Feature = { id: 'f1', name: tr("Head"), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: k, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const shankExtrude: Feature = { id: 'f2', name: tr("Shank"), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [head, headExtrude, plane, shank, shankExtrude];
  doc.nextId = 20;
  return material(doc, 'Steel 12.9', 7850);
}

export function makeParallelKey(row: LibraryRow): PartDocument {
  const b = Number(row.params.b), h = Number(row.params.h), L = Number(row.params.L);
  const doc = newDocument(`Parallel Key ${row.designation}`);
  return prism(doc, polygon('pk', [[0, 0], [b, 0], [b, h], [0, h]]), L, 'Key');
}

export function makeHalfKey(row: LibraryRow): PartDocument {
  const b = Number(row.params.b), h = Number(row.params.h), L = Number(row.params.L);
  const doc = newDocument(`Half-Round Key ${row.designation}`);
  // Woodruff key: a circular segment in the length/height plane, extruded by
  // the key width. R and centre come from the chord length L and sagitta h.
  const R = (L * L / 4 + h * h) / (2 * h);
  const cy = h - R;
  const a = Math.atan2(-cy, L / 2);
  const pts: [number, number][] = [[0, 0], [L, 0]];
  for (let i = 1; i < 20; i++) {
    const th = a + (Math.PI - 2 * a) * (i / 20);
    pts.push([L / 2 + R * Math.cos(th), cy + R * Math.sin(th)]);
  }
  return prism(doc, polygon('hk', pts), b, 'Key');
}

export function makeGibHeadKey(row: LibraryRow): PartDocument {
  const b = Number(row.params.b), h = Number(row.params.h), L = Number(row.params.L);
  const doc = newDocument('Gib Head Key ' + row.designation);
  const headLen = Math.max(10, Math.min(L * 0.2, b * 2.5));
  const headH = h / 2 + b * 0.6;
  // Length along X, key section height in Y, thickness b into Z.
  return prism(doc, polygon('gh', [[0, -h / 2], [L, -h / 2], [L, h / 2], [headLen, h / 2], [headLen, headH], [0, headH]]), b, 'Key');
}

export function makeVBeltPulley(row: LibraryRow): PartDocument {
  const pd = Number(row.params.pd), W = Number(row.params.W), n = Number(row.params.n), bore = Number(row.params.bore);
  const doc = newDocument('V-Belt Pulley ' + row.designation);
  const R = pd / 2, rB = bore / 2;
  const spacing = W / n;
  const grooveW = spacing * 0.55;
  const grooveD = Math.max(2, (R - rB) * 0.25);
  const pts: [number, number][] = [[rB, 0], [R, 0]];
  for (let i = 0; i < n; i++) {
    const y = i * spacing + (spacing - grooveW) / 2;
    pts.push([R, y], [R - grooveD, y + grooveW / 2], [R, y + grooveW]);
  }
  pts.push([R, W], [rB, W]);
  const profile = baseSketch('s1', polygon('vp', pts));
  const revolve: Feature = { id: 'f1', name: tr('Pulley'), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'Cast Iron', 7200, '#8f99a5');
}

export function makeBushing(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), D = Number(row.params.D), L = Number(row.params.L);
  const doc = newDocument(`Bushing ${row.designation}`);
  return prism(doc, [...circleAt('bo', 0, 0, D / 2), ...circleAt('bi', 0, 0, d / 2)], L, 'Bushing', '#b08a56');
}

export function makeRetainingRing(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), b = Number(row.params.b), s = Number(row.params.s);
  const doc = newDocument(`Retaining Ring ${row.designation}`);
  const inner = d / 2 - s / 2;
  const outer = inner + b;
  // Revolve a rectangle through 340° so the ring is split by a 20° gap.
  const profile = baseSketch('s1', polygon('rr', [[inner, 0], [outer, 0], [outer, s], [inner, s]]));
  const revolve: Feature = { id: 'f1', name: tr("Ring"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 340, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'Spring Steel', 7850, '#8f99a5');
}

export function makeInternalRetainingRing(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), b = Number(row.params.b), s = Number(row.params.s);
  const doc = newDocument(`Internal Retaining Ring ${row.designation}`);
  const outer = d / 2;
  const inner = outer - b;
  const profile = baseSketch('s1', polygon('ir', [[inner, 0], [outer, 0], [outer, s], [inner, s]]));
  const revolve: Feature = { id: 'f1', name: tr('Ring'), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 340, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'Spring Steel', 7850, '#8f99a5');
}

export function makeSpring(row: LibraryRow): PartDocument {
  const wire = Number(row.params.d), mean = Number(row.params.Dm), free = Number(row.params.L), turns = Number(row.params.n);
  const doc = newDocument(`Compression Spring ${row.designation}`);
  const profile = baseSketch('s1', circleAt('sp', mean / 2, 0, wire / 2));
  const coil: Feature = {
    id: 'f1', name: tr("Coil"), type: 'coil', profile: 's1',
    pitch: free / turns, revolutions: turns, height: free, byHeight: true, left: false, cut: false,
  };
  doc.features = [profile, coil];
  doc.nextId = 10;
  return material(doc, 'Spring Steel', 7850, '#b7a27a');
}

export function makeBallBearing(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), D = Number(row.params.D), B = Number(row.params.B);
  const doc = newDocument(`Ball Bearing ${row.designation}`);
  const t = Math.max(0.8, B * 0.16);
  const outer = baseSketch('s1', polygon('ob', [[D / 2 - t, 0], [D / 2, 0], [D / 2, B], [D / 2 - t, B]]));
  const outerRev: Feature = { id: 'f1', name: tr("Outer ring"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  const inner = baseSketch('s2', polygon('ib', [[d / 2, 0], [d / 2 + t, 0], [d / 2 + t, B], [d / 2, B]]));
  const innerRev: Feature = { id: 'f2', name: tr("Inner ring"), type: 'revolve', sketch: 's2', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  const pitch = (d + D) / 4;
  const ballR = Math.max(0.5, ((D / 2 - t) - (d / 2 + t)) * 0.4);
  const count = D < 36 ? 8 : D < 52 ? 9 : 10;
  const balls: Feature[] = [];
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count;
    balls.push({
      id: `b${i}`, name: `Ball ${i + 1}`, type: 'sphere', radius: ballR,
      center: [pitch * Math.cos(a), B / 2, pitch * Math.sin(a)],
    });
  }
  doc.features = [outer, outerRev, inner, innerRev, ...balls];
  doc.nextId = 40;
  return material(doc, 'Bearing Steel', 7850, '#aab3bd');
}

/** Plate flange (PL): flat plate, through bore, bolt holes and a raised sealing face. */
export function makePlateFlange(row: LibraryRow): PartDocument {
  const B = Number(row.params.B), D = Number(row.params.D), C = Number(row.params.C);
  const d = Number(row.params.d), f = Number(row.params.f);
  const doc = newDocument(`Plate Flange ${row.designation}`);
  // The half-section follows the real PL/RF profile: bore, plate back face,
  // plate rim, raised face step, sealing face and back into the bore.
  const profile = baseSketch('s1', polygon('pf', [
    [B / 2, 0], [D / 2, 0], [D / 2, C], [d / 2, C], [d / 2, C + f], [B / 2, C + f],
  ]));
  const revolve: Feature = { id: 'f1', name: tr("Flange"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  const boltCount = Number(row.params.n ?? (D <= 160 ? 4 : 8));
  const holeD = Number(row.params.L ?? 14);
  const boltCircle = Number(row.params.K ?? (D + B) / 2);
  const holes = baseSketch('s2', Array.from({ length: boltCount }, (_, i) => {
    const a = (2 * Math.PI * i) / boltCount;
    return circleAt(`bh${i}`, (boltCircle / 2) * Math.cos(a), -(boltCircle / 2) * Math.sin(a), holeD / 2);
  }).flat(), { kind: 'base', plane: 'top' });
  const holeCut: Feature = { id: 'f2', name: tr("Bolt holes"), type: 'extrude', sketch: 's2', cut: true, end: 'blind', depth: C + f + 4, flip: true, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [profile, revolve, holes, holeCut];
  doc.nextId = 10;
  return material(doc, 'Steel P250GH', 7850, '#8e9aa8');
}

/** Weld-neck flange: plate plus a tapered neck on the back of the plate. */
export function makePipeFlange(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), D = Number(row.params.D), b = Number(row.params.b);
  const d2 = Number(row.params.d2), h2 = Number(row.params.h2);
  const doc = newDocument(`Weld Neck Flange ${row.designation}`);
  const profile = baseSketch('s1', polygon('pf', [
    [d / 2, 0], [D / 2, 0], [D / 2, b], [d2 / 2, b], [d2 / 2, b + h2], [d / 2, b + h2],
  ]));
  const revolve: Feature = { id: 'f1', name: tr("Flange"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  const boltCount = Number(row.params.n ?? (D <= 105 ? 4 : 8));
  const holeD = Number(row.params.dh ?? Math.max(6, (D - d2) / 8));
  const boltCircle = Number(row.params.bc ?? (D + d2) / 2);
  const holes = baseSketch('s2', Array.from({ length: boltCount }, (_, i) => {
    const a = (2 * Math.PI * i) / boltCount;
    return circleAt(`bh${i}`, (boltCircle / 2) * Math.cos(a), -(boltCircle / 2) * Math.sin(a), holeD / 2);
  }).flat(), { kind: 'base', plane: 'top' });
  const holeCut: Feature = { id: 'f2', name: tr("Bolt holes"), type: 'extrude', sketch: 's2', cut: true, end: 'blind', depth: b + h2 + 4, flip: true, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [profile, revolve, holes, holeCut];
  doc.nextId = 10;
  return material(doc, 'Steel P250GH', 7850, '#8e9aa8');
}

export function makePipeSegment(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), t = Number(row.params.t), L = Number(row.params.L);
  const doc = newDocument(`Pipe ${row.designation}`);
  return prism(doc, [...circleAt('po', 0, 0, d / 2), ...circleAt('pi', 0, 0, d / 2 - t)], L, 'Pipe', '#8e9aa8');
}

const beamProfile = (h: number, b: number, tw: number, tf: number, prefix: string): SkEntity[] => polygon(prefix, [
  [-b / 2, 0], [b / 2, 0], [b / 2, tf], [tw / 2, tf], [tw / 2, h - tf], [b / 2, h - tf],
  [b / 2, h], [-b / 2, h], [-b / 2, h - tf], [-tw / 2, h - tf], [-tw / 2, tf], [-b / 2, tf],
]);

export function makeIBeam(row: LibraryRow): PartDocument {
  const h = Number(row.params.h), b = Number(row.params.b), tw = Number(row.params.tw), tf = Number(row.params.tf), L = Number(row.params.L);
  const doc = newDocument(`I-Beam ${row.designation}`);
  return prism(doc, beamProfile(h, b, tw, tf, 'ib'), L, 'I-Beam');
}

export function makeHBeam(row: LibraryRow): PartDocument {
  const h = Number(row.params.h), b = Number(row.params.b), tw = Number(row.params.tw), tf = Number(row.params.tf), L = Number(row.params.L);
  const doc = newDocument(`H-Beam ${row.designation}`);
  return prism(doc, beamProfile(h, b, tw, tf, 'hb'), L, 'H-Beam');
}

export function makeUnequalAngle(row: LibraryRow): PartDocument {
  const a = Number(row.params.a), b = Number(row.params.b), t = Number(row.params.t), L = Number(row.params.L);
  const doc = newDocument(`Unequal Angle ${row.designation}`);
  return prism(doc, polygon('ua', [[0, 0], [a, 0], [a, t], [t, t], [t, b], [0, b]]), L, 'Angle');
}

export function makeShaftCollar(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), D = Number(row.params.D), B = Number(row.params.B);
  const doc = newDocument(`Shaft Collar ${row.designation}`);
  return prism(doc, [...circleAt('co', 0, 0, D / 2), ...circleAt('ci', 0, 0, d / 2)], B, 'Collar', '#b08a56');
}

export function makeSpurGear(row: LibraryRow): PartDocument {
  const module = Number(row.params.m), teeth = Number(row.params.z), width = Number(row.params.b), bore = Number(row.params.d);
  const doc = newDocument(`Spur Gear ${row.designation}`);
  const gear: Feature = {
    id: 'f1', name: tr("Gear"), type: 'spurGear', module, teeth, pressureAngle: 20, faceWidth: width, bore,
    hubDiameter: 0, hubLength: 0, material: 'Steel', power: 1, speed: 100, serviceFactor: 1,
  };
  doc.features = [gear];
  doc.nextId = 10;
  return material(doc, 'Steel 42CrMo4', 7850, '#9aa3ad');
}

export function makeSprocket(row: LibraryRow): PartDocument {
  const pitch = Number(row.params.pitch), teeth = Number(row.params.z), roller = Number(row.params.roller);
  const width = Number(row.params.b), bore = Number(row.params.d);
  const doc = newDocument(`Sprocket ${row.designation}`);
  const sprocket: Feature = {
    id: 'f1', name: tr("Sprocket"), type: 'sprocket', pitch, teeth, rollerDiameter: roller, toothWidth: width,
    bore, hubDiameter: 0, hubLength: 0, material: 'Steel', power: 1, speed: 100, serviceFactor: 1,
  };
  doc.features = [sprocket];
  doc.nextId = 10;
  return material(doc, 'Steel C45', 7850, '#b08a56');
}

export function makeSteppedShaft(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L), chamfer = Number(row.params.chamfer);
  const doc = newDocument(`Shaft ${row.designation}`);
  const shaft: Feature = {
    id: 'f1', name: tr("Shaft"), type: 'shaft', segments: [{ diameter: d, length: L }], endChamfer: chamfer, keyway: null,
    material: 'Steel C45', power: 1, speed: 100, serviceFactor: 1, allowableShear: 120,
  };
  doc.features = [shaft];
  doc.nextId = 10;
  return material(doc, 'Steel C45', 7850, '#9aa3ad');
}

export function makeThrustBearing(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), D = Number(row.params.D), H = Number(row.params.H), ballD = Number(row.params.ballD);
  const doc = newDocument('Thrust Bearing ' + row.designation);
  const t = Math.max(1, H * 0.12);
  const lower = baseSketch('s1', [...circleAt('lo', 0, 0, D / 2), ...circleAt('li', 0, 0, d / 2)], { kind: 'base', plane: 'top' });
  const lowerWasher: Feature = { id: 'f1', name: tr('Lower washer'), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: t, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const upperPlane: Feature = { id: 'p1', name: tr('Upper plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: H - t, flip: false };
  const upper = baseSketch('s2', [...circleAt('uo', 0, 0, D / 2), ...circleAt('ui', 0, 0, d / 2)], { kind: 'feature', id: 'p1' });
  const upperWasher: Feature = { id: 'f2', name: tr('Upper washer'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: t, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const pitch = (d + D) / 4;
  const count = D < 45 ? 10 : 12;
  const balls: Feature[] = [];
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count;
    balls.push({ id: 'tz' + i, name: 'Ball ' + (i + 1), type: 'sphere', radius: ballD / 2, center: [pitch * Math.cos(a), H / 2, pitch * Math.sin(a)] });
  }
  doc.features = [lower, lowerWasher, upperPlane, upper, upperWasher, ...balls];
  doc.nextId = 40;
  return material(doc, 'Bearing Steel', 7850, '#aab3bd');
}

export function makeGreaseNipple(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), s = Number(row.params.s), h = Number(row.params.h), nL = Number(row.params.nL);
  const doc = newDocument('Grease Nipple ' + row.designation);
  const body = baseSketch('s1', hexPoints(s, 'gn'));
  const bodyExtrude: Feature = { id: 'f1', name: tr('Body'), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: h, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const nipplePlane: Feature = { id: 'p1', name: tr('Nipple plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'front' }, offset: h, flip: false };
  const nipple = baseSketch('s2', circleAt('gnz', 0, 0, d * 0.35), { kind: 'feature', id: 'p1' });
  const nippleExtrude: Feature = { id: 'f2', name: tr('Nipple'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: nL, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [body, bodyExtrude, nipplePlane, nipple, nippleExtrude];
  doc.nextId = 10;
  return material(doc, 'Steel', 7850, '#b0b7bf');
}

export function makeSpringPin(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), t = Number(row.params.t), L = Number(row.params.L);
  const doc = newDocument('Spring Pin ' + row.designation);
  const outer = d / 2, inner = outer - t;
  const profile = baseSketch('s1', polygon('sp', [[inner, 0], [outer, 0], [outer, L], [inner, L]]));
  const revolve: Feature = { id: 'f1', name: tr('Pin'), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 350, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'Spring Steel', 7850, '#a7b0b8');
}

export function makeClevisPin(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L);
  const headD = Number(row.params.headD), headT = Number(row.params.headT), dh = Number(row.params.dh);
  const doc = newDocument('Clevis Pin ' + row.designation);
  const shank = baseSketch('s1', circleAt('cp', 0, 0, d / 2));
  const shankExtrude: Feature = { id: 'f1', name: tr('Shank'), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const headPlane: Feature = { id: 'p1', name: tr('Head plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'front' }, offset: -headT, flip: false };
  const head = baseSketch('s2', circleAt('ch', 0, 0, headD / 2), { kind: 'feature', id: 'p1' });
  const headExtrude: Feature = { id: 'f2', name: tr('Head'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: headT, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const holePlane: Feature = { id: 'p2', name: tr('Hole plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: -d / 2, flip: false };
  const hole = baseSketch('s3', circleAt('cz', 0, -(L - headT * 2), dh / 2), { kind: 'feature', id: 'p2' });
  const holeCut: Feature = { id: 'f3', name: tr('Hole'), type: 'extrude', sketch: 's3', cut: true, end: 'blind', depth: d + 4, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [shank, shankExtrude, headPlane, head, headExtrude, holePlane, hole, holeCut];
  doc.nextId = 10;
  return material(doc, 'Steel', 7850, '#b0b7bf');
}

export function makeKeyedShaft(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L), chamfer = Number(row.params.chamfer);
  const kw = Number(row.params.kw), kd = Number(row.params.kd), kl = Number(row.params.kl);
  const doc = newDocument('Keyed Shaft ' + row.designation);
  const shaft: Feature = {
    id: 'f1', name: tr('Shaft'), type: 'shaft', segments: [{ diameter: d, length: L }], endChamfer: chamfer,
    keyway: { segment: 0, width: kw, depth: kd, length: kl },
    material: 'Steel C45', power: 1, speed: 100, serviceFactor: 1, allowableShear: 120,
  };
  doc.features = [shaft];
  doc.nextId = 10;
  return material(doc, 'Steel C45', 7850, '#9aa3ad');
}

export function makePipeElbow(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), t = Number(row.params.t), R = Number(row.params.R ?? row.params.A);
  const angle = Number(row.params.angle ?? 90);
  const doc = newDocument(`Pipe Elbow ${row.designation}`);
  // A curved tube: the annular pipe section at the bend radius revolved by the bend angle.
  const profile = baseSketch('s1', [...circleAt('eo', R, 0, d / 2), ...circleAt('ei', R, 0, d / 2 - t)]);
  const revolve: Feature = { id: 'f1', name: tr("Elbow"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'Steel P235GH', 7850, '#8e9aa8');
}

export function makeCouplingSleeve(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), D = Number(row.params.D), L = Number(row.params.L);
  const doc = newDocument(`Coupling ${row.designation}`);
  return prism(doc, [...circleAt('ko', 0, 0, D / 2), ...circleAt('ki', 0, 0, d / 2)], L, 'Coupling', '#8f99a5');
}

/**
 * Two flange-and-hub halves joined by elastic pins: the standard TL and LX
 * couplings, and the rigid GY flange coupling with its fitted bolts.
 */
export function makeFlangeCoupling(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), D = Number(row.params.D), D1 = Number(row.params.D1);
  const L = Number(row.params.L), b = Number(row.params.b), S = Number(row.params.S);
  const n = Number(row.params.n), dh = Number(row.params.dh), bc = Number(row.params.bc), pinD = Number(row.params.pinD);
  const total = 2 * L + S;
  const doc = newDocument(`Coupling ${row.designation}`);
  const half = (prefix: string, shift: number) => polygon(prefix, [
    [d / 2, shift], [D1 / 2, shift], [D1 / 2, shift + L - b], [D / 2, shift + L - b], [D / 2, shift + L], [d / 2, shift + L],
  ]);
  // Both hubs live in one revolved profile: a sketch on an offset plane would
  // still revolve about the base axis and collapse onto the first half.
  const both = baseSketch('s1', [...half('cl', 0), ...half('cr', L + S)]);
  const revolve: Feature = { id: 'f1', name: tr('Coupling halves'), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  // Clearance holes through both flanges, then the elastic pins in the gap.
  const holes = baseSketch('s2', Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n;
    return circleAt(`ch${i}`, (bc / 2) * Math.cos(a), (bc / 2) * Math.sin(a), dh / 2);
  }).flat(), { kind: 'base', plane: 'top' });
  const holeCut: Feature = { id: 'f2', name: tr('Pin holes'), type: 'extrude', sketch: 's2', cut: true, end: 'blind', depth: total + 4, flip: true, dir2: null, draft: 0, draftOutward: false, thin: null };
  const pinPlane: Feature = { id: 'p1', name: tr('Pin plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: L, flip: false };
  const pins = baseSketch('s3', Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n;
    return circleAt(`cp${i}`, (bc / 2) * Math.cos(a), (bc / 2) * Math.sin(a), pinD / 2);
  }).flat(), { kind: 'feature', id: 'p1' });
  const pinFeature: Feature = { id: 'f3', name: tr('Pins'), type: 'extrude', sketch: 's3', cut: false, end: 'blind', depth: S, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [both, revolve, holes, holeCut, pinPlane, pins, pinFeature];
  doc.nextId = 20;
  return material(doc, 'Steel 45', 7850, '#8f99a5');
}

/** GB/T 825 lifting eye bolt, with a forged torus eye and threaded shank. */
export function makeLiftingEyeBolt(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), D2 = Number(row.params.D2), d1 = Number(row.params.d1), L = Number(row.params.L);
  const section = (D2 - d1) / 2;
  const R = (D2 + d1) / 4;
  const doc = newDocument(`Lifting Eye Bolt ${row.designation}`);
  const eye = baseSketch('s1', circleAt('le', 0, R, section / 2));
  const eyeFeature: Feature = { id: 'f1', name: tr('Eye'), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'x' }, end: 'blind', angle: 360, flip: false, thin: null };
  const shankPlane: Feature = { id: 'p1', name: tr('Shank plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: -(R + L), flip: false };
  const shank = baseSketch('s2', circleAt('ls', 0, 0, d / 2), { kind: 'feature', id: 'p1' });
  const shankFeature: Feature = { id: 'f2', name: tr('Shank'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [eye, eyeFeature, shankPlane, shank, shankFeature];
  doc.nextId = 10;
  return material(doc, 'Steel 20', 7850, '#9aa3ad');
}

/** GB/T 25854 D-shackle: forged U body extruded to width, plus its pin. */
export function makeShackle(row: LibraryRow): PartDocument {
  const A = Number(row.params.A), B = Number(row.params.B), D = Number(row.params.D);
  const E = Number(row.params.E), F = Number(row.params.F);
  const Ro = F / 2 + B, Ri = F / 2, H = E + B;
  const doc = newDocument(`Shackle ${row.designation}`);
  const pts: [number, number][] = [];
  const arc = (r: number, start: number, end: number) => {
    const steps = 24;
    for (let i = 0; i <= steps; i++) {
      const a = start + ((end - start) * i) / steps;
      pts.push([r * Math.cos(a), r * Math.sin(a)]);
    }
  };
  pts.push([-Ro, H]);
  arc(Ro, Math.PI, 2 * Math.PI);
  pts.push([Ro, H], [Ri, H]);
  arc(Ri, 2 * Math.PI, Math.PI);
  pts.push([-Ri, H]);
  const body = baseSketch('s1', polygon('sh', pts));
  const bodyFeature: Feature = { id: 'f1', name: tr('Shackle body'), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: A, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const pinPlane: Feature = { id: 'p1', name: tr('Pin plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'right' }, offset: -Ro - 2, flip: false };
  const pin = baseSketch('s2', circleAt('sp', 0, H - D / 2, D / 2), { kind: 'feature', id: 'p1' });
  const pinFeature: Feature = { id: 'f2', name: tr('Pin'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: 2 * Ro + 4, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [body, bodyFeature, pinPlane, pin, pinFeature];
  doc.nextId = 10;
  return material(doc, 'Steel 20', 7850, '#9aa3ad');
}

/** HG/T 21515 atmospheric manhole: neck, flange, bolted cover and bolts. */
export function makeManhole(row: LibraryRow): PartDocument {
  const dw = Number(row.params.dw), s = Number(row.params.s), D = Number(row.params.D);
  const D1 = Number(row.params.D1), n = Number(row.params.n), b = Number(row.params.b);
  const b1 = Number(row.params.b1), H1 = Number(row.params.H1);
  const doc = newDocument(`Manhole ${row.designation}`);
  const neck = baseSketch('s1', polygon('mn', [
    [dw / 2 - s, 0], [dw / 2, 0], [dw / 2, H1], [D / 2, H1], [D / 2, H1 + b],
    [dw / 2, H1 + b], [dw / 2 - s, H1], [dw / 2 - s, 0],
  ]));
  const neckFeature: Feature = { id: 'f1', name: tr('Neck and flange'), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  const coverPlane: Feature = { id: 'p1', name: tr('Cover plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: H1 + b, flip: false };
  const cover = baseSketch('s2', circleAt('mc', 0, 0, D / 2), { kind: 'feature', id: 'p1' });
  const coverFeature: Feature = { id: 'f2', name: tr('Cover'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: b1, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const holePlane: Feature = { id: 'p2', name: tr('Bolt plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: H1 + b + b1, flip: false };
  const holes = baseSketch('s3', Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n;
    return circleAt(`mh${i}`, (D1 / 2) * Math.cos(a), (D1 / 2) * Math.sin(a), 9);
  }).flat(), { kind: 'feature', id: 'p2' });
  const holeCut: Feature = { id: 'f3', name: tr('Bolt holes'), type: 'extrude', sketch: 's3', cut: true, end: 'blind', depth: b + b1 + 2, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const bolts = baseSketch('s4', Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n;
    return circleAt(`mb${i}`, (D1 / 2) * Math.cos(a), (D1 / 2) * Math.sin(a), 8);
  }).flat(), { kind: 'feature', id: 'p2' });
  const boltFeature: Feature = { id: 'f4', name: tr('Bolts'), type: 'extrude', sketch: 's4', cut: false, end: 'blind', depth: 10, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [neck, neckFeature, coverPlane, cover, coverFeature, holePlane, holes, holeCut, bolts, boltFeature];
  doc.nextId = 20;
  return material(doc, 'Steel Q235B', 7850, '#8e9aa8');
}

export function makeOilSeal(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), D = Number(row.params.D), b = Number(row.params.b);
  const doc = newDocument(`Oil Seal ${row.designation}`);
  const lip = Math.max(0.5, (D - d) * 0.2);
  // Cased rotary shaft seal: outer case, inner lip at the bore.
  const profile = baseSketch('s1', polygon('os', [
    [d / 2, 0], [D / 2, 0], [D / 2, b], [d / 2 + lip, b], [d / 2, b * 0.45],
  ]));
  const revolve: Feature = { id: 'f1', name: tr("Seal"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'NBR', 1200, '#2f3033');
}

export function makeRivet(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L);
  const doc = newDocument(`Rivet ${row.designation}`);
  const shank = baseSketch('s1', circleAt('rv', 0, 0, d / 2));
  const extrude: Feature = { id: 'f1', name: tr("Shank"), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const head: Feature = { id: 'f2', name: tr("Head"), type: 'sphere', radius: d * 0.85, center: [0, 0, L] };
  doc.features = [shank, extrude, head];
  doc.nextId = 10;
  return material(doc, 'Steel', 7850, '#b0b7bf');
}

export function makeWormGear(row: LibraryRow): PartDocument {
  const module = Number(row.params.m), starts = Number(row.params.starts), wheelTeeth = Number(row.params.z);
  const wormDiameter = Number(row.params.dw), wormLength = Number(row.params.lw), faceWidth = Number(row.params.b), bore = Number(row.params.d);
  const doc = newDocument(`Worm Gear ${row.designation}`);
  const gear: Feature = {
    id: 'f1', name: tr("Worm gear"), type: 'wormGear', module, wormStarts: starts, wheelTeeth, wormDiameter, wormLength,
    faceWidth, bore, material: 'Steel', power: 1, speed: 100, serviceFactor: 1,
  };
  doc.features = [gear];
  doc.nextId = 10;
  return material(doc, 'Steel 42CrMo4', 7850, '#9aa3ad');
}

export function makeBevelGear(row: LibraryRow): PartDocument {
  const module = Number(row.params.m), teeth = Number(row.params.z), mateTeeth = Number(row.params.z2);
  const faceWidth = Number(row.params.b), bore = Number(row.params.d);
  const doc = newDocument(`Bevel Gear ${row.designation}`);
  const gear: Feature = {
    id: 'f1', name: tr("Bevel gear"), type: 'bevelGear', module, teeth, mateTeeth, faceWidth, bore,
    pressureAngle: 20, material: 'Steel', power: 1, speed: 100, serviceFactor: 1,
  };
  doc.features = [gear];
  doc.nextId = 10;
  return material(doc, 'Steel 42CrMo4', 7850, '#9aa3ad');
}

export function makeVBeltDrive(row: LibraryRow): PartDocument {
  const p1 = Number(row.params.p1), p2 = Number(row.params.p2), c = Number(row.params.c), beltWidth = Number(row.params.bw);
  const beltThickness = Number(row.params.bt), grooves = Number(row.params.n);
  const doc = newDocument(`V-Belt Drive ${row.designation}`);
  const drive: Feature = {
    id: 'f1', name: tr("V-belt drive"), type: 'vBelt', pulley1: p1, pulley2: p2, centerDistance: c,
    beltWidth, beltThickness, grooves, material: 'Rubber', power: 1, speed: 100, serviceFactor: 1,
  };
  doc.features = [drive];
  doc.nextId = 10;
  return material(doc, 'Rubber / Steel', 1400, '#3a3d42');
}

export function makeSyncBeltDrive(row: LibraryRow): PartDocument {
  const pitch = Number(row.params.pitch), p1 = Number(row.params.p1), p2 = Number(row.params.p2);
  const c = Number(row.params.c), beltWidth = Number(row.params.bw), beltThickness = Number(row.params.bt);
  const doc = newDocument(`Sync Belt Drive ${row.designation}`);
  const drive: Feature = {
    id: 'f1', name: tr("Synchronous belt drive"), type: 'syncBelt', toothPitch: pitch, pulley1: p1, pulley2: p2,
    centerDistance: c, beltWidth, beltThickness, material: 'Rubber', power: 1, speed: 100, serviceFactor: 1,
  };
  doc.features = [drive];
  doc.nextId = 10;
  return material(doc, 'Rubber / Aluminium', 1600, '#4a4d52');
}

export function makePipeTee(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), t = Number(row.params.t);
  const L = Number(row.params.L ?? 2 * Number(row.params.C));
  const B = Number(row.params.B ?? row.params.M);
  const doc = newDocument(`Pipe Tee ${row.designation}`);
  const main = baseSketch('s1', [...circleAt('to', 0, 0, d / 2), ...circleAt('ti', 0, 0, d / 2 - t)]);
  const run: Feature = { id: 'f1', name: tr("Run"), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  // The branch leaves along +X at the middle of the run (Right-plane local u = -L/2).
  const branchSketch = baseSketch('s2', [...circleAt('bo', -L / 2, 0, d / 2), ...circleAt('bi', -L / 2, 0, d / 2 - t)], { kind: 'base', plane: 'right' });
  const branch: Feature = { id: 'f2', name: tr("Branch"), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: B, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [main, run, branchSketch, branch];
  doc.nextId = 10;
  return material(doc, 'Steel P235GH', 7850, '#8e9aa8');
}

/** GB/T 12459 reducing tee: a full-size run with a smaller branch at mid-length. */
export function makeReducingTee(row: LibraryRow): PartDocument {
  const d1 = Number(row.params.d1), d2 = Number(row.params.d2);
  const t1 = Number(row.params.t1 ?? row.params.t), t2 = Number(row.params.t2 ?? row.params.t);
  const C = Number(row.params.C), M = Number(row.params.M);
  const doc = newDocument(`Reducing Tee ${row.designation}`);
  // Centre the run on the origin so the branch sits at mid-length, not at an end.
  const runPlane: Feature = { id: 'p1', name: tr('Run plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: -C, flip: false };
  const runSketch = baseSketch('s1', [...circleAt('ro', 0, 0, d1 / 2), ...circleAt('ri', 0, 0, d1 / 2 - t1)], { kind: 'feature', id: 'p1' });
  const run: Feature = { id: 'f1', name: tr('Run pipe'), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: 2 * C, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const branchSketch = baseSketch('s2', [...circleAt('bo', 0, 0, d2 / 2), ...circleAt('bi', 0, 0, d2 / 2 - t2)], { kind: 'base', plane: 'right' });
  const branch: Feature = { id: 'f2', name: tr('Branch pipe'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: M, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [runPlane, runSketch, run, branchSketch, branch];
  doc.nextId = 10;
  return material(doc, 'Steel P235GH', 7850, '#8e9aa8');
}

/** GB/T 10595 conveyor idler: hollow shell with a through shaft. */
export function makeConveyorRoller(row: LibraryRow): PartDocument {
  const D = Number(row.params.D), L = Number(row.params.L), d = Number(row.params.d);
  const ext = Number(row.params.ext), t = Number(row.params.t);
  const doc = newDocument(`Conveyor Roller ${row.designation}`);
  // Shell and shaft share one revolved profile, so their axes cannot drift apart.
  const profile = baseSketch('s1', [
    ...polygon('cs', [[D / 2, 0], [D / 2, L], [D / 2 - t, L], [D / 2 - t, 0]]),
    ...polygon('ca', [[0, -ext], [d / 2, -ext], [d / 2, L + ext], [0, L + ext]]),
  ]);
  const roller: Feature = { id: 'f1', name: tr('Roller'), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  doc.features = [profile, roller];
  doc.nextId = 10;
  return material(doc, 'Steel Q235B', 7850, '#9aa3ad');
}

/** GB/T 10433 cylindrical-head welding stud. */
export function makeWeldingStud(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L);
  const dk = Number(row.params.dk), k = Number(row.params.k);
  const doc = newDocument(`Welding Stud ${row.designation}`);
  const profile = baseSketch('s1', polygon('ws', [
    [0, 0], [d / 2, 0], [d / 2, L], [dk / 2, L], [dk / 2, L + k], [0, L + k],
  ]));
  const stud: Feature = { id: 'f1', name: tr('Stud'), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  doc.features = [profile, stud];
  doc.nextId = 10;
  return material(doc, 'Steel ML15', 7850, '#aab2bb');
}

export function makeThreadedRod(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L);
  const doc = newDocument(`Threaded Rod ${row.designation}`);
  return prism(doc, circleAt('tr', 0, 0, d / 2), L, 'Rod');
}

export function makeStud(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L);
  const doc = newDocument(`Stud ${row.designation}`);
  return prism(doc, circleAt('sd', 0, 0, d / 2), L, 'Stud');
}

export function makeDomedScrew(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L), dk = Number(row.params.dk), k = Number(row.params.k);
  const doc = newDocument(`Button Screw ${row.designation}`);
  const r = dk / 2;
  // Head axis is Z (the shank direction). The top plane's local Y points to -Z,
  // so profile Y is negated to keep the head on the +Z side of the origin.
  const headProfile = baseSketch('s1', polygon('bd', [
    [0, 0], [r, 0], [r * 0.96, -k * 0.35], [r * 0.76, -k * 0.72], [r * 0.4, -k], [0, -k],
  ]), { kind: 'base', plane: 'top' });
  const head: Feature = { id: 'f1', name: tr('Head'), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'z' }, end: 'blind', angle: 360, flip: false, thin: null };
  const plane: Feature = { id: 'p1', name: tr('Shank plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'front' }, offset: k, flip: false };
  const shank = baseSketch('s2', circleAt('bs', 0, 0, d / 2), { kind: 'feature', id: 'p1' });
  const shankExtrude: Feature = { id: 'f2', name: tr('Shank'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [headProfile, head, plane, shank, shankExtrude];
  doc.nextId = 20;
  return material(doc, 'Steel 8.8', 7850, '#aab3bd');
}

export function makeCountersunkScrew(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L), dk = Number(row.params.dk), k = Number(row.params.k);
  const doc = newDocument(`Countersunk Screw ${row.designation}`);
  const headProfile = baseSketch('s1', polygon('cs', [[0, 0], [dk / 2, 0], [d / 2, -k], [0, -k]]), { kind: 'base', plane: 'top' });
  const head: Feature = { id: 'f1', name: tr('Head'), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'z' }, end: 'blind', angle: 360, flip: false, thin: null };
  const plane: Feature = { id: 'p1', name: tr('Shank plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'front' }, offset: k, flip: false };
  const shank = baseSketch('s2', circleAt('cs', 0, 0, d / 2), { kind: 'feature', id: 'p1' });
  const shankExtrude: Feature = { id: 'f2', name: tr('Shank'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [headProfile, head, plane, shank, shankExtrude];
  doc.nextId = 20;
  return material(doc, 'Steel 8.8', 7850, '#aab3bd');
}


export function makeSpringWasher(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), D = Number(row.params.D), s = Number(row.params.s);
  const doc = newDocument(`Spring Washer ${row.designation}`);
  // Split ring with a 340-degree sweep, like a helical spring washer's gap.
  const profile = baseSketch('s1', polygon('sw', [[d / 2, 0], [D / 2, 0], [D / 2, s], [d / 2, s]]));
  const revolve: Feature = { id: 'f1', name: tr("Washer"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 340, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'Spring Steel', 7850, '#a7b0b8');
}

export function makeTaperPin(row: LibraryRow): PartDocument {
  const d1 = Number(row.params.d1), d2 = Number(row.params.d2), L = Number(row.params.L);
  const doc = newDocument(`Taper Pin ${row.designation}`);
  const profile = baseSketch('s1', polygon('tp', [[0, 0], [d2 / 2, 0], [d1 / 2, L], [0, L]]));
  const revolve: Feature = { id: 'f1', name: tr("Pin"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'Steel', 7850, '#c2c8cf');
}

export function makeSetScrew(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L);
  const doc = newDocument(`Set Screw ${row.designation}`);
  return prism(doc, circleAt('ss', 0, 0, d / 2), L, 'Screw');
}

export function makeGateValve(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L), b = Number(row.params.b);
  const rF = Number(row.params.rF), rB = Number(row.params.rB);
  const stemD = Number(row.params.stemD), stemH = Number(row.params.stemH);
  const wheelD = Number(row.params.wheelD), wheelT = Number(row.params.wheelT);
  const doc = newDocument(`Gate Valve ${row.designation}`);
  // Flanged body: an annular radial section revolved about the flow axis (X).
  const body = baseSketch('s1', polygon('gv', [
    [0, d / 2], [0, rF], [b, rF], [b, rB], [L - b, rB], [L - b, rF], [L, rF], [L, d / 2],
  ]));
  const shell: Feature = { id: 'f1', name: tr("Body"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'x' }, end: 'blind', angle: 360, flip: false, thin: null };
  const stemPlane: Feature = { id: 'p1', name: tr("Stem plane"), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: rB, flip: false };
  const stem = baseSketch('s2', circleAt('gs', L / 2, 0, stemD / 2), { kind: 'feature', id: 'p1' });
  const stemFeature: Feature = { id: 'f2', name: tr("Stem"), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: stemH, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const wheelPlane: Feature = { id: 'p2', name: tr("Wheel plane"), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: rB + stemH, flip: false };
  const rim = Math.max(1, wheelD * 0.12);
  const wheel = baseSketch('s3', [...circleAt('gw', L / 2, 0, wheelD / 2), ...circleAt('gwi', L / 2, 0, wheelD / 2 - rim)], { kind: 'feature', id: 'p2' });
  const wheelFeature: Feature = { id: 'f3', name: tr("Handwheel"), type: 'extrude', sketch: 's3', cut: false, end: 'blind', depth: wheelT, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [body, shell, stemPlane, stem, stemFeature, wheelPlane, wheel, wheelFeature];
  doc.nextId = 20;
  return material(doc, 'Cast Steel', 7850, '#7d8791');
}

export function makeBallValve(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L), b = Number(row.params.b);
  const rF = Number(row.params.rF), rB = Number(row.params.rB), rS = Number(row.params.rS);
  const stemD = Number(row.params.stemD), stemH = Number(row.params.stemH);
  const handleL = Number(row.params.handleL), handleW = Number(row.params.handleW), handleT = Number(row.params.handleT);
  const doc = newDocument(`Ball Valve ${row.designation}`);
  const body = baseSketch('s1', polygon('bv', [
    [0, d / 2], [0, rF], [b, rF], [b, rB], [L - b, rB], [L - b, rF], [L, rF], [L, d / 2],
  ]));
  const shell: Feature = { id: 'f1', name: tr("Body"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'x' }, end: 'blind', angle: 360, flip: false, thin: null };
  const ball: Feature = { id: 'f2', name: tr("Ball"), type: 'sphere', radius: rS, center: [L / 2, 0, 0] };
  const stemPlane: Feature = { id: 'p1', name: tr("Stem plane"), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: rS, flip: false };
  const stem = baseSketch('s2', circleAt('bs', L / 2, 0, stemD / 2), { kind: 'feature', id: 'p1' });
  const stemFeature: Feature = { id: 'f3', name: tr("Stem"), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: stemH, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const handlePlane: Feature = { id: 'p2', name: tr("Handle plane"), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: rS + stemH, flip: false };
  const handle = baseSketch('s3', polygon('bh', [
    [L / 2 - handleL / 2, -handleW / 2], [L / 2 + handleL / 2, -handleW / 2],
    [L / 2 + handleL / 2, handleW / 2], [L / 2 - handleL / 2, handleW / 2],
  ]), { kind: 'feature', id: 'p2' });
  const handleFeature: Feature = { id: 'f4', name: tr("Handle"), type: 'extrude', sketch: 's3', cut: false, end: 'blind', depth: handleT, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [body, shell, ball, stemPlane, stem, stemFeature, handlePlane, handle, handleFeature];
  doc.nextId = 20;
  return material(doc, 'Cast Steel', 7850, '#7d8791');
}

export function makePipeCap(row: LibraryRow): PartDocument {
  const D = Number(row.params.D), t = Number(row.params.t), L = Number(row.params.L), capT = Number(row.params.capT);
  const doc = newDocument(`Pipe Cap ${row.designation}`);
  const tube = baseSketch('s1', [...circleAt('co', 0, 0, D / 2), ...circleAt('ci', 0, 0, D / 2 - t)]);
  const sleeve: Feature = { id: 'f1', name: tr("Sleeve"), type: 'extrude', sketch: 's1', cut: false, end: 'blind', depth: L, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const capPlane: Feature = { id: 'p1', name: tr("Cap plane"), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'front' }, offset: L, flip: false };
  const capSketch = baseSketch('s2', circleAt('cd', 0, 0, D / 2), { kind: 'feature', id: 'p1' });
  const cap: Feature = { id: 'f2', name: tr("Cap"), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: capT, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [tube, sleeve, capPlane, capSketch, cap];
  doc.nextId = 10;
  return material(doc, 'Steel P235GH', 7850, '#8e9aa8');
}

export function makeBlindFlange(row: LibraryRow): PartDocument {
  const D = Number(row.params.D), b = Number(row.params.b), d2 = Number(row.params.d2), h2 = Number(row.params.h2);
  const doc = newDocument(`Blind Flange ${row.designation}`);
  // Solid plate with a raised hub: no bore, so the disc runs to the axis.
  const profile = baseSketch('s1', polygon('bf', [
    [0, 0], [D / 2, 0], [D / 2, b], [d2 / 2, b], [d2 / 2, b + h2], [0, b + h2],
  ]));
  const revolve: Feature = { id: 'f1', name: tr("Blind flange"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  const boltCount = Number(row.params.n ?? (D <= 105 ? 4 : 8));
  const holeD = Number(row.params.dh ?? Math.max(6, (D - d2) / 8));
  const boltCircle = Number(row.params.bc ?? (D + d2) / 2);
  const holes = baseSketch('s2', Array.from({ length: boltCount }, (_, i) => {
    const a = (2 * Math.PI * i) / boltCount;
    return circleAt(`bh${i}`, (boltCircle / 2) * Math.cos(a), -(boltCircle / 2) * Math.sin(a), holeD / 2);
  }).flat(), { kind: 'base', plane: 'top' });
  const holeCut: Feature = { id: 'f2', name: tr("Bolt holes"), type: 'extrude', sketch: 's2', cut: true, end: 'blind', depth: b + h2 + 4, flip: true, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [profile, revolve, holes, holeCut];
  doc.nextId = 10;
  return material(doc, 'Steel P250GH', 7850, '#8e9aa8');
}

export function makeReducer(row: LibraryRow): PartDocument {
  const d1 = Number(row.params.d1), d2 = Number(row.params.d2), t = Number(row.params.t), L = Number(row.params.L);
  const doc = newDocument(`Reducer ${row.designation}`);
  // Hollow conical frustum: outer taper and inner taper in one radial section.
  const profile = baseSketch('s1', polygon('cr', [
    [d1 / 2, 0], [d1 / 2 + t, 0], [d2 / 2 + t, L], [d2 / 2, L],
  ]));
  const revolve: Feature = { id: 'f1', name: tr("Reducer"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'Steel P235GH', 7850, '#8e9aa8');
}

export function makeEllipticalHead(row: LibraryRow): PartDocument {
  const D = Number(row.params.D), t = Number(row.params.t), h1 = Number(row.params.h1);
  const R = D / 2, h = D / 4, Rin = R - t, hIn = Math.max(t, h - t);
  const doc = newDocument(`Elliptical Head ${row.designation}`);
  // Two splines (outer crown and inner crown) instead of a many-sided polygon:
  // a polyline leaves a visible ring at every profile vertex after revolve.
  const entities: SkEntity[] = [];
  let n = 0;
  const point = (x: number, y: number): string => {
    const id = `eh${n++}`;
    entities.push({ id, t: 'point', x, y });
    return id;
  };
  const line = (a: string, b: string): void => {
    entities.push({ id: `eh${n++}`, t: 'line', a, b });
  };
  const spline = (pts: string[]): void => {
    entities.push({ id: `eh${n++}`, t: 'spline', pts });
  };
  const steps = 2;
  const outer: string[] = [];
  const inner: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (Math.PI / 2) * (i / steps);
    outer.push(point(R * Math.cos(a), h1 + h * Math.sin(a)));
    inner.push(point(Rin * Math.cos(a), h1 + hIn * Math.sin(a)));
  }
  inner.reverse();
  spline(outer);
  line(outer[outer.length - 1], inner[0]);
  spline(inner);
  const rimOuter = point(R, h1);
  const rimInner = point(Rin, h1);
  const bottomOuter = point(R, 0);
  const bottomInner = point(Rin, 0);
  line(inner[inner.length - 1], rimInner);
  line(rimInner, bottomInner);
  line(bottomInner, bottomOuter);
  line(bottomOuter, rimOuter);
  line(rimOuter, outer[0]);
  const profile = baseSketch('s1', entities);
  const revolve: Feature = { id: 'f1', name: tr('Head'), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'Steel Q345R', 7850, '#8e9aa8');
}


export function makeCheckValve(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L), b = Number(row.params.b);
  const rF = Number(row.params.rF), rB = Number(row.params.rB);
  const doc = newDocument(`Check Valve ${row.designation}`);
  const body = baseSketch('s1', polygon('cv', [
    [0, d / 2], [0, rF], [b, rF], [b, rB], [L - b, rB], [L - b, rF], [L, rF], [L, d / 2],
  ]));
  const shell: Feature = { id: 'f1', name: tr("Body"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'x' }, end: 'blind', angle: 360, flip: false, thin: null };
  const dome: Feature = { id: 'f2', name: tr("Cover"), type: 'sphere', radius: rB, center: [L / 2, 0, 0] };
  doc.features = [body, shell, dome];
  doc.nextId = 10;
  return material(doc, 'Cast Steel', 7850, '#7d8791');
}

export function makeButterflyValve(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L), b = Number(row.params.b);
  const rF = Number(row.params.rF), rB = Number(row.params.rB), rD = Number(row.params.rD), discT = Number(row.params.discT);
  const stemD = Number(row.params.stemD), stemH = Number(row.params.stemH);
  const handleL = Number(row.params.handleL), handleW = Number(row.params.handleW), handleT = Number(row.params.handleT);
  const doc = newDocument(`Butterfly Valve ${row.designation}`);
  const body = baseSketch('s1', polygon('bw', [
    [0, d / 2], [0, rF], [b, rF], [b, rB], [L - b, rB], [L - b, rF], [L, rF], [L, d / 2],
  ]));
  const shell: Feature = { id: 'f1', name: tr("Body"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'x' }, end: 'blind', angle: 360, flip: false, thin: null };
  // Disc: a short cylinder on the flow axis, centred in the body.
  const discPlane: Feature = { id: 'p1', name: tr("Disc plane"), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'right' }, offset: L / 2 - discT / 2, flip: false };
  const discSketch = baseSketch('s2', circleAt('bd', 0, 0, rD), { kind: 'feature', id: 'p1' });
  const disc: Feature = { id: 'f2', name: tr("Disc"), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: discT, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const stemPlane: Feature = { id: 'p2', name: tr("Stem plane"), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: rB, flip: false };
  const stem = baseSketch('s3', circleAt('bs', L / 2, 0, stemD / 2), { kind: 'feature', id: 'p2' });
  const stemFeature: Feature = { id: 'f3', name: tr("Stem"), type: 'extrude', sketch: 's3', cut: false, end: 'blind', depth: stemH, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const handlePlane: Feature = { id: 'p3', name: tr("Handle plane"), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: rB + stemH, flip: false };
  const handle = baseSketch('s4', polygon('bh', [
    [L / 2 - handleL / 2, -handleW / 2], [L / 2 + handleL / 2, -handleW / 2],
    [L / 2 + handleL / 2, handleW / 2], [L / 2 - handleL / 2, handleW / 2],
  ]), { kind: 'feature', id: 'p3' });
  const handleFeature: Feature = { id: 'f4', name: tr("Handle"), type: 'extrude', sketch: 's4', cut: false, end: 'blind', depth: handleT, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [body, shell, discPlane, discSketch, disc, stemPlane, stem, stemFeature, handlePlane, handle, handleFeature];
  doc.nextId = 20;
  return material(doc, 'Cast Steel', 7850, '#7d8791');
}

export function makeGasket(row: LibraryRow): PartDocument {
  const d1 = Number(row.params.d1), d2 = Number(row.params.d2), t = Number(row.params.t);
  const doc = newDocument(`Gasket ${row.designation}`);
  const profile = baseSketch('s1', polygon('gk', [[d1 / 2, 0], [d2 / 2, 0], [d2 / 2, t], [d1 / 2, t]]));
  const revolve: Feature = { id: 'f1', name: tr("Gasket"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'Graphite', 1600, '#3f4247');
}

export function makeFlangedBushing(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), D = Number(row.params.D), Df = Number(row.params.Df);
  const L = Number(row.params.L), b = Number(row.params.b);
  const doc = newDocument(`Flanged Bushing ${row.designation}`);
  const profile = baseSketch('s1', polygon('fb', [
    [d / 2, 0], [Df / 2, 0], [Df / 2, b], [D / 2, b], [D / 2, L], [d / 2, L],
  ]));
  const revolve: Feature = { id: 'f1', name: tr("Bushing"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'Bronze', 8800, '#b08a56');
}

export function makeDiscSpring(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), D = Number(row.params.D), t = Number(row.params.t), h = Number(row.params.h);
  const doc = newDocument(`Disc Spring ${row.designation}`);
  // Conical washer: the section rises from the outer to the inner edge.
  const profile = baseSketch('s1', polygon('ds', [[d / 2, 0], [D / 2, 0], [D / 2, t], [d / 2, t + h]]));
  const revolve: Feature = { id: 'f1', name: tr("Disc spring"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  doc.features = [profile, revolve];
  doc.nextId = 10;
  return material(doc, 'Spring Steel', 7850, '#aab3bd');
}

/** Web-type handwheel: rim, hub, web and four lightening holes. */
export function makeHandwheel(row: LibraryRow): PartDocument {
  const D = Number(row.params.D), d = Number(row.params.d), B = Number(row.params.B);
  const t = Number(row.params.t), H = Number(row.params.H), dHub = Number(row.params.dHub);
  const holeD = Number(row.params.holeD ?? D * 0.08);
  const doc = newDocument(`Handwheel ${row.designation}`);
  const rimProfile = baseSketch('s1', polygon('hw', [
    [D / 2 - B, -t / 2], [D / 2, -t / 2], [D / 2, t / 2], [D / 2 - B, t / 2],
  ]));
  const rim: Feature = { id: 'f1', name: tr('Rim'), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'y' }, end: 'blind', angle: 360, flip: false, thin: null };
  const hubPlane: Feature = { id: 'p1', name: tr('Hub plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: -H / 2, flip: false };
  const hubSketch = baseSketch('s2', circleAt('hh', 0, 0, dHub / 2), { kind: 'feature', id: 'p1' });
  const hub: Feature = { id: 'f2', name: tr('Hub'), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: H, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const webT = Math.max(2, t * 0.6);
  const webPlane: Feature = { id: 'p2', name: tr('Web plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: -webT / 2, flip: false };
  const webSketch = baseSketch('s3', circleAt('hw', 0, 0, D / 2 - B + 2), { kind: 'feature', id: 'p2' });
  const web: Feature = { id: 'f3', name: tr('Web'), type: 'extrude', sketch: 's3', cut: false, end: 'blind', depth: webT, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  const holeRadius = (dHub / 2 + (D / 2 - B)) / 2;
  const holes = baseSketch('s4', Array.from({ length: 4 }, (_, i) => {
    const a = Math.PI / 4 + (Math.PI / 2) * i;
    return circleAt(`ho${i}`, holeRadius * Math.cos(a), holeRadius * Math.sin(a), holeD / 2);
  }).flat(), { kind: 'feature', id: 'p2' });
  const holeCut: Feature = { id: 'f4', name: tr('Lightening holes'), type: 'extrude', sketch: 's4', cut: true, end: 'blind', depth: webT + 4, flip: true, dir2: null, draft: 0, draftOutward: false, thin: null };
  const borePlane: Feature = { id: 'p3', name: tr('Bore plane'), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: -H / 2 - 2, flip: false };
  const bore = baseSketch('s5', circleAt('hb', 0, 0, d / 2), { kind: 'feature', id: 'p3' });
  const boreCut: Feature = { id: 'f5', name: tr('Bore'), type: 'extrude', sketch: 's5', cut: true, end: 'blind', depth: H + 4, flip: true, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [rimProfile, rim, hubPlane, hubSketch, hub, webPlane, webSketch, web, holes, holeCut, borePlane, bore, boreCut];
  doc.nextId = 20;
  return material(doc, 'Cast Iron', 7200, '#8f99a5');
}

export function makeStrainer(row: LibraryRow): PartDocument {
  const d = Number(row.params.d), L = Number(row.params.L), b = Number(row.params.b);
  const rF = Number(row.params.rF), rB = Number(row.params.rB);
  const branchD = Number(row.params.branchD), branchL = Number(row.params.branchL);
  const doc = newDocument(`Y-Strainer ${row.designation}`);
  const body = baseSketch('s1', polygon('ys', [
    [0, d / 2], [0, rF], [b, rF], [b, rB], [L - b, rB], [L - b, rF], [L, rF], [L, d / 2],
  ]));
  const shell: Feature = { id: 'f1', name: tr("Body"), type: 'revolve', sketch: 's1', cut: false, axis: { kind: 'base', axis: 'x' }, end: 'blind', angle: 360, flip: false, thin: null };
  // Screen housing: a branch from the bottom at mid-length, built upward from
  // an offset Top plane so it always meets the body.
  const branchPlane: Feature = { id: 'p1', name: tr("Branch plane"), type: 'plane', kind: 'offset', ref: { kind: 'base', plane: 'top' }, offset: -branchL, flip: false };
  const branch = baseSketch('s2', circleAt('yb', L / 2, 0, branchD / 2), { kind: 'feature', id: 'p1' });
  const branchFeature: Feature = { id: 'f2', name: tr("Screen"), type: 'extrude', sketch: 's2', cut: false, end: 'blind', depth: branchL, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null };
  doc.features = [body, shell, branchPlane, branch, branchFeature];
  doc.nextId = 10;
  return material(doc, 'Cast Steel', 7850, '#7d8791');
}

const boltSizes: [number, number, number, number[]][] = [
  [3, 5.5, 2, [10, 12, 16]],
  [4, 7, 2.8, [12, 16, 20]],
  [5, 8, 3.5, [16, 20, 25]],
  [6, 10, 4, [16, 20, 25, 30]],
  [8, 13, 5.3, [20, 25, 30, 40]],
  [10, 16, 6.4, [25, 30, 40, 50]],
  [12, 18, 7.5, [30, 40, 50, 60]],
];
const nutSizes: [number, number, number][] = [
  [3, 5.5, 2.4], [4, 7, 3.2], [5, 8, 4], [6, 10, 5], [8, 13, 6.5], [10, 16, 8], [12, 18, 10],
];
const washerSizes: [number, number, number, number][] = [
  [3, 3.2, 7, 0.5], [4, 4.3, 9, 0.8], [5, 5.3, 10, 1], [6, 6.4, 12, 1.6], [8, 8.4, 16, 1.6], [10, 10.5, 20, 2], [12, 13, 24, 2.5],
];
/** GB/T 5782 / 5783 hex bolts, extended to M24. */
const gbBoltSizes: [number, number, number, number[]][] = [
  [3, 5.5, 2, [10, 12, 16]], [4, 7, 2.8, [12, 16, 20]], [5, 8, 3.5, [16, 20, 25]],
  [6, 10, 4, [16, 20, 25, 30]], [8, 13, 5.3, [20, 25, 30, 40]], [10, 16, 6.4, [25, 30, 40, 50]],
  [12, 18, 7.5, [30, 40, 50, 60]], [16, 24, 10, [40, 50, 60, 80]], [20, 30, 12.5, [50, 60, 80, 100]],
  [24, 36, 15, [60, 80, 100, 120]],
];
/** GB/T 6170 hex nuts, extended to M24. */
const gbNutSizes: [number, number, number][] = [
  [3, 5.5, 2.4], [4, 7, 3.2], [5, 8, 4], [6, 10, 5], [8, 13, 6.5], [10, 16, 8], [12, 18, 10],
  [16, 24, 13], [20, 30, 16], [24, 36, 19],
];
/** GB/T 97.1 plain washers, extended to M24. */
const gbWasherSizes: [number, number, number, number][] = [
  [3, 3.2, 7, 0.5], [4, 4.3, 9, 0.8], [5, 5.3, 10, 1], [6, 6.4, 12, 1.6], [8, 8.4, 16, 1.6],
  [10, 10.5, 20, 2], [12, 13, 24, 2.5], [16, 17, 30, 3], [20, 21, 37, 3], [24, 25, 44, 4],
];

const pinSizes: [number, number[]][] = [
  [3, [8, 10, 12, 16]], [4, [10, 12, 16, 20]], [5, [12, 16, 20, 25]], [6, [16, 20, 25, 30]], [8, [20, 25, 30, 40]], [10, [25, 30, 40, 50]],
];
/** GB/T 119.1 dowel pins, extended to Ø20. */
const gbPinSizes: [number, number[]][] = [
  [3, [8, 10, 12, 16]], [4, [10, 12, 16, 20]], [5, [12, 16, 20, 25]], [6, [16, 20, 25, 30]],
  [8, [20, 25, 30, 40]], [10, [25, 30, 40, 50]], [12, [30, 40, 50]], [16, [40, 50, 60]], [20, [50, 60, 80]],
];
const oringSizes: [number, number][] = [
  [10, 2], [12, 2], [16, 2], [20, 2.5], [25, 3], [30, 3], [40, 3.5], [50, 3.5],
];
const angleSizes: [number, number][] = [
  [20, 3], [25, 3], [30, 4], [40, 4], [50, 5], [60, 6],
];
const channelSizes: [number, number, number, number][] = [
  [50, 30, 4, 5], [65, 42, 5, 5.5], [80, 45, 5, 6], [100, 50, 6, 7], [120, 55, 7, 8],
];
/** GB/T 706-2016 equal-leg angles, [leg width, leg thickness]. */
const gbAngleSizes: [number, number][] = [
  [30, 4], [40, 4], [50, 5], [63, 6], [75, 8], [80, 8], [100, 8], [120, 10],
];
/** GB/T 706-2016 channels, [height, leg width, web thickness, flange thickness]. */
const gbChannelSizes: [number, number, number, number][] = [
  [50, 37, 4.5, 7.0], [80, 43, 5.0, 8.0], [100, 48, 5.3, 8.5], [126, 53, 5.5, 9.0],
  [140, 58, 6.0, 9.5], [160, 63, 6.5, 10.0], [200, 73, 7.0, 11.0],
];
/** GB/T 706-2016 I-beams, [height, leg width, web thickness, flange thickness]. */
const gbIBeamSizes: [number, number, number, number][] = [
  [100, 68, 4.5, 7.6], [120, 74, 5.0, 8.4], [140, 80, 5.5, 9.1],
  [160, 88, 6.0, 9.9], [180, 94, 6.5, 10.7], [200, 100, 7.0, 11.4],
];
/** GB/T 8163-2018 seamless pipe, [outside diameter, wall thickness]. */
const gbPipeSizes: [number, number][] = [
  [25, 3], [32, 3.5], [38, 4], [45, 4], [57, 4], [76, 4], [89, 4.5],
  [108, 4.5], [133, 4.5], [159, 5], [219, 6], [273, 6.5], [325, 8],
];
/** GB/T 12459-2025 long-radius 90° elbows, Series I, [DN, OD, wall, center to end]. */
const gbElbow90Sizes: [string, number, number, number][] = [
  ['DN15', 21.3, 2.8, 38], ['DN20', 26.9, 2.8, 38], ['DN25', 33.7, 3.2, 38],
  ['DN32', 42.4, 3.2, 48], ['DN40', 48.3, 3.5, 57], ['DN50', 60.3, 3.6, 76],
  ['DN65', 73.0, 4.0, 95], ['DN80', 88.9, 4.0, 114], ['DN90', 101.6, 4.0, 133],
  ['DN100', 114.3, 4.5, 152], ['DN125', 141.3, 5.0, 190], ['DN150', 168.3, 5.0, 229],
  ['DN200', 219.1, 6.0, 305], ['DN250', 273.0, 7.0, 381], ['DN300', 323.9, 8.0, 457],
];
/** GB/T 12459-2025 long-radius 45° elbows, [DN, OD, wall, 90° reference A, 45° center to end B]. */
const gbElbow45Sizes: [string, number, number, number, number][] = [
  ['DN15', 21.3, 2.8, 38, 16], ['DN20', 26.9, 2.8, 38, 19], ['DN25', 33.7, 3.2, 38, 22],
  ['DN32', 42.4, 3.2, 48, 25], ['DN40', 48.3, 3.5, 57, 29], ['DN50', 60.3, 3.6, 76, 35],
  ['DN65', 73.0, 4.0, 95, 44], ['DN80', 88.9, 4.0, 114, 51], ['DN90', 101.6, 4.0, 133, 57],
  ['DN100', 114.3, 4.5, 152, 64], ['DN125', 141.3, 5.0, 190, 79], ['DN150', 168.3, 5.0, 229, 95],
  ['DN200', 219.1, 6.0, 305, 127], ['DN250', 273.0, 7.0, 381, 159], ['DN300', 323.9, 8.0, 457, 190],
];
/** GB/T 12459-2025 equal tee, [DN, OD, wall, run center to end C, branch center to end M]. */
const gbTeeSizes: [string, number, number, number, number][] = [
  ['DN15', 21.3, 2.8, 25, 25], ['DN20', 26.9, 2.8, 29, 29], ['DN25', 33.7, 3.2, 38, 38],
  ['DN32', 42.4, 3.2, 48, 48], ['DN40', 48.3, 3.5, 57, 57], ['DN50', 60.3, 3.6, 64, 64],
  ['DN65', 73.0, 4.0, 76, 76], ['DN80', 88.9, 4.0, 86, 86], ['DN90', 101.6, 4.0, 95, 95],
  ['DN100', 114.3, 4.5, 105, 105], ['DN125', 141.3, 5.0, 124, 124], ['DN150', 168.3, 5.0, 143, 143],
  ['DN200', 219.1, 6.0, 178, 178], ['DN250', 273.0, 7.0, 216, 216], ['DN300', 323.9, 8.0, 254, 254],
];
/** GB/T 12459-2025 reducing tees, [DN, run OD, branch OD, run wall, branch wall, C, M]. */
const gbReducingTeeSizes: [string, number, number, number, number, number, number][] = [
  ['DN50 × DN32', 60.3, 42.4, 3.6, 3.2, 64, 57], ['DN65 × DN40', 73.0, 48.3, 4.0, 3.5, 76, 68],
  ['DN80 × DN50', 88.9, 60.3, 4.0, 3.6, 86, 77], ['DN100 × DN65', 114.3, 73.0, 4.5, 4.0, 105, 95],
  ['DN125 × DN80', 141.3, 88.9, 5.0, 4.0, 124, 112], ['DN150 × DN100', 168.3, 114.3, 5.0, 4.5, 143, 129],
  ['DN200 × DN125', 219.1, 141.3, 6.0, 5.0, 178, 160],
];
/** GB/T 10595 belt-conveyor idlers, [designation, shell OD, shell length, shaft dia, shaft extension, wall]. */
const conveyorRollerSizes: [string, number, number, number, number, number][] = [
  ['Ø89 × 250', 89, 250, 20, 20, 3], ['Ø89 × 310', 89, 310, 20, 20, 3],
  ['Ø108 × 380', 108, 380, 25, 25, 3.5], ['Ø108 × 530', 108, 530, 25, 25, 3.5],
  ['Ø133 × 600', 133, 600, 30, 30, 4], ['Ø159 × 800', 159, 800, 35, 35, 4.5],
  ['Ø159 × 1400', 159, 1400, 35, 35, 4.5], ['Ø194 × 1400', 194, 1400, 40, 40, 5],
];
/** GB/T 10433 cylindrical-head welding studs, [shank dia, length, head dia, head height]. */
const weldingStudSizes: [number, number, number, number][] = [
  [10, 50, 18, 6], [13, 60, 24, 8], [16, 80, 28, 9], [19, 100, 32, 10], [22, 120, 36, 11], [22, 150, 36, 11],
];

/** GB/T 12459-2025 concentric reducer, [DN, large OD, small OD, wall, length]. */
const gbReducerSizes: [string, number, number, number, number][] = [
  ['DN20 × DN15', 26.9, 21.3, 2.8, 38], ['DN25 × DN20', 33.7, 26.9, 3.2, 51],
  ['DN32 × DN25', 42.4, 33.7, 3.2, 51], ['DN40 × DN32', 48.3, 42.4, 3.5, 64],
  ['DN50 × DN40', 60.3, 48.3, 3.6, 64], ['DN65 × DN50', 73.0, 60.3, 4.0, 76],
  ['DN80 × DN65', 88.9, 73.0, 4.0, 89], ['DN90 × DN80', 101.6, 88.9, 4.0, 89],
  ['DN100 × DN90', 114.3, 101.6, 4.5, 102], ['DN125 × DN100', 141.3, 114.3, 5.0, 127],
  ['DN150 × DN125', 168.3, 141.3, 5.0, 140], ['DN200 × DN150', 219.1, 168.3, 6.0, 152],
  ['DN250 × DN200', 273.0, 219.1, 7.0, 178], ['DN300 × DN250', 323.9, 273.0, 8.0, 203],
];
/** GB/T 897/898/899 stud lengths, [nominal diameter, lengths]. */
const gbStudLengths: [number, number[]][] = [
  [6, [30, 40, 50, 60]], [8, [40, 50, 60, 80]], [10, [50, 60, 80, 100]],
  [12, [60, 80, 100, 120]], [16, [80, 100, 120, 150]], [20, [100, 120, 150, 200]],
];
/** GB/T 70.2 button head socket screws, [d, dk, k, lengths]. */
const gbButtonScrewSizes: [number, number, number, number[]][] = [
  [3, 5.7, 1.65, [8, 10, 12]], [4, 7.6, 2.2, [10, 12, 16]], [5, 9.5, 2.75, [12, 16, 20]],
  [6, 10.5, 3.3, [16, 20, 25]], [8, 14, 4.4, [20, 25, 30]], [10, 17.5, 5.5, [25, 30, 40]],
  [12, 21, 6.6, [30, 40, 50]], [16, 28, 8.8, [40, 50, 60]],
];
/** GB/T 818 cross recessed pan head screws, [d, dk, k, lengths]. */
const gbPanScrewSizes: [number, number, number, number[]][] = [
  [3, 5.5, 2.0, [8, 10, 12]], [4, 7, 2.6, [10, 12, 16]], [5, 8.5, 3.2, [12, 16, 20]],
  [6, 10, 3.6, [16, 20, 25]], [8, 13, 4.8, [20, 25, 30]], [10, 16, 6, [25, 30, 40]],
  [12, 18, 7, [30, 40, 50]], [16, 24, 9, [40, 50, 60]],
];
/** GB/T 70.3 and GB/T 819.1 countersunk screws, [d, dk, k, lengths]. */
const gbCountersunkScrewSizes: [number, number, number, number[]][] = [
  [3, 6, 1.65, [8, 10, 12]], [4, 8.4, 2.3, [10, 12, 16]], [5, 10.4, 2.8, [12, 16, 20]],
  [6, 12.6, 3.3, [16, 20, 25]], [8, 17.3, 4.4, [20, 25, 30]], [10, 20, 5.5, [25, 30, 40]],
  [12, 24, 6.6, [30, 40, 50]], [16, 30, 8.8, [40, 50, 60]],
];
/** GB/T 1099.1 half-round keys, [width, height, length]. */
const gbHalfKeySizes: [number, number, number][] = [
  [4, 4, 20], [5, 5, 25], [6, 6, 30], [8, 7, 40], [10, 8, 50], [12, 8, 60],
];
/** JB/T 7273.3 web handwheels, [D, bore, rim width, thickness, hub height, hub diameter, hole diameter]. */
const gbHandwheelSizes: [number, number, number, number, number, number, number][] = [
  [80, 10, 10, 8, 18, 25, 10], [100, 12, 12, 10, 20, 28, 12],
  [125, 16, 14, 12, 22, 32, 14], [160, 20, 16, 14, 25, 38, 18],
  [200, 25, 18, 16, 28, 45, 22],
];
/** GB/T 25198 EHA 2:1 elliptical heads, [designation, D, t, straight edge]. */
const gbHeadSizes: [string, number, number, number][] = [
  ['EHA 300 × 6', 300, 6, 25], ['EHA 400 × 8', 400, 8, 25],
  ['EHA 500 × 8', 500, 8, 40], ['EHA 600 × 10', 600, 10, 40],
  ['EHA 800 × 10', 800, 10, 40], ['EHA 1000 × 12', 1000, 12, 40],
  ['EHA 1200 × 12', 1200, 12, 40], ['EHA 1600 × 16', 1600, 16, 50],
  ['EHA 2000 × 16', 2000, 16, 50],
];
/** GB/T 12459 Series I pipe caps, [DN, OD, wall, length, cap thickness]. */
const gbCapSizes: [string, number, number, number, number][] = [
  ['DN15', 21.3, 2.8, 30, 2.8], ['DN20', 26.9, 2.8, 35, 2.8],
  ['DN25', 33.7, 3.2, 40, 3.2], ['DN32', 42.4, 3.2, 45, 3.2],
  ['DN40', 48.3, 3.5, 50, 3.5], ['DN50', 60.3, 3.6, 60, 3.6],
];
/** GB/T 4323 LT couplings: [name, bore, D, D1, L, flange b, gap S, pins, hole, bolt circle, pin dia]. */
const ltCouplingSizes: [string, number, number, number, number, number, number, number, number, number, number][] = [
  ['LT1', 14, 71, 22, 25, 16, 3, 4, 10, 46, 8], ['LT2', 19, 80, 30, 35, 18, 3, 4, 12, 52, 10],
  ['LT3', 25, 95, 35, 38, 23, 4, 6, 14, 64, 12], ['LT4', 32, 106, 42, 40, 25, 4, 6, 16, 74, 14],
  ['LT5', 40, 130, 56, 62, 30, 5, 8, 18, 92, 18], ['LT6', 50, 160, 71, 82, 36, 5, 8, 22, 116, 20],
];
/** GB/T 5014 LX couplings: [name, bore, D, D1, L, flange b, gap S, pins, hole, bolt circle, pin dia]. */
const lxCouplingSizes: [string, number, number, number, number, number, number, number, number, number, number][] = [
  ['LX1', 24, 90, 40, 52, 20, 2.5, 4, 14, 64, 12], ['LX2', 30, 120, 55, 62, 28, 2.5, 6, 16, 86, 14],
  ['LX3', 48, 160, 75, 82, 36, 2.5, 8, 18, 116, 18], ['LX4', 63, 195, 100, 112, 44, 3, 8, 20, 142, 22],
];
/** GB/T 5843 GY couplings: [name, bore, D, D1, L, flange b, gap S, bolts, hole, bolt circle, bolt dia]. */
const gyCouplingSizes: [string, number, number, number, number, number, number, number, number, number, number][] = [
  ['GY1', 19, 80, 30, 42, 26, 6, 4, 20, 48, 18], ['GY2', 25, 90, 40, 62, 28, 6, 4, 22, 58, 20],
  ['GY3', 28, 100, 45, 62, 30, 6, 4, 22, 66, 20], ['GY4', 35, 105, 55, 82, 32, 6, 4, 24, 70, 22],
  ['GY5', 42, 120, 68, 112, 36, 8, 4, 26, 84, 24],
];
/** GB/T 825 eye bolts: [thread, eye outer dia, eye inner dia, shank length]. */
const liftingEyeSizes: [number, number, number, number][] = [
  [8, 21.1, 9.1, 16], [10, 25.1, 11.1, 20], [12, 29.1, 13.1, 22], [16, 35.2, 15.2, 28],
  [20, 41.4, 17.4, 35], [24, 49.4, 19.6, 40], [30, 57.7, 25.7, 45], [36, 69, 30, 55],
];
/** GB/T 25854 D-shackles: [WLL, body width, body section, pin dia, inner height, inner width]. */
const shackleSizes: [number, number, number, number, number, number][] = [
  [0.5, 12, 7.9, 6.4, 23.9, 15.5], [1, 16.8, 11.2, 9.7, 35.8, 23.1],
  [2, 20.6, 16, 12.7, 45, 30.2], [3.25, 27, 19, 16, 58.7, 38.1],
  [6.5, 36.6, 25.4, 22.4, 81, 53.1], [8.5, 43, 28.7, 25.4, 93.7, 60.5],
];
/** HG/T 21515 atmospheric manholes: [DN, pipe OD, wall, flange D, bolt circle, bolts, b, b1, H1]. */
const manholeSizes: [string, number, number, number, number, number, number, number, number][] = [
  ['DN400', 426, 6, 515, 480, 16, 14, 10, 150], ['DN450', 480, 6, 570, 535, 20, 14, 10, 160],
  ['DN500', 530, 6, 620, 585, 20, 14, 10, 160], ['DN600', 630, 6, 720, 685, 24, 16, 12, 180],
];
const rhsSizes: [number, number, number][] = [
  [40, 40, 3], [50, 50, 3], [60, 40, 3], [80, 40, 4], [100, 50, 5],
];
const tubeSizes: [number, number][] = [
  [25, 2], [32, 2.5], [42, 3], [50, 4], [60, 4],
];
const socketSizes: [number, number, number, number[]][] = [
  [3, 5.5, 3, [8, 10, 12]], [4, 7, 4, [10, 12, 16]], [5, 8.5, 5, [12, 16, 20]], [6, 10, 6, [16, 20, 25]],
  [8, 13, 8, [20, 25, 30]], [10, 16, 10, [25, 30, 40]], [12, 18, 12, [30, 40, 50]],
];
/** GB/T 70.1 socket head cap screws, extended to M24. */
const gbSocketSizes: [number, number, number, number[]][] = [
  ...socketSizes,
  [16, 24, 16, [40, 50, 60]], [20, 30, 20, [50, 60, 80]], [24, 36, 24, [60, 80, 100]],
];
const keySizes: [number, number, number][] = [
  [3, 3, 20], [4, 4, 25], [5, 5, 32], [6, 6, 40], [8, 7, 50], [10, 8, 63], [12, 8, 70],
];
const bushingSizes: [number, number, number][] = [
  [8, 12, 10], [10, 14, 12], [12, 16, 15], [15, 20, 20], [20, 24, 25], [25, 30, 30],
];
const ringSizes: [number, number, number][] = [
  [10, 1.5, 1], [12, 2, 1], [15, 2, 1], [20, 2.5, 1.2], [25, 2.5, 1.2], [30, 3, 1.5], [35, 3, 1.5], [40, 3.5, 1.75], [50, 4, 2],
];
const springSizes: [number, number, number, number][] = [
  [0.5, 4, 10, 8], [0.8, 5, 15, 8], [1, 6, 20, 9], [1.2, 8, 25, 9], [1.5, 10, 30, 8], [2, 12, 40, 8], [2.5, 16, 50, 7],
];
const bearingSizes: [string, number, number, number][] = [
  ['6000', 10, 26, 8], ['6001', 12, 28, 8], ['6002', 15, 32, 9], ['6003', 17, 35, 10], ['6004', 20, 42, 12], ['6005', 25, 47, 12], ['6006', 30, 55, 13],
  ['6200', 10, 30, 9], ['6201', 12, 32, 10], ['6202', 15, 35, 11], ['6203', 17, 40, 12], ['6204', 20, 47, 14], ['6205', 25, 52, 15], ['6206', 30, 62, 16],
  ['6300', 10, 35, 11], ['6301', 12, 37, 12], ['6302', 15, 42, 13], ['6303', 17, 47, 14], ['6304', 20, 52, 15], ['6305', 25, 62, 17],
];
type PlateFlangeSize = [string, number, number, number, number, number, number, number, number, number];
/** [DN, pipe OD A, bore B, D, K, hole L, bolt count n, plate C, sealing d, raised face f] */
const enPlateFlangeSizes: PlateFlangeSize[] = [
  ['DN15', 21.3, 19, 95, 65, 14, 4, 14, 45, 2], ['DN20', 26.9, 26, 105, 75, 14, 4, 16, 58, 2],
  ['DN25', 33.7, 33, 115, 85, 14, 4, 16, 68, 2], ['DN32', 42.4, 39, 140, 100, 18, 4, 16, 78, 2],
  ['DN40', 48.3, 46, 150, 110, 18, 4, 16, 88, 3], ['DN50', 60.3, 59, 165, 125, 18, 4, 18, 102, 3],
  ['DN65', 76.1, 78, 185, 145, 18, 4, 18, 122, 3], ['DN80', 88.9, 91, 200, 160, 18, 8, 20, 138, 3],
  ['DN100', 114.3, 110, 220, 180, 18, 8, 20, 158, 3], ['DN125', 139.7, 135, 250, 210, 18, 8, 22, 188, 3],
  ['DN150', 168.3, 161, 285, 240, 22, 8, 24, 212, 3], ['DN200', 219.1, 222, 340, 295, 22, 12, 26, 268, 3],
];
const gbPlateFlangeSizes: PlateFlangeSize[] = [
  ['DN15', 21.3, 19, 95, 65, 14, 4, 14, 45, 2], ['DN20', 26.9, 26, 105, 75, 14, 4, 16, 58, 2],
  ['DN25', 33.7, 33, 115, 85, 14, 4, 16, 68, 2], ['DN32', 42.4, 39, 140, 100, 18, 4, 16, 78, 2],
  ['DN40', 48.3, 46, 150, 110, 18, 4, 16, 88, 3], ['DN50', 60.3, 59, 165, 125, 18, 4, 18, 102, 3],
  ['DN65', 76.1, 78, 185, 145, 18, 4, 18, 122, 3], ['DN80', 88.9, 91, 200, 160, 18, 8, 20, 138, 3],
  ['DN100', 114.3, 110, 220, 180, 18, 8, 20, 158, 3], ['DN125', 139.7, 135, 250, 210, 18, 8, 22, 188, 3],
  ['DN150', 168.3, 161, 285, 240, 22, 8, 24, 212, 3], ['DN200', 219.1, 222, 340, 295, 22, 12, 26, 268, 3],
];
const jbPlateFlangeSizes: PlateFlangeSize[] = [
  ['DN15', 21.3, 19, 95, 65, 14, 4, 14, 45, 2], ['DN20', 26.9, 26, 105, 75, 14, 4, 16, 55, 2],
  ['DN25', 33.7, 33, 115, 85, 14, 4, 16, 68, 2], ['DN32', 42.4, 39, 140, 100, 18, 4, 16, 78, 2],
  ['DN40', 48.3, 46, 150, 110, 18, 4, 16, 88, 3], ['DN50', 60.3, 59, 165, 125, 18, 4, 20, 102, 3],
  ['DN65', 76.1, 78, 185, 145, 18, 4, 20, 122, 3], ['DN80', 88.9, 91, 200, 160, 18, 8, 20, 138, 3],
  ['DN100', 114.3, 110, 220, 180, 18, 8, 22, 158, 3], ['DN125', 139.7, 135, 250, 210, 18, 8, 22, 188, 3],
  ['DN150', 168.3, 161, 285, 240, 22, 8, 24, 212, 3], ['DN200', 219.1, 222, 340, 295, 22, 12, 26, 268, 3],
];
const hgPlateFlangeSizes: PlateFlangeSize[] = [
  ['DN15', 21.3, 19, 95, 65, 14, 4, 14, 45, 2], ['DN20', 26.9, 26, 105, 75, 14, 4, 16, 58, 2],
  ['DN25', 33.7, 33, 115, 85, 14, 4, 16, 68, 2], ['DN32', 42.4, 39, 140, 100, 18, 4, 16, 78, 2],
  ['DN40', 48.3, 46, 150, 110, 18, 4, 16, 88, 3], ['DN50', 60.3, 59, 165, 125, 18, 4, 19, 102, 3],
  ['DN65', 76.1, 78, 185, 145, 18, 4, 20, 122, 3], ['DN80', 88.9, 91, 200, 160, 18, 8, 20, 138, 3],
  ['DN100', 114.3, 110, 220, 180, 18, 8, 22, 158, 3], ['DN125', 139.7, 135, 250, 210, 18, 8, 22, 188, 3],
  ['DN150', 168.3, 161, 285, 240, 22, 8, 24, 212, 3], ['DN200', 219.1, 222, 340, 295, 22, 12, 26, 268, 3],
];
const largePlateFlangeSizes: PlateFlangeSize[] = [
  ['DN250', 273, 276, 405, 355, 26, 12, 29, 320, 3], ['DN300', 323.9, 328, 460, 410, 26, 12, 32, 378, 4],
  ['DN350', 355.6, 380, 520, 470, 26, 16, 35, 438, 4], ['DN400', 406.4, 430, 580, 525, 30, 16, 38, 490, 4],
  ['DN450', 457, 485, 640, 585, 30, 20, 42, 550, 4], ['DN500', 508, 534, 715, 650, 33, 20, 46, 610, 4],
  ['DN600', 610, 634, 840, 770, 36, 20, 55, 725, 5], ['DN700', 711, 724, 910, 840, 36, 24, 63, 795, 5],
  ['DN800', 813, 824, 1025, 950, 39, 24, 74, 900, 5], ['DN900', 914, 924, 1125, 1050, 39, 28, 82, 1000, 5],
  ['DN1000', 1016, 1024, 1255, 1170, 42, 28, 90, 1115, 5],
];
const hgLargePlateFlangeSizes: PlateFlangeSize[] = [
  ['DN250', 273, 276, 405, 355, 26, 12, 29, 320, 3], ['DN300', 323.9, 328, 460, 410, 26, 12, 32, 378, 4],
  ['DN350', 355.6, 380, 520, 470, 26, 16, 35, 438, 4], ['DN400', 406.4, 430, 580, 525, 30, 16, 38, 490, 4],
  ['DN450', 457, 485, 640, 585, 30, 20, 42, 550, 4], ['DN500', 508, 534, 715, 650, 33, 20, 46, 610, 4],
  ['DN600', 610, 634, 840, 770, 36, 20, 52, 725, 5],
];
const enLargePlateFlangeSizes: PlateFlangeSize[] = largePlateFlangeSizes.map((row) =>
  row[0] === 'DN600' ? ['DN600', 610, 634, 840, 770, 36, 20, 52, 725, 5] : row,
);
const jbLargePlateFlangeSizes: PlateFlangeSize[] = [
  ['DN250', 273, 276, 405, 355, 26, 12, 29, 320, 3], ['DN300', 325, 328, 460, 410, 26, 12, 32, 370, 4],
  ['DN350', 377, 380, 520, 470, 26, 16, 35, 430, 4], ['DN400', 426, 430, 580, 525, 30, 16, 38, 482, 4],
  ['DN450', 480, 484, 640, 585, 30, 20, 42, 532, 4], ['DN500', 530, 534, 715, 650, 33, 20, 46, 585, 4],
  ['DN600', 630, 634, 840, 770, 36, 20, 55, 685, 5], ['DN700', 720, 724, 910, 840, 36, 24, 63, 800, 5],
  ['DN800', 820, 824, 1025, 950, 39, 24, 74, 905, 5], ['DN900', 920, 924, 1125, 1050, 39, 28, 82, 1005, 5],
  ['DN1000', 1020, 1024, 1255, 1170, 42, 28, 90, 1110, 5],
];
const plateFlangeRows = (sizes: PlateFlangeSize[]) => sizes.map(([designation, A, B, D, K, L, n, C, d, f]) => ({
  designation, params: { A, B, D, K, L, n, C, d, f },
}));
const plateFlangeParams: LibraryParam[] = [
  { key: 'A', label: tr("Pipe outside diameter A"), kind: 'length' },
  { key: 'B', label: tr("Bore B"), kind: 'length' },
  { key: 'D', label: tr("Flange diameter D"), kind: 'length' },
  { key: 'K', label: tr("Bolt circle K"), kind: 'length' },
  { key: 'L', label: tr("Hole diameter L"), kind: 'length' },
  { key: 'n', label: tr("Bolt holes n"), kind: 'count' },
  { key: 'C', label: tr("Plate thickness C"), kind: 'length' },
  { key: 'd', label: tr("Sealing face diameter d"), kind: 'length' },
  { key: 'f', label: tr("Raised face height f1"), kind: 'length' },
];
const pipeSizes: [string, number, number][] = [
  ['DN15', 21.3, 2.8], ['DN20', 26.9, 2.8], ['DN25', 33.7, 3.2], ['DN32', 42.4, 3.2], ['DN40', 48.3, 3.5],
  ['DN50', 60.3, 3.6], ['DN65', 76.1, 3.6], ['DN80', 88.9, 4], ['DN100', 114.3, 4],
];
const ipeSizes: [string, number, number, number, number][] = [
  ['IPE80', 80, 46, 3.8, 5.2], ['IPE100', 100, 55, 4.1, 5.7], ['IPE120', 120, 64, 4.4, 6.3],
  ['IPE160', 160, 82, 5, 7.4], ['IPE200', 200, 100, 5.6, 8.5],
];
const hebSizes: [string, number, number, number, number][] = [
  ['HEB100', 100, 100, 6, 10], ['HEB120', 120, 120, 6.5, 11], ['HEB140', 140, 140, 7, 12],
  ['HEB160', 160, 160, 8, 13], ['HEB200', 200, 200, 9, 15],
];
const unequalAngleSizes: [number, number, number][] = [
  [40, 25, 3], [50, 30, 4], [60, 40, 5], [75, 50, 6], [100, 65, 8],
];
const collarSizes: [number, number, number][] = [
  [10, 20, 10], [12, 22, 10], [15, 25, 12], [20, 32, 14], [25, 40, 16], [30, 45, 16], [40, 60, 20],
];
const gearSizes: [number, number, number, number][] = [
  [1, 20, 15, 8], [1, 30, 15, 10], [1.5, 24, 20, 10], [1.5, 30, 20, 12], [2, 20, 25, 12],
  [2, 30, 25, 15], [2, 40, 25, 15], [2.5, 25, 30, 18], [2.5, 40, 30, 20], [3, 30, 35, 20],
];
const sprocketSizes: [number, number, string, number[]][] = [
  [9.525, 6.35, '06B', [15, 19, 25, 30]],
  [12.7, 7.75, '08B', [15, 19, 25, 30]],
];
const shaftSizes: [number, number, number][] = [
  [10, 40, 1], [12, 50, 1], [16, 60, 1.5], [20, 80, 1.5], [25, 100, 2], [30, 120, 2], [40, 150, 2.5],
];
const elbowSizes: [string, number, number, number][] = [
  ['DN15', 21.3, 2.8, 32], ['DN20', 26.9, 2.8, 40], ['DN25', 33.7, 3.2, 50], ['DN32', 42.4, 3.2, 64],
  ['DN40', 48.3, 3.5, 72], ['DN50', 60.3, 3.6, 90],
];
const couplingSizes: [number, number, number][] = [
  [10, 20, 40], [12, 24, 45], [15, 30, 50], [20, 40, 60], [25, 50, 70], [30, 58, 80], [40, 75, 100],
];
const sealSizes: [number, number, number][] = [
  [20, 10, 7], [25, 12, 7], [30, 15, 7], [35, 17, 7], [40, 20, 8], [45, 25, 8], [50, 30, 8], [55, 32, 8], [60, 35, 8], [65, 40, 10],
];
const rivetSizes: [number, number[]][] = [
  [3, [6, 8, 10, 12]], [4, [8, 10, 12, 16]], [5, [10, 12, 16, 20]], [6, [12, 16, 20, 25]], [8, [16, 20, 25, 30]],
];
const wormSizes: [string, number, number, number, number, number, number, number][] = [
  ['40/1', 1, 1, 40, 20, 30, 12, 10], ['50/1', 1.5, 1, 50, 25, 40, 14, 12],
  ['63/1', 2, 1, 63, 30, 50, 16, 15], ['80/2', 2, 2, 80, 40, 60, 20, 20],
];
const bevelSizes: [number, number, number, number, number][] = [
  [1.5, 20, 20, 6, 10], [2, 20, 20, 8, 12], [2, 25, 25, 10, 15], [2.5, 20, 40, 16, 16], [3, 25, 25, 16, 20],
];
const vbeltSizes: [string, number, number, number, number, number, number][] = [
  ['SPA 80/160', 80, 160, 400, 25, 8, 2], ['SPA 90/180', 90, 180, 450, 25, 8, 2],
  ['SPA 100/200', 100, 200, 500, 25, 8, 2], ['SPB 140/280', 140, 280, 630, 48, 10, 3], ['SPB 180/355', 180, 355, 800, 48, 10, 3],
];
const teeSizes: [string, number, number, number, number][] = [
  ['DN15', 21.3, 2.8, 100, 32], ['DN20', 26.9, 2.8, 100, 38], ['DN25', 33.7, 3.2, 110, 45],
  ['DN32', 42.4, 3.2, 120, 55], ['DN40', 48.3, 3.5, 130, 60], ['DN50', 60.3, 3.6, 150, 75],
];
const rodSizes: [number, number][] = [
  [3, 1000], [4, 1000], [5, 1000], [6, 1000], [8, 1000], [10, 1000], [12, 1000], [16, 1000],
];
const springWasherSizes: [number, number, number][] = [
  [3, 5.5, 0.6], [4, 7, 0.8], [5, 8, 1], [6, 10, 1.2], [8, 13, 1.5], [10, 16, 2], [12, 18, 2.5], [16, 24, 3],
];
const taperPinSizes: [number, number, number][] = [
  [3, 4, 20], [4, 5, 25], [5, 6, 30], [6, 8, 40], [8, 10, 50],
];
const setScrewSizes: [number, number[]][] = [
  [3, [6, 8, 10]], [4, [8, 10, 12]], [5, [10, 12, 16]], [6, [12, 16, 20]], [8, [16, 20, 25]],
];
const gateSizes: [string, number, number, number, number, number, number, number, number, number][] = [
  ['DN15', 21.3, 130, 14, 47.5, 25, 10, 70, 80, 6], ['DN20', 26.9, 150, 16, 52.5, 28, 10, 75, 90, 6],
  ['DN25', 33.7, 160, 16, 57.5, 32, 12, 85, 100, 8], ['DN32', 42.4, 180, 18, 70, 38, 12, 95, 120, 8],
  ['DN40', 48.3, 200, 18, 75, 42, 14, 105, 130, 8], ['DN50', 60.3, 230, 20, 82.5, 50, 16, 120, 150, 10],
];
/** GB/T 12234 PN16 steel gate valves, [DN, bore, face-to-face, flange b, flange radius, body radius, stem dia, stem height, wheel dia, wheel thickness]. */
const gbGateValveSizes: [string, number, number, number, number, number, number, number, number, number][] = [
  ['DN50', 60.3, 180, 20, 82.5, 55, 20, 250, 200, 10], ['DN65', 73.0, 190, 20, 92.5, 62, 22, 280, 220, 10],
  ['DN80', 88.9, 203, 22, 100, 68, 24, 300, 250, 12], ['DN100', 114.3, 229, 24, 110, 75, 28, 350, 280, 12],
  ['DN125', 141.3, 254, 24, 125, 85, 30, 380, 300, 12], ['DN150', 168.3, 267, 26, 142.5, 95, 32, 420, 320, 14],
  ['DN200', 219.1, 292, 30, 170, 115, 36, 480, 360, 14], ['DN250', 273.0, 330, 32, 202.5, 135, 40, 520, 400, 16],
  ['DN300', 323.9, 356, 32, 230, 150, 44, 560, 450, 16],
];
const ballValveSizes: [string, number, number, number, number, number, number, number, number, number, number, number][] = [
  ['DN15', 21.3, 130, 14, 47.5, 25, 30, 10, 70, 150, 20, 6], ['DN20', 26.9, 150, 16, 52.5, 28, 34, 10, 75, 160, 20, 6],
  ['DN25', 33.7, 160, 16, 57.5, 32, 38, 12, 85, 180, 25, 8], ['DN32', 42.4, 180, 18, 70, 38, 45, 12, 95, 200, 25, 8],
  ['DN40', 48.3, 200, 18, 75, 42, 50, 14, 105, 220, 30, 8], ['DN50', 60.3, 230, 20, 82.5, 50, 60, 16, 120, 250, 30, 10],
];
const capSizes: [number, number, number, number][] = [
  [21.3, 2.8, 30, 2.8], [26.9, 2.8, 35, 2.8], [33.7, 3.2, 40, 3.2], [42.4, 3.2, 45, 3.2], [48.3, 3.5, 50, 3.5], [60.3, 3.6, 60, 3.6],
];
const blindFlangeSizes: [string, number, number, number, number, number, number, number][] = [
  ['DN15', 95, 14, 46, 16, 4, 14, 65], ['DN20', 105, 16, 56, 18, 4, 14, 75], ['DN25', 115, 16, 68, 18, 4, 14, 85],
  ['DN32', 140, 16, 78, 18, 4, 18, 100], ['DN40', 150, 16, 88, 18, 4, 18, 110], ['DN50', 165, 18, 102, 20, 4, 18, 125],
];
const reducerSizes: [string, number, number, number, number][] = [
  ['DN20 x DN15', 26.9, 21.3, 2.8, 40], ['DN25 x DN20', 33.7, 26.9, 3.2, 50], ['DN32 x DN25', 42.4, 33.7, 3.2, 55],
  ['DN40 x DN32', 48.3, 42.4, 3.5, 60], ['DN50 x DN40', 60.3, 48.3, 3.6, 70], ['DN65 x DN50', 76.1, 60.3, 3.6, 80],
];
const checkValveSizes: [string, number, number, number, number, number][] = [
  ['DN15', 21.3, 130, 14, 47.5, 25], ['DN20', 26.9, 150, 16, 52.5, 28], ['DN25', 33.7, 160, 16, 57.5, 32],
  ['DN32', 42.4, 180, 18, 70, 38], ['DN40', 48.3, 200, 18, 75, 42], ['DN50', 60.3, 230, 20, 82.5, 50],
];
const butterflySizes: [string, number, number, number, number, number, number, number, number, number, number, number, number][] = [
  ['DN50', 60.3, 60, 16, 82.5, 50, 24, 8, 12, 60, 180, 20, 8], ['DN65', 76.1, 70, 16, 92.5, 62, 30, 10, 14, 70, 200, 20, 8],
  ['DN80', 88.9, 80, 18, 100, 72, 36, 10, 14, 80, 220, 25, 10], ['DN100', 114.3, 90, 18, 110, 90, 46, 10, 18, 90, 250, 25, 10],
  ['DN150', 168.3, 110, 20, 142.5, 130, 68, 12, 22, 110, 320, 30, 12],
];
const gasketSizes: [string, number, number, number][] = [
  ['DN15', 21.3, 45, 2], ['DN20', 26.9, 55, 2], ['DN25', 33.7, 65, 2], ['DN32', 42.4, 78, 2],
  ['DN40', 48.3, 88, 2], ['DN50', 60.3, 102, 2], ['DN65', 76.1, 122, 2], ['DN80', 88.9, 138, 2], ['DN100', 114.3, 158, 2],
];
const flangedBushingSizes: [number, number, number, number, number][] = [
  [8, 12, 20, 10, 3], [10, 14, 24, 12, 3], [12, 16, 28, 15, 4], [15, 20, 32, 20, 4], [20, 24, 38, 25, 5], [25, 30, 45, 30, 5], [30, 35, 52, 35, 6],
];
const discSpringSizes: [number, number, number, number][] = [
  [6.2, 12.5, 0.7, 0.5], [8.2, 16, 0.8, 0.6], [10.2, 20, 1, 0.75], [12.5, 25, 1.2, 0.9],
  [16.3, 31.5, 1.5, 1.15], [20.4, 40, 1.75, 1.4], [25.4, 50, 2, 1.75],
];
const wnFlangeSizes: [string, number, number, number, number, number, number, number, number][] = [
  ['DN15', 21.3, 95, 14, 30, 40, 4, 14, 65], ['DN20', 26.9, 105, 16, 36, 45, 4, 14, 75], ['DN25', 33.7, 115, 16, 44, 50, 4, 14, 85],
  ['DN32', 42.4, 140, 16, 52, 55, 4, 18, 100], ['DN40', 48.3, 150, 16, 62, 60, 4, 18, 110], ['DN50', 60.3, 165, 18, 78, 65, 4, 18, 125],
];
const strainerSizes: [string, number, number, number, number, number, number, number][] = [
  ['DN15', 21.3, 130, 14, 47.5, 25, 20, 70], ['DN20', 26.9, 150, 16, 52.5, 28, 25, 80],
  ['DN25', 33.7, 160, 16, 57.5, 32, 30, 90], ['DN32', 42.4, 180, 18, 70, 38, 35, 100],
  ['DN40', 48.3, 200, 18, 75, 42, 40, 110], ['DN50', 60.3, 230, 20, 82.5, 50, 50, 130],
];
const flangeNutSizes: [number, number, number, number, number][] = [
  [5, 8, 5, 1.6, 11], [6, 10, 6, 2, 13], [8, 13, 8, 2.5, 17], [10, 16, 10, 3, 20], [12, 18, 12, 3.5, 24], [16, 24, 16, 4, 30],
];
const squareNutSizes: [number, number, number][] = [
  [5, 8, 4], [6, 10, 5], [8, 13, 6.5], [10, 16, 8], [12, 18, 10], [16, 24, 13],
];
const roundBarSizes: number[] = [10, 12, 16, 20, 25, 30, 40, 50];
const squareBarSizes: number[] = [10, 12, 16, 20, 25, 30];
const flatBarSizes: [number, number][] = [[20, 5], [25, 5], [30, 6], [40, 8], [50, 10], [60, 10]];
const saddleSizes: [string, number, number, number, number][] = [
  ['DN15', 21.3, 60, 40, 40], ['DN25', 33.7, 80, 50, 50], ['DN50', 60.3, 120, 70, 70],
  ['DN80', 88.9, 160, 90, 90], ['DN100', 114.3, 200, 110, 100],
];
const pipeCouplingSizes: [string, number, number, number][] = [
  ['DN15', 21.3, 2.8, 35], ['DN20', 26.9, 2.8, 40], ['DN25', 33.7, 3.2, 45],
  ['DN32', 42.4, 3.2, 50], ['DN40', 48.3, 3.5, 55], ['DN50', 60.3, 3.6, 60],
];
const pipeNippleSizes: [string, number, number, number][] = [
  ['DN15', 21.3, 2.8, 80], ['DN20', 26.9, 2.8, 90], ['DN25', 33.7, 3.2, 100],
  ['DN32', 42.4, 3.2, 110], ['DN40', 48.3, 3.5, 120], ['DN50', 60.3, 3.6, 150],
];
const eyeBoltSizes: [number, number, number][] = [
  [6, 15, 35], [8, 20, 45], [10, 25, 55], [12, 30, 65], [16, 40, 85], [20, 50, 105],
];
const wingNutSizes: [number, number, number, number][] = [
  [5, 8, 5, 14], [6, 10, 6, 17], [8, 13, 8, 22], [10, 16, 10, 27], [12, 18, 12, 32],
];
const uBoltSizes: [number, number, number][] = [
  [6, 20, 50], [8, 25, 60], [10, 30, 80], [12, 40, 100], [16, 50, 120],
];
const splitPinSizes: [number, number, number][] = [
  [2, 3, 20], [2.5, 4, 25], [3, 5, 32], [4, 6, 40], [5, 8, 50], [6, 10, 63],
];
const largeWasherSizes: [number, number, number][] = [
  [5, 15, 1.2], [6, 18, 1.6], [8, 24, 2], [10, 30, 2.5], [12, 37, 3], [16, 50, 3],
];
const gibKeySizes: [number, number, number][] = [
  [6, 6, 40], [8, 7, 50], [10, 8, 63], [12, 8, 80], [14, 9, 100], [16, 10, 125],
];
const vPulleySizes: [number, number, number, number][] = [
  [90, 40, 2, 24], [100, 50, 3, 28], [125, 50, 3, 28], [160, 60, 4, 32], [200, 70, 4, 40], [250, 80, 5, 50],
];
const boreRingSizes: [number, number, number][] = [
  [20, 4, 1.2], [25, 5, 1.5], [30, 6, 1.5], [35, 6, 1.5], [40, 7, 1.75], [50, 8, 2], [60, 9, 2.5], [70, 10, 2.5],
];
const conicalWasherSizes: [number, number, number, number][] = [
  [6.4, 14, 1.5, 0.55], [8.4, 18, 1.8, 0.7], [10.5, 23, 2, 0.8], [13, 28, 2.5, 1], [16, 34, 3, 1.2], [20, 42, 3.5, 1.5],
];
const keyedShaftSizes: [number, number, number, number, number, number][] = [
  [20, 100, 1.5, 6, 3.5, 40], [25, 120, 2, 8, 4, 50], [30, 140, 2, 8, 4, 56],
  [35, 160, 2.5, 10, 5, 63], [40, 180, 2.5, 12, 5, 70], [50, 200, 3, 14, 5.5, 80],
];
const thrustBearingSizes: [number, number, number, number][] = [
  [20, 35, 10, 5], [25, 42, 11, 5.5], [30, 47, 11, 6], [35, 52, 12, 6.5], [40, 60, 13, 7], [50, 70, 14, 8],
];
const greaseNippleSizes: [number, number, number, number][] = [
  [6, 10, 8, 12], [8, 13, 10, 14], [10, 16, 12, 16],
];
const springPinSizes: [number, number, number][] = [
  [3, 0.6, 12], [4, 0.8, 16], [5, 0.9, 20], [6, 1, 24], [8, 1.2, 30], [10, 1.5, 40],
];
const clevisPinSizes: [number, number, number, number, number][] = [
  [6, 30, 10, 2, 2.5], [8, 40, 13, 2.5, 3], [10, 50, 16, 3, 3.5], [12, 60, 20, 3, 4], [16, 80, 26, 4, 5], [20, 100, 32, 5, 6],
];
const hexBarSizes: number[] = [10, 12, 14, 17, 19, 22, 24, 27, 30];
const squareTubeSizes: [number, number][] = [[20, 2], [25, 2], [30, 2.5], [40, 3], [50, 3], [60, 3.5], [80, 4], [100, 5]];
const flangeBoltSizes: [number, number, number, number, number, number[]][] = [
  [6, 10, 4, 14, 1.5, [16, 20, 25, 30]], [8, 13, 5.3, 18, 1.8, [20, 25, 30, 40]],
  [10, 16, 6.4, 22, 2, [25, 30, 40, 50]], [12, 18, 7.5, 26, 2.2, [30, 40, 50, 60]],
];
const pneumaticCylinderSizes: [number, number, number, number][] = [
  [32, 200, 12, 150], [40, 250, 16, 180], [50, 300, 20, 220], [63, 350, 25, 250], [80, 400, 30, 300],
];
const vRingSizes: [number, number, number][] = [
  [10, 20, 6], [12, 24, 6], [16, 30, 7], [20, 36, 8], [25, 42, 8], [30, 50, 10], [40, 62, 10], [50, 75, 12], [60, 85, 12],
];
const linearBushingSizes: [number, number, number][] = [
  [8, 15, 24], [10, 19, 29], [12, 21, 30], [16, 28, 37], [20, 32, 42], [25, 40, 59], [30, 45, 64],
];
const pushInSizes: [number, number, number, number, number][] = [
  [10, 12, 6, 10, 4], [12, 14, 8, 12, 5], [14, 16, 10, 14, 6], [17, 18, 12, 16, 8],
];
const lockNutSizes: [number, number, number, number, number][] = [
  [5, 8, 5, 6, 1.2], [6, 10, 6, 7.5, 1.5], [8, 13, 8, 10, 1.6], [10, 16, 10, 12, 1.8], [12, 18, 12, 14, 2], [16, 24, 16, 18, 2.5],
];
const flangedBearingSizes: [number, number, number, number, number, number, number][] = [
  [20, 47, 113, 12, 40, 12, 90], [25, 52, 125, 12, 44, 12, 99], [30, 62, 140, 14, 48, 14, 117], [35, 72, 160, 16, 52, 14, 130], [40, 80, 175, 16, 56, 16, 144],
];
const rackSizes: [number, number, number][] = [
  [1, 20, 10], [1.5, 20, 15], [2, 20, 20], [2.5, 20, 25], [3, 20, 30], [2, 30, 20],
];
const capNutSizes: [number, number, number][] = [
  [5, 8, 8], [6, 10, 10], [8, 13, 12], [10, 16, 14], [12, 18, 16], [16, 24, 20],
];
const syncbeltSizes: [string, number, number, number, number, number, number][] = [
  ['T5 20/40', 5, 20, 40, 200, 16, 2], ['T5 30/60', 5, 30, 60, 300, 16, 2],
  ['T10 20/40', 10, 20, 40, 400, 25, 3], ['T10 30/60', 10, 30, 60, 500, 25, 3], ['T10 40/80', 10, 40, 80, 600, 25, 3],
];

export const LIBRARY_FAMILIES: LibraryFamily[] = [
  {
    id: 'iso-4014', category: tr("Fasteners"), standard: 'ISO 4014', name: tr("Hex Bolt"),
    description: tr("Hexagon head bolt with a plain shank, full sizes M3–M12."),
    params: [
      { key: 'd', label: tr("Nominal diameter"), kind: 'length' },
      { key: 'L', label: tr("Length"), kind: 'length' },
      { key: 's', label: tr("Width across flats"), kind: 'length' },
      { key: 'k', label: tr("Head height"), kind: 'length' },
    ],
    rows: boltSizes.flatMap(([d, s, k, lengths]) => lengths.map((L) => ({
      designation: `M${d} × ${L}`,
      params: { d, L, s, k },
    }))),
    make: makeHexBolt,
  },
  {
    id: 'iso-4032', category: tr("Fasteners"), standard: 'ISO 4032', name: tr("Hex Nut"),
    description: tr("Hexagon nut with a through hole, M3–M12."),
    params: [
      { key: 'd', label: tr("Nominal diameter"), kind: 'length' },
      { key: 's', label: tr("Width across flats"), kind: 'length' },
      { key: 'm', label: tr("Nut height"), kind: 'length' },
    ],
    rows: nutSizes.map(([d, s, m]) => ({ designation: `M${d}`, params: { d, s, m } })),
    make: makeHexNut,
  },
  {
    id: 'iso-7089', category: tr("Fasteners"), standard: 'ISO 7089', name: tr("Plain Washer"),
    description: tr("Flat washer, normal series, M3–M12."),
    params: [
      { key: 'd1', label: tr("Inner diameter"), kind: 'length' },
      { key: 'd2', label: tr("Outer diameter"), kind: 'length' },
      { key: 't', label: tr("Thickness"), kind: 'length' },
    ],
    rows: washerSizes.map(([nominal, d1, d2, t]) => ({ designation: `M${nominal}`, params: { d1, d2, t } })),
    make: makePlainWasher,
  },
  {
    id: 'iso-2338', category: tr("Pins"), standard: 'ISO 2338', name: tr("Dowel Pin"),
    description: tr("Hardened parallel dowel pin, diameters 3–10 mm."),
    params: [
      { key: 'd', label: tr("Nominal diameter"), kind: 'length' },
      { key: 'L', label: tr("Length"), kind: 'length' },
    ],
    rows: pinSizes.flatMap(([d, lengths]) => lengths.map((L) => ({ designation: `Ø${d} × ${L}`, params: { d, L } }))),
    make: makeDowelPin,
  },
  {
    id: 'iso-3601', category: tr("Seals"), standard: 'ISO 3601', name: tr("O-Ring"),
    description: tr("NBR O-ring by inner diameter and cord diameter."),
    params: [
      { key: 'd1', label: tr("Inner diameter"), kind: 'length' },
      { key: 'd2', label: tr("Cord diameter"), kind: 'length' },
    ],
    rows: oringSizes.map(([d1, d2]) => ({ designation: `${d1} × ${d2}`, params: { d1, d2 } })),
    make: makeOring,
  },
  {
    id: 'en-equal-angle', category: tr("Profiles"), standard: 'EN 10056', name: tr("Equal Angle"),
    description: tr("Hot-rolled equal-leg angle steel, 1 m bars."),
    params: [
      { key: 'a', label: tr("Leg width"), kind: 'length' },
      { key: 't', label: tr("Leg thickness"), kind: 'length' },
      { key: 'L', label: tr("Bar length"), kind: 'length' },
    ],
    rows: angleSizes.map(([a, t]) => ({ designation: `L ${a} × ${t} × 1000`, params: { a, t, L: 1000 } })),
    make: makeEqualAngle,
  },
  {
    id: 'en-channel', category: tr("Profiles"), standard: 'DIN 1026', name: tr("Channel"),
    description: tr("U-channel steel, 1 m bars."),
    params: [
      { key: 'h', label: tr("Height"), kind: 'length' },
      { key: 'b', label: tr("Flange width"), kind: 'length' },
      { key: 'tw', label: tr("Web thickness"), kind: 'length' },
      { key: 'tf', label: tr("Flange thickness"), kind: 'length' },
      { key: 'L', label: tr("Bar length"), kind: 'length' },
    ],
    rows: channelSizes.map(([h, b, tw, tf]) => ({ designation: `${h} × ${b} × ${tw} × 1000`, params: { h, b, tw, tf, L: 1000 } })),
    make: makeChannel,
  },
  {
    id: 'en-rhs', category: tr("Profiles"), standard: 'EN 10219', name: tr("Rectangular Tube"),
    description: tr("Cold-formed rectangular hollow section, 1 m bars."),
    params: [
      { key: 'h', label: tr("Height"), kind: 'length' },
      { key: 'b', label: tr("Width"), kind: 'length' },
      { key: 't', label: tr("Wall thickness"), kind: 'length' },
      { key: 'L', label: tr("Bar length"), kind: 'length' },
    ],
    rows: rhsSizes.map(([h, b, t]) => ({ designation: `${h} × ${b} × ${t} × 1000`, params: { h, b, t, L: 1000 } })),
    make: makeRectTube,
  },
  {
    id: 'en-tube', category: tr("Profiles"), standard: 'EN 10219', name: tr("Round Tube"),
    description: tr("Cold-formed circular hollow section, 1 m bars."),
    params: [
      { key: 'D', label: tr("Outer diameter"), kind: 'length' },
      { key: 't', label: tr("Wall thickness"), kind: 'length' },
      { key: 'L', label: tr("Bar length"), kind: 'length' },
    ],
    rows: tubeSizes.map(([D, t]) => ({ designation: `Ø${D} × ${t} × 1000`, params: { D, t, L: 1000 } })),
    make: makeRoundTube,
  },
  {
    id: 'iso-4762', category: tr("Fasteners"), standard: 'ISO 4762', name: tr("Socket Head Cap Screw"),
    description: tr("Hexagon socket head cap screw, M3–M12."),
    params: [
      { key: 'd', label: tr("Nominal diameter"), kind: 'length' },
      { key: 'L', label: tr("Length"), kind: 'length' },
      { key: 'dk', label: tr("Head diameter"), kind: 'length' },
      { key: 'k', label: tr("Head height"), kind: 'length' },
    ],
    rows: socketSizes.flatMap(([d, dk, k, lengths]) => lengths.map((L) => ({ designation: `M${d} × ${L}`, params: { d, L, dk, k } }))),
    make: makeSocketScrew,
  },
  {
    id: 'din-6885', category: tr("Keys & Rings"), standard: 'DIN 6885', name: tr("Parallel Key"),
    description: tr("Parallel key, form B, widths 3–12 mm."),
    params: [
      { key: 'b', label: tr("Width"), kind: 'length' },
      { key: 'h', label: tr("Height"), kind: 'length' },
      { key: 'L', label: tr("Length"), kind: 'length' },
    ],
    rows: keySizes.map(([b, h, L]) => ({ designation: `${b} × ${h} × ${L}`, params: { b, h, L } })),
    make: makeParallelKey,
  },
  {
    id: 'iso-4379', category: tr("Bearings"), standard: 'ISO 4379', name: tr("Sleeve Bushing"),
    description: tr("Plain sleeve bearing, metric bore 8–25 mm."),
    params: [
      { key: 'd', label: tr("Bore diameter"), kind: 'length' },
      { key: 'D', label: tr("Outer diameter"), kind: 'length' },
      { key: 'L', label: tr("Length"), kind: 'length' },
    ],
    rows: bushingSizes.map(([d, D, L]) => ({ designation: `${d} × ${D} × ${L}`, params: { d, D, L } })),
    make: makeBushing,
  },
  {
    id: 'din-471', category: tr("Keys & Rings"), standard: 'DIN 471', name: tr("Retaining Ring"),
    description: tr("Shaft retaining ring, split with a narrow wedge, 10–50 mm shafts."),
    params: [
      { key: 'd', label: tr("Shaft diameter"), kind: 'length' },
      { key: 'b', label: tr("Radial width"), kind: 'length' },
      { key: 's', label: tr("Thickness"), kind: 'length' },
    ],
    rows: ringSizes.map(([d, b, s]) => ({ designation: `Ø${d}`, params: { d, b, s } })),
    make: makeRetainingRing,
  },
  {
    id: 'gb-5782', category: tr("Fasteners"), standard: 'GB/T 5782', name: tr("Hex Bolt (GB)"),
    description: tr("Chinese standard hexagon head bolt, M3–M24."),
    params: [
      { key: 'd', label: tr("Nominal diameter"), kind: 'length' },
      { key: 'L', label: tr("Length"), kind: 'length' },
      { key: 's', label: tr("Width across flats"), kind: 'length' },
      { key: 'k', label: tr("Head height"), kind: 'length' },
    ],
    rows: gbBoltSizes.flatMap(([d, s, k, lengths]) => lengths.map((L) => ({ designation: `M${d} × ${L}`, params: { d, L, s, k } }))),
    make: makeHexBolt,
  },
  {
    id: 'gb-6170', category: tr("Fasteners"), standard: 'GB/T 6170', name: tr("Hex Nut (GB)"),
    description: tr("Chinese standard hexagon nut, M3–M24."),
    params: [
      { key: 'd', label: tr("Nominal diameter"), kind: 'length' },
      { key: 's', label: tr("Width across flats"), kind: 'length' },
      { key: 'm', label: tr("Nut height"), kind: 'length' },
    ],
    rows: gbNutSizes.map(([d, s, m]) => ({ designation: `M${d}`, params: { d, s, m } })),
    make: makeHexNut,
  },
  {
    id: 'gb-97-1', category: tr("Fasteners"), standard: 'GB/T 97.1', name: tr("Plain Washer (GB)"),
    description: tr("Chinese standard flat washer, M3–M24."),
    params: [
      { key: 'd1', label: tr("Inner diameter"), kind: 'length' },
      { key: 'd2', label: tr("Outer diameter"), kind: 'length' },
      { key: 't', label: tr("Thickness"), kind: 'length' },
    ],
    rows: gbWasherSizes.map(([nominal, d1, d2, t]) => ({ designation: `M${nominal}`, params: { d1, d2, t } })),
    make: makePlainWasher,
  },
  {
    id: 'din-933', category: tr("Fasteners"), standard: 'DIN 933', name: tr("Hex Bolt (DIN)"),
    description: tr("DIN hexagon head bolt, fully threaded look, M3–M12."),
    params: [
      { key: 'd', label: tr("Nominal diameter"), kind: 'length' },
      { key: 'L', label: tr("Length"), kind: 'length' },
      { key: 's', label: tr("Width across flats"), kind: 'length' },
      { key: 'k', label: tr("Head height"), kind: 'length' },
    ],
    rows: boltSizes.flatMap(([d, s, k, lengths]) => lengths.map((L) => ({ designation: `M${d} × ${L}`, params: { d, L, s, k } }))),
    make: makeHexBolt,
  },
  {
    id: 'din-934', category: tr("Fasteners"), standard: 'DIN 934', name: tr("Hex Nut (DIN)"),
    description: tr("DIN hexagon nut, M3–M12."),
    params: [
      { key: 'd', label: tr("Nominal diameter"), kind: 'length' },
      { key: 's', label: tr("Width across flats"), kind: 'length' },
      { key: 'm', label: tr("Nut height"), kind: 'length' },
    ],
    rows: nutSizes.map(([d, s, m]) => ({ designation: `M${d}`, params: { d, s, m } })),
    make: makeHexNut,
  },
  {
    id: 'din-125', category: tr("Fasteners"), standard: 'DIN 125', name: tr("Plain Washer (DIN)"),
    description: tr("DIN flat washer, M3–M12."),
    params: [
      { key: 'd1', label: tr("Inner diameter"), kind: 'length' },
      { key: 'd2', label: tr("Outer diameter"), kind: 'length' },
      { key: 't', label: tr("Thickness"), kind: 'length' },
    ],
    rows: washerSizes.map(([nominal, d1, d2, t]) => ({ designation: `M${nominal}`, params: { d1, d2, t } })),
    make: makePlainWasher,
  },
  {
    id: 'iso-10243', category: tr("Springs"), standard: 'ISO 10243', name: tr("Compression Spring"),
    description: tr("Helical compression spring, wire 0.5–2.5 mm, free length 10–50 mm."),
    params: [
      { key: 'd', label: tr("Wire diameter"), kind: 'length' },
      { key: 'Dm', label: tr("Mean diameter"), kind: 'length' },
      { key: 'L', label: tr("Free length"), kind: 'length' },
      { key: 'n', label: tr("Turns"), kind: 'count' },
    ],
    rows: springSizes.map(([d, Dm, L, n]) => ({ designation: `Ø${d} × ${Dm} × ${L}`, params: { d, Dm, L, n } })),
    make: makeSpring,
  },
  {
    id: 'iso-15-bearing', category: tr("Bearings"), standard: 'ISO 15', name: tr("Deep Groove Ball Bearing"),
    description: tr("Single-row deep groove ball bearing, 6000/6200/6300 series, two rings and balls."),
    params: [
      { key: 'd', label: tr("Bore diameter"), kind: 'length' },
      { key: 'D', label: tr("Outer diameter"), kind: 'length' },
      { key: 'B', label: tr("Width"), kind: 'length' },
    ],
    rows: bearingSizes.map(([designation, d, D, B]) => ({ designation, params: { d, D, B } })),
    make: makeBallBearing,
  },
  {
    id: 'en-1092-flange', category: tr("Pipe Fittings"), standard: 'EN 1092-1', name: tr("Plate Flange (Type 01)"),
    description: tr("PN16 RF slip-on plate flange DN15–DN1000 with through bore, bolt holes and raised sealing face."),
    params: plateFlangeParams,
    rows: plateFlangeRows([...enPlateFlangeSizes, ...enLargePlateFlangeSizes]),
    make: makePlateFlange,
  },
  {
    id: 'gb-9124-1-flange', category: tr("Pipe Fittings"), standard: 'GB/T 9124.1-2019', name: tr("GB Plate Flange (PL RF)"),
    description: tr("PN16 RF plate flange DN15–DN1000, series II bore; GB/T 9119-2010 dimensions, current GB/T 9124.1 standard."),
    params: plateFlangeParams,
    rows: plateFlangeRows([...gbPlateFlangeSizes, ...largePlateFlangeSizes]),
    make: makePlateFlange,
  },
  {
    id: 'jb-81-flange', category: tr("Pipe Fittings"), standard: 'JB/T 81-2015', name: tr("JB Plate Flange (Series 1)"),
    description: tr("PN16 RF plate flange DN15–DN1000, series 1 dimensions to JB/T 81-2015."),
    params: plateFlangeParams,
    rows: plateFlangeRows([...jbPlateFlangeSizes, ...jbLargePlateFlangeSizes]),
    make: makePlateFlange,
  },
  {
    id: 'hg-20593-flange', category: tr("Pipe Fittings"), standard: 'HG/T 20593-2009', name: tr("HG Plate Flange (PL RF)"),
    description: tr("PN16 RF plate flange DN15–DN600 to the HG/T 20592/20593 PN-series steel pipe flange standard."),
    params: plateFlangeParams,
    rows: plateFlangeRows([...hgPlateFlangeSizes, ...hgLargePlateFlangeSizes]),
    make: makePlateFlange,
  },
  {
    id: 'en-10216-pipe', category: tr("Pipe Fittings"), standard: 'EN 10216-1', name: tr("Steel Pipe"),
    description: tr("Seamless steel pipe, DN15–DN100, 1 m lengths."),
    params: [
      { key: 'd', label: tr("Outer diameter"), kind: 'length' },
      { key: 't', label: tr("Wall thickness"), kind: 'length' },
      { key: 'L', label: tr("Length"), kind: 'length' },
    ],
    rows: pipeSizes.map(([designation, d, t]) => ({ designation, params: { d, t, L: 1000 } })),
    make: makePipeSegment,
  },
  {
    id: 'en-ipe', category: tr("Profiles"), standard: 'EN 10365', name: tr("I-Beam IPE"),
    description: tr("Parallel flange I-beam IPE80–IPE200, 1 m bars."),
    params: [
      { key: 'h', label: tr("Height"), kind: 'length' },
      { key: 'b', label: tr("Flange width"), kind: 'length' },
      { key: 'tw', label: tr("Web thickness"), kind: 'length' },
      { key: 'tf', label: tr("Flange thickness"), kind: 'length' },
      { key: 'L', label: tr("Bar length"), kind: 'length' },
    ],
    rows: ipeSizes.map(([designation, h, b, tw, tf]) => ({ designation, params: { h, b, tw, tf, L: 1000 } })),
    make: makeIBeam,
  },
  {
    id: 'en-heb', category: tr("Profiles"), standard: 'EN 10365', name: tr("H-Beam HEB"),
    description: tr("Wide flange H-beam HEB100–HEB200, 1 m bars."),
    params: [
      { key: 'h', label: tr("Height"), kind: 'length' },
      { key: 'b', label: tr("Flange width"), kind: 'length' },
      { key: 'tw', label: tr("Web thickness"), kind: 'length' },
      { key: 'tf', label: tr("Flange thickness"), kind: 'length' },
      { key: 'L', label: tr("Bar length"), kind: 'length' },
    ],
    rows: hebSizes.map(([designation, h, b, tw, tf]) => ({ designation, params: { h, b, tw, tf, L: 1000 } })),
    make: makeHBeam,
  },
  {
    id: 'en-unequal-angle', category: tr("Profiles"), standard: 'EN 10056', name: tr("Unequal Angle"),
    description: tr("Hot-rolled unequal-leg angle steel, 1 m bars."),
    params: [
      { key: 'a', label: tr("Long leg"), kind: 'length' },
      { key: 'b', label: tr("Short leg"), kind: 'length' },
      { key: 't', label: tr("Leg thickness"), kind: 'length' },
      { key: 'L', label: tr("Bar length"), kind: 'length' },
    ],
    rows: unequalAngleSizes.map(([a, b, t]) => ({ designation: `L ${a} × ${b} × ${t}`, params: { a, b, t, L: 1000 } })),
    make: makeUnequalAngle,
  },
  {
    id: 'din-705-collar', category: tr("Shaft Parts"), standard: 'DIN 705', name: tr("Shaft Collar"),
    description: tr("Set-screw shaft collar, bore 10–40 mm."),
    params: [
      { key: 'd', label: tr("Bore diameter"), kind: 'length' },
      { key: 'D', label: tr("Outer diameter"), kind: 'length' },
      { key: 'B', label: tr("Width"), kind: 'length' },
    ],
    rows: collarSizes.map(([d, D, B]) => ({ designation: `Ø${d}`, params: { d, D, B } })),
    make: makeShaftCollar,
  },
  {
    id: 'iso-54-gear', category: tr("Power Transmission"), standard: 'ISO 54', name: tr("Spur Gear"),
    description: tr("Standard spur gear, modules 1–3 and 20–40 teeth."),
    params: [
      { key: 'm', label: tr("Module"), kind: 'length' },
      { key: 'z', label: tr("Teeth"), kind: 'count' },
      { key: 'b', label: tr("Face width"), kind: 'length' },
      { key: 'd', label: tr("Bore diameter"), kind: 'length' },
    ],
    rows: gearSizes.map(([m, z, b, d]) => ({ designation: `m${m} z${z}`, params: { m, z, b, d } })),
    make: makeSpurGear,
  },
  {
    id: 'iso-606-sprocket', category: tr("Power Transmission"), standard: 'ISO 606', name: tr("Chain Sprocket"),
    description: tr("Roller chain sprocket, 06B and 08B, 15–30 teeth."),
    params: [
      { key: 'pitch', label: tr("Chain pitch"), kind: 'length' },
      { key: 'z', label: tr("Teeth"), kind: 'count' },
      { key: 'roller', label: tr("Roller diameter"), kind: 'length' },
      { key: 'b', label: tr("Tooth width"), kind: 'length' },
      { key: 'd', label: tr("Bore diameter"), kind: 'length' },
    ],
    rows: sprocketSizes.flatMap(([pitch, roller, code, teeth]) => teeth.map((z) => ({
      designation: `${code} z${z}`, params: { pitch, z, roller, b: pitch < 12 ? 5.3 : 7.2, d: z < 20 ? 10 : z < 25 ? 12 : 15 },
    }))),
    make: makeSprocket,
  },
  {
    id: 'iso-775-shaft', category: tr("Shaft Parts"), standard: 'ISO 775', name: tr("Stepped Shaft"),
    description: tr("Plain cylindrical shaft segment with end chamfers, 10–40 mm."),
    params: [
      { key: 'd', label: tr("Diameter"), kind: 'length' },
      { key: 'L', label: tr("Length"), kind: 'length' },
      { key: 'chamfer', label: tr("End chamfer"), kind: 'length' },
    ],
    rows: shaftSizes.map(([d, L, chamfer]) => ({ designation: `Ø${d} × ${L}`, params: { d, L, chamfer } })),
    make: makeSteppedShaft,
  },
  {
    id: 'en-10253-elbow', category: tr("Pipe Fittings"), standard: 'EN 10253-1', name: tr("Pipe Elbow 90°"),
    description: tr("Long-radius 90° butt-weld elbow, DN15–DN50."),
    params: [
      { key: 'd', label: tr("Outer diameter"), kind: 'length' },
      { key: 't', label: tr("Wall thickness"), kind: 'length' },
      { key: 'R', label: tr("Bend radius"), kind: 'length' },
    ],
    rows: elbowSizes.map(([designation, d, t, R]) => ({ designation, params: { d, t, R } })),
    make: makePipeElbow,
  },
  {
    id: 'din-808-coupling', category: tr("Power Transmission"), standard: 'DIN 808', name: tr("Rigid Coupling"),
    description: tr("Rigid shaft coupling sleeve, bore 10–40 mm."),
    params: [
      { key: 'd', label: tr("Bore diameter"), kind: 'length' },
      { key: 'D', label: tr("Outer diameter"), kind: 'length' },
      { key: 'L', label: tr("Length"), kind: 'length' },
    ],
    rows: couplingSizes.map(([d, D, L]) => ({ designation: `Ø${d} × ${L}`, params: { d, D, L } })),
    make: makeCouplingSleeve,
  },
  {
    id: 'iso-6194-seal', category: tr("Seals"), standard: 'ISO 6194', name: tr("Rotary Shaft Seal"),
    description: tr("Cased rotary shaft oil seal, 10–40 mm shafts."),
    params: [
      { key: 'D', label: tr("Outer diameter"), kind: 'length' },
      { key: 'd', label: tr("Shaft diameter"), kind: 'length' },
      { key: 'b', label: tr("Width"), kind: 'length' },
    ],
    rows: sealSizes.map(([D, d, b]) => ({ designation: `${d} × ${D} × ${b}`, params: { D, d, b } })),
    make: makeOilSeal,
  },
  {
    id: 'iso-8670-rivet', category: tr("Fasteners"), standard: 'ISO 8670', name: tr("Round Head Rivet"),
    description: tr("Solid round-head rivet, diameters 3–8 mm."),
    params: [
      { key: 'd', label: tr("Nominal diameter"), kind: 'length' },
      { key: 'L', label: tr("Length"), kind: 'length' },
    ],
    rows: rivetSizes.flatMap(([d, lengths]) => lengths.map((L) => ({ designation: `Ø${d} × ${L}`, params: { d, L } }))),
    make: makeRivet,
  },
  {
    id: 'din-3975-worm', category: tr("Power Transmission"), standard: 'DIN 3975', name: tr("Worm Gear Pair"),
    description: tr("Worm and worm wheel pair, modules 1–2, ratios 40–80."),
    params: [
      { key: 'm', label: tr("Module"), kind: 'length' },
      { key: 'starts', label: tr("Worm starts"), kind: 'count' },
      { key: 'z', label: tr("Wheel teeth"), kind: 'count' },
      { key: 'dw', label: tr("Worm diameter"), kind: 'length' },
      { key: 'lw', label: tr("Worm length"), kind: 'length' },
      { key: 'b', label: tr("Wheel width"), kind: 'length' },
      { key: 'd', label: tr("Bore diameter"), kind: 'length' },
    ],
    rows: wormSizes.map(([designation, m, starts, z, dw, lw, b, d]) => ({ designation, params: { m, starts, z, dw, lw, b, d } })),
    make: makeWormGear,
  },
  {
    id: 'din-3960-bevel', category: tr("Power Transmission"), standard: 'DIN 3960', name: tr("Bevel Gear"),
    description: tr("Straight bevel gear, modules 1.5–3, 20–25 teeth."),
    params: [
      { key: 'm', label: tr("Module"), kind: 'length' },
      { key: 'z', label: tr("Teeth"), kind: 'count' },
      { key: 'z2', label: tr("Mate teeth"), kind: 'count' },
      { key: 'b', label: tr("Face width"), kind: 'length' },
      { key: 'd', label: tr("Bore diameter"), kind: 'length' },
    ],
    rows: bevelSizes.map(([m, z, z2, b, d]) => ({ designation: `m${m} z${z}/${z2}`, params: { m, z, z2, b, d } })),
    make: makeBevelGear,
  },
  {
    id: 'din-2211-vbelt', category: tr("Power Transmission"), standard: 'DIN 2211', name: tr("V-Belt Drive"),
    description: tr("Two-sheave V-belt drive, SPA/SPB pulleys 80–355 mm."),
    params: [
      { key: 'p1', label: tr("Driver pulley"), kind: 'length' },
      { key: 'p2', label: tr("Driven pulley"), kind: 'length' },
      { key: 'c', label: tr("Center distance"), kind: 'length' },
      { key: 'bw', label: tr("Belt width"), kind: 'length' },
      { key: 'bt', label: tr("Belt thickness"), kind: 'length' },
      { key: 'n', label: tr("Grooves"), kind: 'count' },
    ],
    rows: vbeltSizes.map(([designation, p1, p2, c, bw, bt, n]) => ({ designation, params: { p1, p2, c, bw, bt, n } })),
    make: makeVBeltDrive,
  },
  {
    id: 'iso-13050-syncbelt', category: tr("Power Transmission"), standard: 'ISO 13050', name: tr("Synchronous Belt Drive"),
    description: tr("Two-pulley synchronous belt drive, T5/T10, 20–80 teeth."),
    params: [
      { key: 'pitch', label: tr("Tooth pitch"), kind: 'length' },
      { key: 'p1', label: tr("Driver pulley"), kind: 'count' },
      { key: 'p2', label: tr("Driven pulley"), kind: 'count' },
      { key: 'c', label: tr("Center distance"), kind: 'length' },
      { key: 'bw', label: tr("Belt width"), kind: 'length' },
      { key: 'bt', label: tr("Belt thickness"), kind: 'length' },
    ],
    rows: syncbeltSizes.map(([designation, pitch, p1, p2, c, bw, bt]) => ({ designation, params: { pitch, p1, p2, c, bw, bt } })),
    make: makeSyncBeltDrive,
  },
  {
    id: 'en-10253-tee', category: tr('Pipe Fittings'), standard: 'EN 10253-1', name: tr('Pipe Tee'),
    description: tr('Equal tee, DN15-DN50, main run and branch with the same bore.'),
    params: [
      { key: 'd', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'L', label: tr('Run length'), kind: 'length' },
      { key: 'B', label: tr('Branch length'), kind: 'length' },
    ],
    rows: teeSizes.map(([designation, d, t, L, B]) => ({ designation, params: { d, t, L, B } })),
    make: makePipeTee,
  },
  {
    id: 'din-976-rod', category: tr('Fasteners'), standard: 'DIN 976', name: tr('Threaded Rod'),
    description: tr('Threaded rod, M3-M16, 1 m lengths.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: rodSizes.map(([d, L]) => ({ designation: 'M' + d, params: { d, L } })),
    make: makeThreadedRod,
  },
  {
    id: 'din-127-spring-washer', category: tr('Fasteners'), standard: 'DIN 127', name: tr('Spring Washer'),
    description: tr('Split spring washer, M3-M16.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'D', label: tr('Outer diameter'), kind: 'length' },
      { key: 's', label: tr('Thickness'), kind: 'length' },
    ],
    rows: springWasherSizes.map(([d, D, s]) => ({ designation: 'M' + d, params: { d, D, s } })),
    make: makeSpringWasher,
  },
  {
    id: 'iso-2339-taper-pin', category: tr('Pins'), standard: 'ISO 2339', name: tr('Taper Pin'),
    description: tr('Taper pin, diameters 3-8 mm.'),
    params: [
      { key: 'd1', label: tr('Small diameter'), kind: 'length' },
      { key: 'd2', label: tr('Large diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: taperPinSizes.map(([d1, d2, L]) => ({ designation: `Ø${d1}–${d2} × ${L}`, params: { d1, d2, L } })),
    make: makeTaperPin,
  },
  {
    id: 'iso-4026-set-screw', category: tr('Fasteners'), standard: 'ISO 4026', name: tr('Set Screw'),
    description: tr('Hex socket set screw, M3-M8.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: setScrewSizes.flatMap(([d, lengths]) => lengths.map((L) => ({ designation: 'M' + d + ' x ' + L, params: { d, L } }))),
    make: makeSetScrew,
  },
  {
    id: 'en-1171-gate-valve', category: tr('Valves'), standard: 'EN 1171', name: tr('Gate Valve'),
    description: tr('Flanged rising-stem gate valve with handwheel, DN15-DN50.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'L', label: tr('Face to face'), kind: 'length' },
      { key: 'b', label: tr('Flange thickness'), kind: 'length' },
      { key: 'rF', label: tr('Flange radius'), kind: 'length' },
      { key: 'rB', label: tr('Body radius'), kind: 'length' },
      { key: 'stemD', label: tr('Stem diameter'), kind: 'length' },
      { key: 'stemH', label: tr('Stem height'), kind: 'length' },
      { key: 'wheelD', label: tr('Handwheel diameter'), kind: 'length' },
      { key: 'wheelT', label: tr('Handwheel thickness'), kind: 'length' },
    ],
    rows: gateSizes.map(([designation, d, L, b, rF, rB, stemD, stemH, wheelD, wheelT]) => ({ designation, params: { d, L, b, rF, rB, stemD, stemH, wheelD, wheelT } })),
    make: makeGateValve,
  },
  {
    id: 'en-1983-ball-valve', category: tr('Valves'), standard: 'EN 1983', name: tr('Ball Valve'),
    description: tr('Flanged ball valve with spherical ball, stem and lever handle, DN15-DN50.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'L', label: tr('Face to face'), kind: 'length' },
      { key: 'b', label: tr('Flange thickness'), kind: 'length' },
      { key: 'rF', label: tr('Flange radius'), kind: 'length' },
      { key: 'rB', label: tr('Body radius'), kind: 'length' },
      { key: 'rS', label: tr('Ball radius'), kind: 'length' },
      { key: 'stemD', label: tr('Stem diameter'), kind: 'length' },
      { key: 'stemH', label: tr('Stem height'), kind: 'length' },
      { key: 'handleL', label: tr('Handle length'), kind: 'length' },
      { key: 'handleW', label: tr('Handle width'), kind: 'length' },
      { key: 'handleT', label: tr('Handle thickness'), kind: 'length' },
    ],
    rows: ballValveSizes.map(([designation, d, L, b, rF, rB, rS, stemD, stemH, handleL, handleW, handleT]) => ({ designation, params: { d, L, b, rF, rB, rS, stemD, stemH, handleL, handleW, handleT } })),
    make: makeBallValve,
  },
  {
    id: 'en-10253-cap', category: tr('Pipe Fittings'), standard: 'EN 10253-4', name: tr('Pipe Cap'),
    description: tr('Welded pipe cap, DN15-DN50.'),
    params: [
      { key: 'D', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'L', label: tr('Sleeve length'), kind: 'length' },
      { key: 'capT', label: tr('Cap thickness'), kind: 'length' },
    ],
    rows: capSizes.map(([D, t, L, capT]) => ({ designation: 'DN' + Math.round(D), params: { D, t, L, capT } })),
    make: makePipeCap,
  },
  {
    id: 'en-1092-blind', category: tr('Pipe Fittings'), standard: 'EN 1092-1', name: tr('Blind Flange'),
    description: tr('Blind plate flange with a raised hub, DN15-DN50.'),
    params: [
      { key: 'D', label: tr('Flange diameter'), kind: 'length' },
      { key: 'b', label: tr('Plate thickness'), kind: 'length' },
      { key: 'd2', label: tr('Hub diameter'), kind: 'length' },
      { key: 'h2', label: tr('Hub height'), kind: 'length' },
      { key: 'n', label: tr('Bolt holes'), kind: 'count' },
      { key: 'dh', label: tr('Hole diameter'), kind: 'length' },
      { key: 'bc', label: tr('Bolt circle'), kind: 'length' },
    ],
    rows: blindFlangeSizes.map(([designation, D, b, d2, h2, n, dh, bc]) => ({ designation, params: { D, b, d2, h2, n, dh, bc } })),
    make: makeBlindFlange,
  },
  {
    id: 'en-10253-reducer', category: tr('Pipe Fittings'), standard: 'EN 10253-2', name: tr('Concentric Reducer'),
    description: tr('Concentric reducer, DN65 to DN15 sizes.'),
    params: [
      { key: 'd1', label: tr('Large end diameter'), kind: 'length' },
      { key: 'd2', label: tr('Small end diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: reducerSizes.map(([designation, d1, d2, t, L]) => ({ designation, params: { d1, d2, t, L } })),
    make: makeReducer,
  },
  {
    id: 'en-12334-check-valve', category: tr('Valves'), standard: 'EN 12334', name: tr('Swing Check Valve'),
    description: tr('Flanged swing check valve with domed cover, DN15-DN50.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'L', label: tr('Face to face'), kind: 'length' },
      { key: 'b', label: tr('Flange thickness'), kind: 'length' },
      { key: 'rF', label: tr('Flange radius'), kind: 'length' },
      { key: 'rB', label: tr('Body radius'), kind: 'length' },
    ],
    rows: checkValveSizes.map(([designation, d, L, b, rF, rB]) => ({ designation, params: { d, L, b, rF, rB } })),
    make: makeCheckValve,
  },
  {
    id: 'en-593-butterfly', category: tr('Valves'), standard: 'EN 593', name: tr('Butterfly Valve'),
    description: tr('Wafer butterfly valve with disc, stem and lever, DN50-DN150.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'L', label: tr('Face to face'), kind: 'length' },
      { key: 'b', label: tr('Flange thickness'), kind: 'length' },
      { key: 'rF', label: tr('Flange radius'), kind: 'length' },
      { key: 'rB', label: tr('Body radius'), kind: 'length' },
      { key: 'rD', label: tr('Disc radius'), kind: 'length' },
      { key: 'discT', label: tr('Disc thickness'), kind: 'length' },
      { key: 'stemD', label: tr('Stem diameter'), kind: 'length' },
      { key: 'stemH', label: tr('Stem height'), kind: 'length' },
      { key: 'handleL', label: tr('Handle length'), kind: 'length' },
      { key: 'handleW', label: tr('Handle width'), kind: 'length' },
      { key: 'handleT', label: tr('Handle thickness'), kind: 'length' },
    ],
    rows: butterflySizes.map(([designation, d, L, b, rF, rB, rD, discT, stemD, stemH, handleL, handleW, handleT]) => ({ designation, params: { d, L, b, rF, rB, rD, discT, stemD, stemH, handleL, handleW, handleT } })),
    make: makeButterflyValve,
  },
  {
    id: 'en-1514-gasket', category: tr('Seals'), standard: 'EN 1514-1', name: tr('Flange Gasket'),
    description: tr('Ring gasket for flanged joints, DN15-DN100.'),
    params: [
      { key: 'd1', label: tr('Inner diameter'), kind: 'length' },
      { key: 'd2', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Thickness'), kind: 'length' },
    ],
    rows: gasketSizes.map(([designation, d1, d2, t]) => ({ designation, params: { d1, d2, t } })),
    make: makeGasket,
  },
  {
    id: 'iso-4379-flanged-bushing', category: tr('Bearings'), standard: 'ISO 4379', name: tr('Flanged Bushing'),
    description: tr('Flanged sleeve bearing, bore 8-30 mm.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'D', label: tr('Outer diameter'), kind: 'length' },
      { key: 'Df', label: tr('Flange diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
      { key: 'b', label: tr('Flange thickness'), kind: 'length' },
    ],
    rows: flangedBushingSizes.map(([d, D, Df, L, b]) => ({ designation: `Ø${d} × ${D}`, params: { d, D, Df, L, b } })),
    make: makeFlangedBushing,
  },
  {
    id: 'din-2093-disc-spring', category: tr('Springs'), standard: 'DIN 2093', name: tr('Disc Spring'),
    description: tr('Conical disc spring (Belleville washer), 6.2-25.4 mm bores.'),
    params: [
      { key: 'd', label: tr('Inner diameter'), kind: 'length' },
      { key: 'D', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Thickness'), kind: 'length' },
      { key: 'h', label: tr('Dish height'), kind: 'length' },
    ],
    rows: discSpringSizes.map(([d, D, t, h]) => ({ designation: `Ø${d} × ${D}`, params: { d, D, t, h } })),
    make: makeDiscSpring,
  },
  {
    id: 'en-13709-strainer', category: tr('Pipe Fittings'), standard: 'EN 13709', name: tr('Y-Strainer'),
    description: tr('Flanged Y-strainer with vertical screen housing, DN15-DN50.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'L', label: tr('Face to face'), kind: 'length' },
      { key: 'b', label: tr('Flange thickness'), kind: 'length' },
      { key: 'rF', label: tr('Flange radius'), kind: 'length' },
      { key: 'rB', label: tr('Body radius'), kind: 'length' },
      { key: 'branchD', label: tr('Branch diameter'), kind: 'length' },
      { key: 'branchL', label: tr('Branch length'), kind: 'length' },
    ],
    rows: strainerSizes.map(([designation, d, L, b, rF, rB, branchD, branchL]) => ({ designation, params: { d, L, b, rF, rB, branchD, branchL } })),
    make: makeStrainer,
  },
  {
    id: 'en-1092-wn-flange', category: tr('Pipe Fittings'), standard: 'EN 1092-1', name: tr('Weld Neck Flange'),
    description: tr('Weld neck flange with a long hub, DN15-DN50.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'D', label: tr('Flange diameter'), kind: 'length' },
      { key: 'b', label: tr('Plate thickness'), kind: 'length' },
      { key: 'd2', label: tr('Hub diameter'), kind: 'length' },
      { key: 'h2', label: tr('Hub height'), kind: 'length' },
      { key: 'n', label: tr('Bolt holes'), kind: 'count' },
      { key: 'dh', label: tr('Hole diameter'), kind: 'length' },
      { key: 'bc', label: tr('Bolt circle'), kind: 'length' },
    ],
    rows: wnFlangeSizes.map(([designation, d, D, b, d2, h2, n, dh, bc]) => ({ designation, params: { d, D, b, d2, h2, n, dh, bc } })),
    make: makePipeFlange,
  },
  {
    id: 'din-6923-flange-nut', category: tr('Fasteners'), standard: 'DIN 6923', name: tr('Hex Flange Nut'),
    description: tr('Hex nut with an integrated flange, M5-M16.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 's', label: tr('Width across flats'), kind: 'length' },
      { key: 'm', label: tr('Nut height'), kind: 'length' },
      { key: 'fh', label: tr('Flange thickness'), kind: 'length' },
      { key: 'fd', label: tr('Flange diameter'), kind: 'length' },
    ],
    rows: flangeNutSizes.map(([d, s, m, fh, fd]) => ({ designation: 'M' + d, params: { d, s, m, fh, fd } })),
    make: makeFlangeNut,
  },
  {
    id: 'din-557-square-nut', category: tr('Fasteners'), standard: 'DIN 557', name: tr('Square Nut'),
    description: tr('Square nut, M5-M16.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 's', label: tr('Width across flats'), kind: 'length' },
      { key: 'm', label: tr('Nut height'), kind: 'length' },
    ],
    rows: squareNutSizes.map(([d, s, m]) => ({ designation: 'M' + d, params: { d, s, m } })),
    make: makeSquareNut,
  },
  {
    id: 'din-1013-round-bar', category: tr('Profiles'), standard: 'DIN 1013', name: tr('Round Bar'),
    description: tr('Round steel bar, 10-50 mm, 1 m lengths.'),
    params: [
      { key: 'd', label: tr('Diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: roundBarSizes.map((d) => ({ designation: 'Ø' + d + ' × 1000', params: { d, L: 1000 } })),
    make: makeRoundBar,
  },
  {
    id: 'din-1015-square-bar', category: tr('Profiles'), standard: 'DIN 1015', name: tr('Square Bar'),
    description: tr('Square steel bar, 10-30 mm, 1 m lengths.'),
    params: [
      { key: 's', label: tr('Side'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: squareBarSizes.map((s) => ({ designation: s + ' × 1000', params: { s, L: 1000 } })),
    make: makeSquareBar,
  },
  {
    id: 'din-1017-flat-bar', category: tr('Profiles'), standard: 'DIN 1017', name: tr('Flat Bar'),
    description: tr('Flat steel bar, 20x5 to 60x10, 1 m lengths.'),
    params: [
      { key: 'w', label: tr('Width'), kind: 'length' },
      { key: 't', label: tr('Thickness'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: flatBarSizes.map(([w, t]) => ({ designation: w + ' × ' + t, params: { w, t, L: 1000 } })),
    make: makeFlatBar,
  },
  {
    id: 'gb-70-1', category: tr('Fasteners'), standard: 'GB/T 70.1', name: tr('Socket Head Cap Screw (GB)'),
    description: tr('Hexagon socket head cap screw (GB), M3-M24.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
      { key: 'dk', label: tr('Head diameter'), kind: 'length' },
      { key: 'k', label: tr('Head height'), kind: 'length' },
    ],
    rows: gbSocketSizes.flatMap(([d, dk, k, lengths]) => lengths.map((L) => ({ designation: 'M' + d + ' × ' + L, params: { d, L, dk, k } }))),
    make: makeSocketScrew,
  },
  {
    id: 'gb-5783', category: tr('Fasteners'), standard: 'GB/T 5783', name: tr('Hex Bolt (GB 5783)'),
    description: tr('Full-thread hexagon head bolt (GB), M3-M24.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
      { key: 's', label: tr('Width across flats'), kind: 'length' },
      { key: 'k', label: tr('Head height'), kind: 'length' },
    ],
    rows: gbBoltSizes.flatMap(([d, s, k, lengths]) => lengths.map((L) => ({ designation: 'M' + d + ' × ' + L, params: { d, L, s, k } }))),
    make: makeHexBolt,
  },
  {
    id: 'gb-6172-1', category: tr('Fasteners'), standard: 'GB/T 6172.1', name: tr('Hex Flange Nut (GB)'),
    description: tr('Hexagon flange nut (GB), M5-M16.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 's', label: tr('Width across flats'), kind: 'length' },
      { key: 'm', label: tr('Nut height'), kind: 'length' },
      { key: 'fh', label: tr('Flange thickness'), kind: 'length' },
      { key: 'fd', label: tr('Flange diameter'), kind: 'length' },
    ],
    rows: flangeNutSizes.map(([d, s, m, fh, fd]) => ({ designation: 'M' + d, params: { d, s, m, fh, fd } })),
    make: makeFlangeNut,
  },
  {
    id: 'gb-119-1', category: tr('Pins'), standard: 'GB/T 119.1', name: tr('Dowel Pin (GB)'),
    description: tr('Hardened parallel dowel pin (GB), diameters 3-20 mm.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: gbPinSizes.flatMap(([d, lengths]) => lengths.map((L) => ({ designation: 'Ø' + d + ' × ' + L, params: { d, L } }))),
    make: makeDowelPin,
  },
  {
    id: 'gb-276-bearing', category: tr('Bearings'), standard: 'GB/T 276-2013', name: tr('Deep Groove Ball Bearing (GB)'),
    description: tr('GB/T 276-2013 single-row deep groove ball bearing, 6000/6200/6300 series.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'D', label: tr('Outer diameter'), kind: 'length' },
      { key: 'B', label: tr('Width'), kind: 'length' },
    ],
    rows: bearingSizes.map(([designation, d, D, B]) => ({ designation, params: { d, D, B } })),
    make: makeBallBearing,
  },
  {
    id: 'gb-3452-1-oring', category: tr('Seals'), standard: 'GB/T 3452.1-2005', name: tr('O-Ring (GB)'),
    description: tr('GB/T 3452.1-2005 metric O-ring, NBR, inner diameter 10-50 mm, cord 2-3.5 mm.'),
    params: [
      { key: 'd1', label: tr('Inner diameter'), kind: 'length' },
      { key: 'd2', label: tr('Cord diameter'), kind: 'length' },
    ],
    rows: oringSizes.map(([d1, d2]) => ({ designation: `${d1} × ${d2}`, params: { d1, d2 } })),
    make: makeOring,
  },
  {
    id: 'gb-1096-key', category: tr('Keys & Rings'), standard: 'GB/T 1096-2003', name: tr('Parallel Key (GB)'),
    description: tr('GB/T 1096-2003 ordinary parallel key, widths 3-12 mm.'),
    params: [
      { key: 'b', label: tr('Width'), kind: 'length' },
      { key: 'h', label: tr('Height'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: keySizes.map(([b, h, L]) => ({ designation: `${b} × ${h} × ${L}`, params: { b, h, L } })),
    make: makeParallelKey,
  },
  {
    id: 'gb-8163-pipe', category: tr('Pipe Fittings'), standard: 'GB/T 8163-2018', name: tr('Seamless Steel Pipe (GB)'),
    description: tr('GB/T 8163-2018 seamless steel pipe for fluid service, OD 25-325 mm, 1 m lengths.'),
    params: [
      { key: 'd', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: gbPipeSizes.map(([d, t]) => ({ designation: `${d} × ${t} × 1000`, params: { d, t, L: 1000 } })),
    make: makePipeSegment,
  },
  {
    id: 'gb-706-angle', category: tr('Profiles'), standard: 'GB/T 706-2016', name: tr('Equal Angle (GB)'),
    description: tr('GB/T 706-2016 hot-rolled equal-leg angle, 1 m bars.'),
    params: [
      { key: 'a', label: tr('Leg width'), kind: 'length' },
      { key: 't', label: tr('Leg thickness'), kind: 'length' },
      { key: 'L', label: tr('Bar length'), kind: 'length' },
    ],
    rows: gbAngleSizes.map(([a, t]) => ({ designation: `L ${a} × ${t} × 1000`, params: { a, t, L: 1000 } })),
    make: makeEqualAngle,
  },
  {
    id: 'gb-706-channel', category: tr('Profiles'), standard: 'GB/T 706-2016', name: tr('Channel (GB)'),
    description: tr('GB/T 706-2016 hot-rolled channel, 1 m bars.'),
    params: [
      { key: 'h', label: tr('Height'), kind: 'length' },
      { key: 'b', label: tr('Leg width'), kind: 'length' },
      { key: 'tw', label: tr('Web thickness'), kind: 'length' },
      { key: 'tf', label: tr('Flange thickness'), kind: 'length' },
      { key: 'L', label: tr('Bar length'), kind: 'length' },
    ],
    rows: gbChannelSizes.map(([h, b, tw, tf]) => ({ designation: `[${h} × ${b} × ${tw} × 1000`, params: { h, b, tw, tf, L: 1000 } })),
    make: makeChannel,
  },
  {
    id: 'gb-706-ibeam', category: tr('Profiles'), standard: 'GB/T 706-2016', name: tr('I-Beam (GB)'),
    description: tr('GB/T 706-2016 hot-rolled I-beam, 1 m bars.'),
    params: [
      { key: 'h', label: tr('Height'), kind: 'length' },
      { key: 'b', label: tr('Leg width'), kind: 'length' },
      { key: 'tw', label: tr('Web thickness'), kind: 'length' },
      { key: 'tf', label: tr('Flange thickness'), kind: 'length' },
      { key: 'L', label: tr('Bar length'), kind: 'length' },
    ],
    rows: gbIBeamSizes.map(([h, b, tw, tf]) => ({ designation: `I${h} × ${b} × ${tw} × 1000`, params: { h, b, tw, tf, L: 1000 } })),
    make: makeIBeam,
  },
  {
    id: 'gb-12459-elbow90', category: tr('Pipe Fittings'), standard: 'GB/T 12459-2025', name: tr('Pipe Elbow 90° (GB)'),
    description: tr('GB/T 12459-2025 long-radius 90° butt-weld elbow, Series I, DN15-DN300.'),
    params: [
      { key: 'd', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'A', label: tr('Center to end'), kind: 'length' },
      { key: 'angle', label: tr('Bend angle'), kind: 'angle' },
    ],
    rows: gbElbow90Sizes.map(([designation, d, t, A]) => ({ designation, params: { d, t, A, angle: 90 } })),
    make: makePipeElbow,
  },
  {
    id: 'gb-12459-elbow45', category: tr('Pipe Fittings'), standard: 'GB/T 12459-2025', name: tr('Pipe Elbow 45° (GB)'),
    description: tr('GB/T 12459-2025 long-radius 45° butt-weld elbow, Series I, DN15-DN300.'),
    params: [
      { key: 'd', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'B', label: tr('45° center to end'), kind: 'length' },
      { key: 'angle', label: tr('Bend angle'), kind: 'angle' },
    ],
    rows: gbElbow45Sizes.map(([designation, d, t, A, B]) => ({ designation: designation + ' 45', params: { d, t, R: A, B, angle: 45 } })),
    make: makePipeElbow,
  },
  {
    id: 'gb-12459-tee', category: tr('Pipe Fittings'), standard: 'GB/T 12459-2025', name: tr('Equal Tee (GB)'),
    description: tr('GB/T 12459-2025 equal tee, Series I, DN15-DN300.'),
    params: [
      { key: 'd', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'C', label: tr('Run center to end'), kind: 'length' },
      { key: 'M', label: tr('Branch center to end'), kind: 'length' },
    ],
    rows: gbTeeSizes.map(([designation, d, t, C, M]) => ({ designation, params: { d, t, C, M } })),
    make: makePipeTee,
  },
  {
    id: 'gb-12459-reducer', category: tr('Pipe Fittings'), standard: 'GB/T 12459-2025', name: tr('Concentric Reducer (GB)'),
    description: tr('GB/T 12459-2025 concentric reducer, Series I, DN20 × DN15 to DN300 × DN250.'),
    params: [
      { key: 'd1', label: tr('Large end diameter'), kind: 'length' },
      { key: 'd2', label: tr('Small end diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: gbReducerSizes.map(([designation, d1, d2, t, L]) => ({ designation, params: { d1, d2, t, L } })),
    make: makeReducer,
  },
  {
    id: 'gb-897-stud', category: tr('Fasteners'), standard: 'GB/T 897', name: tr('Double-End Stud (GB 897)'),
    description: tr('Double-end stud with b = 1d thread length, M6-M20.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
      { key: 'b', label: tr('Thread length'), kind: 'length' },
    ],
    rows: gbStudLengths.flatMap(([d, lengths]) => lengths.map((L) => ({ designation: `M${d} × ${L}`, params: { d, L, b: d } }))),
    make: makeStud,
  },
  {
    id: 'gb-898-stud', category: tr('Fasteners'), standard: 'GB/T 898', name: tr('Double-End Stud (GB 898)'),
    description: tr('Double-end stud with b = 1.25d thread length, M6-M20.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
      { key: 'b', label: tr('Thread length'), kind: 'length' },
    ],
    rows: gbStudLengths.flatMap(([d, lengths]) => lengths.map((L) => ({ designation: `M${d} × ${L}`, params: { d, L, b: d * 1.25 } }))),
    make: makeStud,
  },
  {
    id: 'gb-899-stud', category: tr('Fasteners'), standard: 'GB/T 899', name: tr('Double-End Stud (GB 899)'),
    description: tr('Double-end stud with b = 1.5d thread length, M6-M20.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
      { key: 'b', label: tr('Thread length'), kind: 'length' },
    ],
    rows: gbStudLengths.flatMap(([d, lengths]) => lengths.map((L) => ({ designation: `M${d} × ${L}`, params: { d, L, b: d * 1.5 } }))),
    make: makeStud,
  },
  {
    id: 'gb-70-2-button', category: tr('Fasteners'), standard: 'GB/T 70.2', name: tr('Button Head Socket Screw (GB)'),
    description: tr('Button head hexagon socket screw, M3-M16.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
      { key: 'dk', label: tr('Head diameter'), kind: 'length' },
      { key: 'k', label: tr('Head height'), kind: 'length' },
    ],
    rows: gbButtonScrewSizes.flatMap(([d, dk, k, lengths]) => lengths.map((L) => ({ designation: `M${d} × ${L}`, params: { d, L, dk, k } }))),
    make: makeDomedScrew,
  },
  {
    id: 'gb-70-3-countersunk', category: tr('Fasteners'), standard: 'GB/T 70.3', name: tr('Countersunk Socket Screw (GB)'),
    description: tr('Countersunk hexagon socket screw, M3-M16.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
      { key: 'dk', label: tr('Head diameter'), kind: 'length' },
      { key: 'k', label: tr('Head height'), kind: 'length' },
    ],
    rows: gbCountersunkScrewSizes.flatMap(([d, dk, k, lengths]) => lengths.map((L) => ({ designation: `M${d} × ${L}`, params: { d, L, dk, k } }))),
    make: makeCountersunkScrew,
  },
  {
    id: 'gb-818-pan', category: tr('Fasteners'), standard: 'GB/T 818', name: tr('Cross Recessed Pan Head Screw (GB)'),
    description: tr('Cross recessed pan head screw, M3-M16.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
      { key: 'dk', label: tr('Head diameter'), kind: 'length' },
      { key: 'k', label: tr('Head height'), kind: 'length' },
    ],
    rows: gbPanScrewSizes.flatMap(([d, dk, k, lengths]) => lengths.map((L) => ({ designation: `M${d} × ${L}`, params: { d, L, dk, k } }))),
    make: makeDomedScrew,
  },
  {
    id: 'gb-819-1-countersunk', category: tr('Fasteners'), standard: 'GB/T 819.1', name: tr('Cross Recessed Countersunk Screw (GB)'),
    description: tr('Cross recessed countersunk head screw, M3-M16.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
      { key: 'dk', label: tr('Head diameter'), kind: 'length' },
      { key: 'k', label: tr('Head height'), kind: 'length' },
    ],
    rows: gbCountersunkScrewSizes.flatMap(([d, dk, k, lengths]) => lengths.map((L) => ({ designation: `M${d} × ${L}`, params: { d, L, dk, k } }))),
    make: makeCountersunkScrew,
  },
  {
    id: 'gb-117-taper-pin', category: tr('Pins'), standard: 'GB/T 117', name: tr('Taper Pin (GB)'),
    description: tr('Taper pin 1:50, diameters 3-8 mm.'),
    params: [
      { key: 'd1', label: tr('Large end diameter'), kind: 'length' },
      { key: 'd2', label: tr('Small end diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: taperPinSizes.map(([d1, d2, L]) => ({ designation: `Ø${d1} × ${L}`, params: { d1, d2, L } })),
    make: makeTaperPin,
  },
  {
    id: 'gb-91-split-pin', category: tr('Pins'), standard: 'GB/T 91', name: tr('Split Pin (GB)'),
    description: tr('Split cotter pin, wire diameters 2-6 mm.'),
    params: [
      { key: 'd', label: tr('Wire diameter'), kind: 'length' },
      { key: 'R', label: tr('Bend radius'), kind: 'length' },
      { key: 'L', label: tr('Leg length'), kind: 'length' },
    ],
    rows: splitPinSizes.map(([d, R, L]) => ({ designation: `Ø${d} × ${L}`, params: { d, R, L } })),
    make: makeSplitPin,
  },
  {
    id: 'gb-879-1-spring-pin', category: tr('Pins'), standard: 'GB/T 879.1', name: tr('Spring Pin (GB)'),
    description: tr('Heavy-duty spring pin, diameters 3-10 mm.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: springPinSizes.map(([d, t, L]) => ({ designation: `Ø${d} × ${L}`, params: { d, t, L } })),
    make: makeSpringPin,
  },
  {
    id: 'gb-867-rivet', category: tr('Fasteners'), standard: 'GB/T 867', name: tr('Round Head Rivet (GB)'),
    description: tr('Solid round-head rivet, diameters 3-8 mm.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: rivetSizes.flatMap(([d, lengths]) => lengths.map((L) => ({ designation: `Ø${d} × ${L}`, params: { d, L } }))),
    make: makeRivet,
  },
  {
    id: 'gb-894-1-ext-ring', category: tr('Keys & Rings'), standard: 'GB/T 894.1', name: tr('External Retaining Ring (GB)'),
    description: tr('Shaft external retaining ring for 10-50 mm shafts.'),
    params: [
      { key: 'd', label: tr('Shaft diameter'), kind: 'length' },
      { key: 'b', label: tr('Radial width'), kind: 'length' },
      { key: 's', label: tr('Thickness'), kind: 'length' },
    ],
    rows: ringSizes.map(([d, b, s]) => ({ designation: `Ø${d}`, params: { d, b, s } })),
    make: makeRetainingRing,
  },
  {
    id: 'gb-893-1-int-ring', category: tr('Keys & Rings'), standard: 'GB/T 893.1', name: tr('Internal Retaining Ring (GB)'),
    description: tr('Bore internal retaining ring for 10-50 mm bores.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'b', label: tr('Radial width'), kind: 'length' },
      { key: 's', label: tr('Thickness'), kind: 'length' },
    ],
    rows: ringSizes.map(([d, b, s]) => ({ designation: `Ø${d}`, params: { d, b, s } })),
    make: makeInternalRetainingRing,
  },
  {
    id: 'gb-1099-1-half-key', category: tr('Keys & Rings'), standard: 'GB/T 1099.1', name: tr('Half-Round Key (GB)'),
    description: tr('Half-round key, widths 4-12 mm.'),
    params: [
      { key: 'b', label: tr('Width'), kind: 'length' },
      { key: 'h', label: tr('Height'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: gbHalfKeySizes.map(([b, h, L]) => ({ designation: `${b} × ${h} × ${L}`, params: { b, h, L } })),
    make: makeHalfKey,
  },
  {
    id: 'gb-1239-2-compression-spring', category: tr('Springs'), standard: 'GB/T 1239.2', name: tr('Compression Spring (GB)'),
    description: tr('Cold-coiled helical compression spring, wire 0.5-2.5 mm.'),
    params: [
      { key: 'd', label: tr('Wire diameter'), kind: 'length' },
      { key: 'Dm', label: tr('Mean diameter'), kind: 'length' },
      { key: 'L', label: tr('Free length'), kind: 'length' },
      { key: 'n', label: tr('Active coils'), kind: 'count' },
    ],
    rows: springSizes.map(([d, Dm, L, n]) => ({ designation: `Ø${d} × ${Dm} × ${L}`, params: { d, Dm, L, n } })),
    make: makeSpring,
  },
  {
    id: 'gb-13871-1-oil-seal', category: tr('Seals'), standard: 'GB/T 13871.1', name: tr('Rotary Shaft Lip Seal (GB)'),
    description: tr('Rotary shaft lip seal, 10-40 mm shafts.'),
    params: [
      { key: 'd', label: tr('Shaft diameter'), kind: 'length' },
      { key: 'D', label: tr('Outer diameter'), kind: 'length' },
      { key: 'b', label: tr('Width'), kind: 'length' },
    ],
    rows: sealSizes.map(([D, d, b]) => ({ designation: `${d} × ${D} × ${b}`, params: { d, D, b } })),
    make: makeOilSeal,
  },
  {
    id: 'gb-9126-1-gasket', category: tr('Seals'), standard: 'GB/T 9126.1', name: tr('Non-metallic Flat Gasket (GB)'),
    description: tr('Non-metallic flat gasket for PN16 flanges, DN15-DN100.'),
    params: [
      { key: 'd1', label: tr('Inner diameter'), kind: 'length' },
      { key: 'd2', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Thickness'), kind: 'length' },
    ],
    rows: gasketSizes.map(([designation, d1, d2, t]) => ({ designation, params: { d1, d2, t } })),
    make: makeGasket,
  },
  {
    id: 'jb-7273-handwheel', category: tr('Operation Parts'), standard: 'JB/T 7273.3', name: tr('Handwheel'),
    description: tr('Web-type handwheel with four lightening holes, 80-200 mm diameter.'),
    params: [
      { key: 'D', label: tr('Wheel diameter'), kind: 'length' },
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'B', label: tr('Rim width'), kind: 'length' },
      { key: 't', label: tr('Web thickness'), kind: 'length' },
      { key: 'H', label: tr('Hub height'), kind: 'length' },
      { key: 'dHub', label: tr('Hub diameter'), kind: 'length' },
      { key: 'holeD', label: tr('Hole diameter'), kind: 'length' },
    ],
    rows: gbHandwheelSizes.map(([D, d, B, t, H, dHub, holeD]) => ({ designation: `Ø${D}`, params: { D, d, B, t, H, dHub, holeD } })),
    make: makeHandwheel,
  },
  {
    id: 'en-13480-pipe-saddle', category: tr('Supports'), standard: 'EN 13480', name: tr('Pipe Saddle'),
    description: tr('Pipe saddle support with a half-round seat, DN15-DN100.'),
    params: [
      { key: 'd', label: tr('Pipe diameter'), kind: 'length' },
      { key: 'W', label: tr('Width'), kind: 'length' },
      { key: 'H', label: tr('Height'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: saddleSizes.map(([designation, d, W, H, L]) => ({ designation, params: { d, W, H, L } })),
    make: makePipeSaddle,
  },
  {
    id: 'en-10253-elbow45', category: tr('Pipe Fittings'), standard: 'EN 10253-1', name: tr('Pipe Elbow 45°'),
    description: tr('Long-radius 45° butt-weld elbow, DN15-DN50.'),
    params: [
      { key: 'd', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'R', label: tr('Bend radius'), kind: 'length' },
      { key: 'angle', label: tr('Bend angle'), kind: 'angle' },
    ],
    rows: elbowSizes.map(([designation, d, t, R]) => ({ designation: designation + ' 45', params: { d, t, R, angle: 45 } })),
    make: makePipeElbow,
  },
  {
    id: 'en-10253-return-bend', category: tr('Pipe Fittings'), standard: 'EN 10253-1', name: tr('Return Bend 180°'),
    description: tr('180° return bend, DN15-DN50.'),
    params: [
      { key: 'd', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'R', label: tr('Bend radius'), kind: 'length' },
      { key: 'angle', label: tr('Bend angle'), kind: 'angle' },
    ],
    rows: elbowSizes.map(([designation, d, t, R]) => ({ designation: designation + ' 180', params: { d, t, R: R * 0.75, angle: 180 } })),
    make: makePipeElbow,
  },
  {
    id: 'en-10241-coupling', category: tr('Pipe Fittings'), standard: 'EN 10241', name: tr('Pipe Coupling'),
    description: tr('Threaded pipe coupling socket, DN15-DN50.'),
    params: [
      { key: 'd', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: pipeCouplingSizes.map(([designation, d, t, L]) => ({ designation, params: { d, t, L } })),
    make: makePipeSegment,
  },
  {
    id: 'en-10241-nipple', category: tr('Pipe Fittings'), standard: 'EN 10241', name: tr('Pipe Nipple'),
    description: tr('Threaded pipe nipple, DN15-DN50.'),
    params: [
      { key: 'd', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: pipeNippleSizes.map(([designation, d, t, L]) => ({ designation, params: { d, t, L } })),
    make: makePipeSegment,
  },
  {
    id: 'din-444-eye-bolt', category: tr('Fasteners'), standard: 'DIN 444', name: tr('Eye Bolt'),
    description: tr('Forged eye bolt with a torus eye and threaded shank, M6-M20.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'R', label: tr('Eye radius'), kind: 'length' },
      { key: 'L', label: tr('Shank length'), kind: 'length' },
    ],
    rows: eyeBoltSizes.map(([d, R, L]) => ({ designation: 'M' + d, params: { d, R, L } })),
    make: makeEyeBolt,
  },
  {
    id: 'din-315-wing-nut', category: tr('Fasteners'), standard: 'DIN 315', name: tr('Wing Nut'),
    description: tr('Wing nut with two hand wings, M5-M12.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 's', label: tr('Width across flats'), kind: 'length' },
      { key: 'm', label: tr('Nut height'), kind: 'length' },
      { key: 'w', label: tr('Wing length'), kind: 'length' },
    ],
    rows: wingNutSizes.map(([d, s, m, w]) => ({ designation: 'M' + d, params: { d, s, m, w } })),
    make: makeWingNut,
  },
  {
    id: 'din-3570-u-bolt', category: tr('Supports'), standard: 'DIN 3570', name: tr('U-Bolt'),
    description: tr('U-bolt for pipe clamps, M6-M16.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'R', label: tr('Bend radius'), kind: 'length' },
      { key: 'L', label: tr('Leg length'), kind: 'length' },
    ],
    rows: uBoltSizes.map(([d, R, L]) => ({ designation: 'M' + d, params: { d, R, L } })),
    make: makeUBolt,
  },
  {
    id: 'iso-1234-split-pin', category: tr('Pins'), standard: 'ISO 1234', name: tr('Split Pin'),
    description: tr('Split cotter pin formed as a U, diameters 2-6 mm.'),
    params: [
      { key: 'd', label: tr('Wire diameter'), kind: 'length' },
      { key: 'R', label: tr('Bend radius'), kind: 'length' },
      { key: 'L', label: tr('Leg length'), kind: 'length' },
    ],
    rows: splitPinSizes.map(([d, R, L]) => ({ designation: 'Ø' + d + ' × ' + L, params: { d, R, L } })),
    make: makeUBolt,
  },
  {
    id: 'din-9021-large-washer', category: tr('Fasteners'), standard: 'DIN 9021', name: tr('Large Plain Washer (DIN)'),
    description: tr('Large outside diameter plain washer, M5-M16.'),
    params: [
      { key: 'd1', label: tr('Inner diameter'), kind: 'length' },
      { key: 'd2', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Thickness'), kind: 'length' },
    ],
    rows: largeWasherSizes.map(([d1, d2, t]) => ({ designation: 'M' + d1, params: { d1, d2, t } })),
    make: makePlainWasher,
  },
  {
    id: 'iso-7093-large-washer', category: tr('Fasteners'), standard: 'ISO 7093', name: tr('Large Plain Washer'),
    description: tr('Large series plain washer, M5-M16.'),
    params: [
      { key: 'd1', label: tr('Inner diameter'), kind: 'length' },
      { key: 'd2', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Thickness'), kind: 'length' },
    ],
    rows: largeWasherSizes.map(([d1, d2, t]) => ({ designation: 'M' + d1, params: { d1, d2, t } })),
    make: makePlainWasher,
  },
  {
    id: 'din-6887-gib-key', category: tr('Keys & Rings'), standard: 'DIN 6887', name: tr('Gib Head Key'),
    description: tr('Taper key with a gib head, 6x6 to 16x10 mm.'),
    params: [
      { key: 'b', label: tr('Width'), kind: 'length' },
      { key: 'h', label: tr('Height'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: gibKeySizes.map(([b, h, L]) => ({ designation: b + ' × ' + h + ' × ' + L, params: { b, h, L } })),
    make: makeGibHeadKey,
  },
  {
    id: 'iso-4183-v-pulley', category: tr('Power Transmission'), standard: 'ISO 4183', name: tr('V-Belt Pulley'),
    description: tr('Single V-belt pulley with 2-5 grooves, 90-250 mm pitch diameter.'),
    params: [
      { key: 'pd', label: tr('Pitch diameter'), kind: 'length' },
      { key: 'W', label: tr('Face width'), kind: 'length' },
      { key: 'n', label: tr('Grooves'), kind: 'count' },
      { key: 'bore', label: tr('Bore diameter'), kind: 'length' },
    ],
    rows: vPulleySizes.map(([pd, W, n, bore]) => ({ designation: 'Ø' + pd + ' × ' + n, params: { pd, W, n, bore } })),
    make: makeVBeltPulley,
  },
  {
    id: 'din-472-bore-ring', category: tr('Keys & Rings'), standard: 'DIN 472', name: tr('Retaining Ring (Bore)'),
    description: tr('Bore retaining ring, split with a narrow wedge, 20-70 mm bores.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'b', label: tr('Radial width'), kind: 'length' },
      { key: 's', label: tr('Thickness'), kind: 'length' },
    ],
    rows: boreRingSizes.map(([d, b, s]) => ({ designation: 'Ø' + d, params: { d, b, s } })),
    make: makeRetainingRing,
  },
  {
    id: 'din-6796-conical-washer', category: tr('Fasteners'), standard: 'DIN 6796', name: tr('Conical Spring Washer'),
    description: tr('Conical spring washer for bolted joints, 6.4-20 mm bores.'),
    params: [
      { key: 'd', label: tr('Inner diameter'), kind: 'length' },
      { key: 'D', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Thickness'), kind: 'length' },
      { key: 'h', label: tr('Dish height'), kind: 'length' },
    ],
    rows: conicalWasherSizes.map(([d, D, t, h]) => ({ designation: 'Ø' + d, params: { d, D, t, h } })),
    make: makeDiscSpring,
  },
  {
    id: 'din-748-keyed-shaft', category: tr('Shaft Parts'), standard: 'DIN 748', name: tr('Keyed Shaft'),
    description: tr('Cylindrical shaft end with one parallel keyway, 20-50 mm.'),
    params: [
      { key: 'd', label: tr('Diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
      { key: 'chamfer', label: tr('End chamfer'), kind: 'length' },
      { key: 'kw', label: tr('Keyway width'), kind: 'length' },
      { key: 'kd', label: tr('Keyway depth'), kind: 'length' },
      { key: 'kl', label: tr('Keyway length'), kind: 'length' },
    ],
    rows: keyedShaftSizes.map(([d, L, chamfer, kw, kd, kl]) => ({ designation: 'Ø' + d + ' × ' + L, params: { d, L, chamfer, kw, kd, kl } })),
    make: makeKeyedShaft,
  },
  {
    id: 'iso-104-thrust-bearing', category: tr('Bearings'), standard: 'ISO 104', name: tr('Thrust Ball Bearing'),
    description: tr('Single-direction thrust ball bearing, 20-50 mm bores.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'D', label: tr('Outer diameter'), kind: 'length' },
      { key: 'H', label: tr('Height'), kind: 'length' },
      { key: 'ballD', label: tr('Ball diameter'), kind: 'length' },
    ],
    rows: thrustBearingSizes.map(([d, D, H, ballD]) => ({ designation: 'Ø' + d + ' × ' + D, params: { d, D, H, ballD } })),
    make: makeThrustBearing,
  },
  {
    id: 'din-71412-grease-nipple', category: tr('Lubrication Fittings'), standard: 'DIN 71412', name: tr('Grease Nipple'),
    description: tr('Hex body grease nipple, M6-M10.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 's', label: tr('Width across flats'), kind: 'length' },
      { key: 'h', label: tr('Body height'), kind: 'length' },
      { key: 'nL', label: tr('Nipple length'), kind: 'length' },
    ],
    rows: greaseNippleSizes.map(([d, s, h, nL]) => ({ designation: 'M' + d, params: { d, s, h, nL } })),
    make: makeGreaseNipple,
  },
  {
    id: 'iso-8752-spring-pin', category: tr('Pins'), standard: 'ISO 8752', name: tr('Spring Pin'),
    description: tr('Slotted spring pin, diameters 3-10 mm.'),
    params: [
      { key: 'd', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: springPinSizes.map(([d, t, L]) => ({ designation: 'Ø' + d + ' × ' + L, params: { d, t, L } })),
    make: makeSpringPin,
  },
  {
    id: 'din-1434-clevis-pin', category: tr('Pins'), standard: 'DIN 1434', name: tr('Clevis Pin'),
    description: tr('Clevis pin with a head and a cross hole, 6-20 mm.'),
    params: [
      { key: 'd', label: tr('Shank diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
      { key: 'headD', label: tr('Head diameter'), kind: 'length' },
      { key: 'headT', label: tr('Head thickness'), kind: 'length' },
      { key: 'dh', label: tr('Hole diameter'), kind: 'length' },
    ],
    rows: clevisPinSizes.map(([d, L, headD, headT, dh]) => ({ designation: 'Ø' + d + ' × ' + L, params: { d, L, headD, headT, dh } })),
    make: makeClevisPin,
  },
  {
    id: 'din-1018-hex-bar', category: tr('Profiles'), standard: 'DIN 1018', name: tr('Hex Bar'),
    description: tr('Hexagonal steel bar, 10-30 mm across flats, 1 m lengths.'),
    params: [
      { key: 's', label: tr('Width across flats'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: hexBarSizes.map((s) => ({ designation: s + ' × 1000', params: { s, L: 1000 } })),
    make: makeHexBar,
  },
  {
    id: 'en-10219-square-tube', category: tr('Profiles'), standard: 'EN 10219', name: tr('Square Tube'),
    description: tr('Cold-formed square hollow section, 20-100 mm, 1 m bars.'),
    params: [
      { key: 'h', label: tr('Height'), kind: 'length' },
      { key: 'b', label: tr('Width'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'L', label: tr('Bar length'), kind: 'length' },
    ],
    rows: squareTubeSizes.map(([h, t]) => ({ designation: h + ' × ' + t + ' × 1000', params: { h, b: h, t, L: 1000 } })),
    make: makeRectTube,
  },
  {
    id: 'din-6921-flange-bolt', category: tr('Fasteners'), standard: 'DIN 6921', name: tr('Hex Flange Bolt'),
    description: tr('Hex head bolt with an integrated flange, M6-M12.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
      { key: 's', label: tr('Width across flats'), kind: 'length' },
      { key: 'k', label: tr('Head height'), kind: 'length' },
      { key: 'fd', label: tr('Flange diameter'), kind: 'length' },
      { key: 'fh', label: tr('Flange thickness'), kind: 'length' },
    ],
    rows: flangeBoltSizes.flatMap(([d, s, k, fd, fh, lengths]) => lengths.map((L) => ({ designation: 'M' + d + ' × ' + L, params: { d, L, s, k, fd, fh } }))),
    make: makeFlangeBolt,
  },
  {
    id: 'iso-15552-cylinder', category: tr('Pneumatics'), standard: 'ISO 15552', name: tr('Pneumatic Cylinder'),
    description: tr('Profile pneumatic cylinder with end caps and piston rod, 32-80 mm bores.'),
    params: [
      { key: 'D', label: tr('Bore diameter'), kind: 'length' },
      { key: 'L', label: tr('Stroke housing'), kind: 'length' },
      { key: 'rodD', label: tr('Rod diameter'), kind: 'length' },
      { key: 'rodL', label: tr('Rod length'), kind: 'length' },
    ],
    rows: pneumaticCylinderSizes.map(([D, L, rodD, rodL]) => ({ designation: 'Ø' + D + ' × ' + L, params: { D, L, rodD, rodL } })),
    make: makePneumaticCylinder,
  },
  {
    id: 'iso-6194-v-ring', category: tr('Seals'), standard: 'ISO 6194', name: tr('V-Ring Seal'),
    description: tr('Axial V-ring seal, shaft diameters 10-60 mm.'),
    params: [
      { key: 'd', label: tr('Shaft diameter'), kind: 'length' },
      { key: 'D', label: tr('Outer diameter'), kind: 'length' },
      { key: 'b', label: tr('Width'), kind: 'length' },
    ],
    rows: vRingSizes.map(([d, D, b]) => ({ designation: 'Ø' + d, params: { d, D, b } })),
    make: makeVRing,
  },
  {
    id: 'iso-10285-linear-bushing', category: tr('Bearings'), standard: 'ISO 10285', name: tr('Linear Bushing'),
    description: tr('Linear ball bushing, 8-30 mm shafts.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'D', label: tr('Outer diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
    ],
    rows: linearBushingSizes.map(([d, D, L]) => ({ designation: 'Ø' + d + ' × ' + D + ' × ' + L, params: { d, D, L } })),
    make: makeBushing,
  },
  {
    id: 'iso-16030-push-in', category: tr('Pneumatics'), standard: 'ISO 16030', name: tr('Push-in Fitting'),
    description: tr('Straight push-in pneumatic fitting, tube 6-12 mm.'),
    params: [
      { key: 's', label: tr('Width across flats'), kind: 'length' },
      { key: 'h', label: tr('Body height'), kind: 'length' },
      { key: 'tD', label: tr('Tube diameter'), kind: 'length' },
      { key: 'tL', label: tr('Stub length'), kind: 'length' },
      { key: 'bore', label: tr('Bore diameter'), kind: 'length' },
    ],
    rows: pushInSizes.map(([s, h, tD, tL, bore]) => ({ designation: 'Ø' + tD, params: { s, h, tD, tL, bore } })),
    make: makePushInFitting,
  },
  {
    id: 'din-985-lock-nut', category: tr('Fasteners'), standard: 'DIN 985', name: tr('Lock Nut'),
    description: tr('Hex nut with a nylon insert collar, M5-M16.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 's', label: tr('Width across flats'), kind: 'length' },
      { key: 'm', label: tr('Nut height'), kind: 'length' },
      { key: 'cd', label: tr('Collar diameter'), kind: 'length' },
      { key: 'ch', label: tr('Collar height'), kind: 'length' },
    ],
    rows: lockNutSizes.map(([d, s, m, cd, ch]) => ({ designation: 'M' + d, params: { d, s, m, cd, ch } })),
    make: makeLockNut,
  },
  {
    id: 'iso-3228-flanged-bearing', category: tr('Bearings'), standard: 'ISO 3228', name: tr('Flanged Bearing Unit'),
    description: tr('Four-bolt flanged bearing unit with a square housing, 20-40 mm bores.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'D', label: tr('Housing diameter'), kind: 'length' },
      { key: 'W', label: tr('Flange width'), kind: 'length' },
      { key: 't', label: tr('Flange thickness'), kind: 'length' },
      { key: 'H', label: tr('Housing height'), kind: 'length' },
      { key: 'dh', label: tr('Hole diameter'), kind: 'length' },
      { key: 'pcd', label: tr('Hole spacing'), kind: 'length' },
    ],
    rows: flangedBearingSizes.map(([d, D, W, t, H, dh, pcd]) => ({ designation: 'Ø' + d, params: { d, D, W, t, H, dh, pcd } })),
    make: makeFlangedBearingUnit,
  },
  {
    id: 'iso-54-rack', category: tr('Power Transmission'), standard: 'ISO 54', name: tr('Gear Rack'),
    description: tr('Straight gear rack, modules 1-3, 20-30 teeth.'),
    params: [
      { key: 'm', label: tr('Module'), kind: 'length' },
      { key: 'z', label: tr('Teeth'), kind: 'count' },
      { key: 'b', label: tr('Width'), kind: 'length' },
    ],
    rows: rackSizes.map(([m, z, b]) => ({ designation: 'm' + m + ' z' + z, params: { m, z, b } })),
    make: makeGearRack,
  },
  {
    id: 'din-1587-cap-nut', category: tr('Fasteners'), standard: 'DIN 1587', name: tr('Cap Nut'),
    description: tr('Hex cap nut with a closed dome, M5-M16.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 's', label: tr('Width across flats'), kind: 'length' },
      { key: 'm', label: tr('Nut height'), kind: 'length' },
    ],
    rows: capNutSizes.map(([d, s, m]) => ({ designation: 'M' + d, params: { d, s, m } })),
    make: makeCapNut,
  },
  {
    id: 'gb-93-spring-washer', category: tr('Fasteners'), standard: 'GB/T 93-1987', name: tr('Spring Washer (GB)'),
    description: tr('Standard split spring washer, M3-M16.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'D', label: tr('Outer diameter'), kind: 'length' },
      { key: 's', label: tr('Thickness'), kind: 'length' },
    ],
    rows: springWasherSizes.map(([d, D, s]) => ({ designation: 'M' + d, params: { d, D, s } })),
    make: makeSpringWasher,
  },
  {
    id: 'gb-95-washer', category: tr('Fasteners'), standard: 'GB/T 95-2002', name: tr('Plain Washer C (GB)'),
    description: tr('C-grade flat washer, M3-M24.'),
    params: [
      { key: 'd1', label: tr('Inner diameter'), kind: 'length' },
      { key: 'd2', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Thickness'), kind: 'length' },
    ],
    rows: gbWasherSizes.map(([d, d1, d2, t]) => ({ designation: 'M' + d, params: { d1, d2, t } })),
    make: makePlainWasher,
  },
  {
    id: 'gb-41-hex-nut', category: tr('Fasteners'), standard: 'GB/T 41-2016', name: tr('Hex Nut C (GB)'),
    description: tr('C-grade hexagon nut, M3-M24.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 's', label: tr('Width across flats'), kind: 'length' },
      { key: 'm', label: tr('Nut height'), kind: 'length' },
    ],
    rows: gbNutSizes.map(([d, s, m]) => ({ designation: 'M' + d, params: { d, s, m } })),
    make: makeHexNut,
  },
  {
    id: 'gb-5780-hex-bolt', category: tr('Fasteners'), standard: 'GB/T 5780-2016', name: tr('Hex Bolt C (GB)'),
    description: tr('C-grade hexagon head bolt, M3-M24.'),
    params: [
      { key: 'd', label: tr('Nominal diameter'), kind: 'length' },
      { key: 'L', label: tr('Length'), kind: 'length' },
      { key: 's', label: tr('Width across flats'), kind: 'length' },
      { key: 'k', label: tr('Head height'), kind: 'length' },
    ],
    rows: gbBoltSizes.flatMap(([d, s, k, lengths]) => lengths.map((L) => ({ designation: `M${d} × ${L}`, params: { d, L, s, k } }))),
    make: makeHexBolt,
  },
  {
    id: 'gb-9124-1-wn-flange', category: tr('Pipe Fittings'), standard: 'GB/T 9124.1-2019', name: tr('Weld Neck Flange (GB)'),
    description: tr('GB/T 9124.1 PN16 weld-neck flange, DN15-DN50.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'D', label: tr('Flange diameter'), kind: 'length' },
      { key: 'b', label: tr('Plate thickness'), kind: 'length' },
      { key: 'd2', label: tr('Hub diameter'), kind: 'length' },
      { key: 'h2', label: tr('Hub height'), kind: 'length' },
      { key: 'n', label: tr('Bolt holes'), kind: 'count' },
      { key: 'dh', label: tr('Hole diameter'), kind: 'length' },
      { key: 'bc', label: tr('Bolt circle'), kind: 'length' },
    ],
    rows: wnFlangeSizes.map(([designation, d, D, b, d2, h2, n, dh, bc]) => ({ designation, params: { d, D, b, d2, h2, n, dh, bc } })),
    make: makePipeFlange,
  },
  {
    id: 'gb-9124-1-blind', category: tr('Pipe Fittings'), standard: 'GB/T 9124.1-2019', name: tr('Blind Flange (GB)'),
    description: tr('GB/T 9124.1 PN16 blind flange, DN15-DN50.'),
    params: [
      { key: 'D', label: tr('Flange diameter'), kind: 'length' },
      { key: 'b', label: tr('Plate thickness'), kind: 'length' },
      { key: 'd2', label: tr('Hub diameter'), kind: 'length' },
      { key: 'h2', label: tr('Hub height'), kind: 'length' },
      { key: 'n', label: tr('Bolt holes'), kind: 'count' },
      { key: 'dh', label: tr('Hole diameter'), kind: 'length' },
      { key: 'bc', label: tr('Bolt circle'), kind: 'length' },
    ],
    rows: blindFlangeSizes.map(([designation, D, b, d2, h2, n, dh, bc]) => ({ designation, params: { D, b, d2, h2, n, dh, bc } })),
    make: makeBlindFlange,
  },
  {
    id: 'gb-12459-cap', category: tr('Pipe Fittings'), standard: 'GB/T 12459-2025', name: tr('Pipe Cap (GB)'),
    description: tr('GB/T 12459-2025 Series I butt-weld cap, DN15-DN50.'),
    params: [
      { key: 'D', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'L', label: tr('Cap length'), kind: 'length' },
      { key: 'capT', label: tr('Cap thickness'), kind: 'length' },
    ],
    rows: gbCapSizes.map(([designation, D, t, L, capT]) => ({ designation, params: { D, t, L, capT } })),
    make: makePipeCap,
  },
  {
    id: 'gb-12459-return-bend', category: tr('Pipe Fittings'), standard: 'GB/T 12459-2025', name: tr('Return Bend 180° (GB)'),
    description: tr('GB/T 12459-2025 Series I 180° return bend, DN15-DN50.'),
    params: [
      { key: 'd', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'R', label: tr('Bend radius'), kind: 'length' },
      { key: 'angle', label: tr('Bend angle'), kind: 'angle' },
    ],
    rows: gbElbow90Sizes.slice(0, 6).map(([designation, d, t, A]) => ({ designation: designation + ' 180', params: { d, t, R: A * 0.75, angle: 180 } })),
    make: makePipeElbow,
  },
  {
    id: 'gb-25198-eha', category: tr('Pressure Vessel Heads'), standard: 'GB/T 25198-2023', name: tr('Elliptical Head (GB)'),
    description: tr('2:1 elliptical pressure-vessel head with a straight flange, DN300-DN2000.'),
    params: [
      { key: 'D', label: tr('Outer diameter'), kind: 'length' },
      { key: 't', label: tr('Wall thickness'), kind: 'length' },
      { key: 'h1', label: tr('Straight edge'), kind: 'length' },
    ],
    rows: gbHeadSizes.map(([designation, D, t, h1]) => ({ designation, params: { D, t, h1 } })),
    make: makeEllipticalHead,
  },
  {
    id: 'gb-4323-lt-coupling', category: tr('Couplings'), standard: 'GB/T 4323-2017', name: tr('Elastic Sleeve Pin Coupling (GB)'),
    description: tr('Elastic sleeve pin coupling with two hubs and elastic pins, LT1-LT6.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'D', label: tr('Flange diameter'), kind: 'length' },
      { key: 'D1', label: tr('Hub diameter'), kind: 'length' },
      { key: 'L', label: tr('Half length'), kind: 'length' },
      { key: 'b', label: tr('Flange thickness'), kind: 'length' },
      { key: 'S', label: tr('Gap'), kind: 'length' },
      { key: 'n', label: tr('Pins'), kind: 'count' },
      { key: 'dh', label: tr('Hole diameter'), kind: 'length' },
      { key: 'bc', label: tr('Pin circle'), kind: 'length' },
      { key: 'pinD', label: tr('Pin diameter'), kind: 'length' },
    ],
    rows: ltCouplingSizes.map(([designation, d, D, D1, L, b, S, n, dh, bc, pinD]) => ({ designation, params: { d, D, D1, L, b, S, n, dh, bc, pinD } })),
    make: makeFlangeCoupling,
  },
  {
    id: 'gb-5014-lx-coupling', category: tr('Couplings'), standard: 'GB/T 5014-2017', name: tr('Elastic Pin Coupling (GB)'),
    description: tr('Elastic pin coupling with nylon pins and two flange halves, LX1-LX4.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'D', label: tr('Flange diameter'), kind: 'length' },
      { key: 'D1', label: tr('Hub diameter'), kind: 'length' },
      { key: 'L', label: tr('Half length'), kind: 'length' },
      { key: 'b', label: tr('Flange thickness'), kind: 'length' },
      { key: 'S', label: tr('Gap'), kind: 'length' },
      { key: 'n', label: tr('Pins'), kind: 'count' },
      { key: 'dh', label: tr('Hole diameter'), kind: 'length' },
      { key: 'bc', label: tr('Pin circle'), kind: 'length' },
      { key: 'pinD', label: tr('Pin diameter'), kind: 'length' },
    ],
    rows: lxCouplingSizes.map(([designation, d, D, D1, L, b, S, n, dh, bc, pinD]) => ({ designation, params: { d, D, D1, L, b, S, n, dh, bc, pinD } })),
    make: makeFlangeCoupling,
  },
  {
    id: 'gb-5843-gy-coupling', category: tr('Couplings'), standard: 'GB/T 5843-2003', name: tr('Rigid Flange Coupling (GB)'),
    description: tr('Rigid flange coupling with fitted bolts, GY1-GY5.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'D', label: tr('Flange diameter'), kind: 'length' },
      { key: 'D1', label: tr('Hub diameter'), kind: 'length' },
      { key: 'L', label: tr('Half length'), kind: 'length' },
      { key: 'b', label: tr('Flange thickness'), kind: 'length' },
      { key: 'S', label: tr('Gap'), kind: 'length' },
      { key: 'n', label: tr('Bolts'), kind: 'count' },
      { key: 'dh', label: tr('Hole diameter'), kind: 'length' },
      { key: 'bc', label: tr('Bolt circle'), kind: 'length' },
      { key: 'pinD', label: tr('Bolt diameter'), kind: 'length' },
    ],
    rows: gyCouplingSizes.map(([designation, d, D, D1, L, b, S, n, dh, bc, pinD]) => ({ designation, params: { d, D, D1, L, b, S, n, dh, bc, pinD } })),
    make: makeFlangeCoupling,
  },
  {
    id: 'gb-825-eye-bolt', category: tr('Lifting & Rigging'), standard: 'GB/T 825-1988', name: tr('Lifting Eye Bolt (GB)'),
    description: tr('Forged lifting eye bolt with a torus eye and threaded shank, M8-M36.'),
    params: [
      { key: 'd', label: tr('Thread'), kind: 'length' },
      { key: 'D2', label: tr('Eye outer diameter'), kind: 'length' },
      { key: 'd1', label: tr('Eye inner diameter'), kind: 'length' },
      { key: 'L', label: tr('Shank length'), kind: 'length' },
    ],
    rows: liftingEyeSizes.map(([d, D2, d1, L]) => ({ designation: 'M' + d, params: { d, D2, d1, L } })),
    make: makeLiftingEyeBolt,
  },
  {
    id: 'gb-25854-d-shackle', category: tr('Lifting & Rigging'), standard: 'GB/T 25854-2010', name: tr('D-Shackle (GB)'),
    description: tr('Forged D-shackle with pin, rated 0.5 t to 8.5 t.'),
    params: [
      { key: 'A', label: tr('Body width'), kind: 'length' },
      { key: 'B', label: tr('Body section'), kind: 'length' },
      { key: 'D', label: tr('Pin diameter'), kind: 'length' },
      { key: 'E', label: tr('Inner height'), kind: 'length' },
      { key: 'F', label: tr('Inner width'), kind: 'length' },
    ],
    rows: shackleSizes.map(([wll, A, B, D, E, F]) => ({ designation: `${wll} t`, params: { A, B, D, E, F } })),
    make: makeShackle,
  },
  {
    id: 'hg-21515-manhole', category: tr('Vessel Accessories'), standard: 'HG/T 21515-2014', name: tr('Atmospheric Manhole'),
    description: tr('Atmospheric manhole with welded neck, bolted cover and bolt circle, DN400-DN600.'),
    params: [
      { key: 'dw', label: tr('Pipe outer diameter'), kind: 'length' },
      { key: 's', label: tr('Wall thickness'), kind: 'length' },
      { key: 'D', label: tr('Flange diameter'), kind: 'length' },
      { key: 'D1', label: tr('Bolt circle'), kind: 'length' },
      { key: 'n', label: tr('Bolts'), kind: 'count' },
      { key: 'b', label: tr('Flange thickness'), kind: 'length' },
      { key: 'b1', label: tr('Cover thickness'), kind: 'length' },
      { key: 'H1', label: tr('Neck height'), kind: 'length' },
    ],
    rows: manholeSizes.map(([designation, dw, s, D, D1, n, b, b1, H1]) => ({ designation, params: { dw, s, D, D1, n, b, b1, H1 } })),
    make: makeManhole,
  },
  {
    id: 'gb-12459-reducing-tee', category: tr('Pipe Fittings'), standard: 'GB/T 12459-2025', name: tr('Reducing Tee (GB)'),
    description: tr('Series I butt-weld reducing tee with a smaller branch at mid-length, DN50 x DN32 to DN200 x DN125.'),
    params: [
      { key: 'd1', label: tr('Run outer diameter'), kind: 'length' },
      { key: 'd2', label: tr('Branch outer diameter'), kind: 'length' },
      { key: 't1', label: tr('Run wall thickness'), kind: 'length' },
      { key: 't2', label: tr('Branch wall thickness'), kind: 'length' },
      { key: 'C', label: tr('Run half length'), kind: 'length' },
      { key: 'M', label: tr('Branch height'), kind: 'length' },
    ],
    rows: gbReducingTeeSizes.map(([designation, d1, d2, t1, t2, C, M]) => ({ designation, params: { d1, d2, t1, t2, C, M } })),
    make: makeReducingTee,
  },
  {
    id: 'gb-12234-gate-valve', category: tr('Valves'), standard: 'GB/T 12234-2019', name: tr('Steel Gate Valve (GB)'),
    description: tr('PN16 flanged rising-stem steel gate valve with handwheel, DN50-DN300.'),
    params: [
      { key: 'd', label: tr('Bore diameter'), kind: 'length' },
      { key: 'L', label: tr('Face to face'), kind: 'length' },
      { key: 'b', label: tr('Flange thickness'), kind: 'length' },
      { key: 'rF', label: tr('Flange radius'), kind: 'length' },
      { key: 'rB', label: tr('Body radius'), kind: 'length' },
      { key: 'stemD', label: tr('Stem diameter'), kind: 'length' },
      { key: 'stemH', label: tr('Stem height'), kind: 'length' },
      { key: 'wheelD', label: tr('Handwheel diameter'), kind: 'length' },
      { key: 'wheelT', label: tr('Handwheel thickness'), kind: 'length' },
    ],
    rows: gbGateValveSizes.map(([designation, d, L, b, rF, rB, stemD, stemH, wheelD, wheelT]) => ({ designation, params: { d, L, b, rF, rB, stemD, stemH, wheelD, wheelT } })),
    make: makeGateValve,
  },
  {
    id: 'gb-10595-idler', category: tr('Conveyor Components'), standard: 'GB/T 10595-2017', name: tr('Conveyor Idler Roller (GB)'),
    description: tr('Belt-conveyor carrying idler with a hollow shell and through shaft, Ø89-Ø194.'),
    params: [
      { key: 'D', label: tr('Shell diameter'), kind: 'length' },
      { key: 'L', label: tr('Shell length'), kind: 'length' },
      { key: 'd', label: tr('Shaft diameter'), kind: 'length' },
      { key: 'ext', label: tr('Shaft extension'), kind: 'length' },
      { key: 't', label: tr('Shell wall thickness'), kind: 'length' },
    ],
    rows: conveyorRollerSizes.map(([designation, D, L, d, ext, t]) => ({ designation, params: { D, L, d, ext, t } })),
    make: makeConveyorRoller,
  },
  {
    id: 'gb-10433-weld-stud', category: tr('Welding Parts'), standard: 'GB/T 10433-2002', name: tr('Cylindrical Head Welding Stud (GB)'),
    description: tr('Cylindrical-head shear stud for composite steel-concrete construction, Ø10-Ø22.'),
    params: [
      { key: 'd', label: tr('Shank diameter'), kind: 'length' },
      { key: 'L', label: tr('Shank length'), kind: 'length' },
      { key: 'dk', label: tr('Head diameter'), kind: 'length' },
      { key: 'k', label: tr('Head height'), kind: 'length' },
    ],
    rows: weldingStudSizes.map(([d, L, dk, k]) => ({ designation: `Ø${d} × ${L}`, params: { d, L, dk, k } })),
    make: makeWeldingStud,
  },
];

/** Standard connection points derived from one row's dimensions. */
function standardConnections(family: LibraryFamily, row: LibraryRow): LibraryConnectionPoint[] {
  const axis = (z: number, name = tr("Axis")): LibraryConnectionPoint => ({ id: `axis-${z}`, name, kind: 'axis', origin: [0, 0, z], direction: [0, 0, 1] });
  const face = (z: number, name: string): LibraryConnectionPoint => ({ id: `face-${z}`, name, kind: 'plane', origin: [0, 0, z], direction: [0, 0, 1] });
  switch (family.id) {
    case 'iso-4014': {
      const k = Number(row.params.k), L = Number(row.params.L);
      return [axis(0), face(k, tr("Seat")), face(k + L, tr("Tip"))];
    }
    case 'iso-4762': {
      const k = Number(row.params.k), L = Number(row.params.L);
      return [axis(0), face(k, tr("Seat")), face(k + L, tr("Tip"))];
    }
    case 'iso-4032': {
      const m = Number(row.params.m);
      return [axis(0), face(0, tr("Bottom")), face(m, tr("Top"))];
    }
    case 'iso-7089':
      return [axis(0), face(0, tr("Bottom"))];
    case 'iso-2338': {
      const L = Number(row.params.L);
      return [axis(0), face(0, tr("Start")), face(L, tr("End"))];
    }
    case 'iso-3601':
      return [axis(0), face(0, tr("Center plane"))];
    case 'din-6885':
      return [face(0, tr("Bottom")), face(Number(row.params.h), tr("Top"))];
    case 'din-471':
      return [axis(0), face(0, tr("Shaft axis"))];
    case 'iso-15-bearing': {
      const B = Number(row.params.B);
      return [axis(0), face(0, tr("Start")), face(B, tr("End"))];
    }
    case 'iso-4379': {
      const L = Number(row.params.L);
      return [axis(0), face(0, tr("Start")), face(L, tr("End"))];
    }
    default: {
      const L = Number(row.params.L ?? 1000);
      return [axis(0), face(0, tr("Start")), face(L, tr("End"))];
    }
  }
}
for (const family of LIBRARY_FAMILIES) {
  family.connectionPoints ??= (row) => standardConnections(family, row);
}

export const libraryCategories = (): string[] => [...new Set(LIBRARY_FAMILIES.map((f) => f.category))];

export const findFamily = (id: string): LibraryFamily | undefined => LIBRARY_FAMILIES.find((f) => f.id === id);

export const familiesFor = (category: string): LibraryFamily[] =>
  LIBRARY_FAMILIES.filter((f) => !category || f.category === category);

/** Insert-ready document for one table row. */
export function makeLibraryPart(familyId: string, designation: string): PartDocument | null {
  const family = findFamily(familyId);
  const row = family?.rows.find((r) => r.designation === designation);
  return family && row ? family.make(row) : null;
}

// ---- user libraries -------------------------------------------------------

const USER_LIBRARY_KEY = 'parametric:user-library';

/** One user family, as persisted (the generator comes from its template). */
interface UserFamilyData {
  id: string;
  name: string;
  category: string;
  standard: string;
  templateId: string;
  rows: LibraryRow[];
}

function builtinTemplate(id: string): LibraryFamily | undefined {
  return LIBRARY_FAMILIES.find((f) => f.id === id && !f.id.startsWith('user-'));
}

function persistUserFamilies() {
  if (typeof localStorage === 'undefined') return;
  const data: UserFamilyData[] = [];
  for (const family of LIBRARY_FAMILIES) {
    if (!family.id.startsWith('user-')) continue;
    data.push({ id: family.id, name: family.name, category: family.category, standard: family.standard, templateId: family.templateId ?? '', rows: family.rows });
  }
  try { localStorage.setItem(USER_LIBRARY_KEY, JSON.stringify(data)); } catch { /* storage unavailable */ }
}

function loadUserFamilies() {
  if (typeof localStorage === 'undefined') return;
  let data: unknown;
  try { data = JSON.parse(localStorage.getItem(USER_LIBRARY_KEY) || '[]'); } catch { return; }
  if (!Array.isArray(data)) return;
  for (const raw of data) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as UserFamilyData;
    if (typeof r.id !== 'string' || !r.id.startsWith('user-') || typeof r.templateId !== 'string') continue;
    const template = builtinTemplate(r.templateId);
    if (!template || !Array.isArray(r.rows)) continue;
    LIBRARY_FAMILIES.push({
      id: r.id, name: String(r.name || template.name), category: String(r.category || template.category),
      standard: String(r.standard || template.standard), description: tr("Imported library family"),
      params: template.params, rows: r.rows, make: template.make, connectionPoints: template.connectionPoints, templateId: template.id,
    });
  }
}
loadUserFamilies();

/** Register a family imported from CSV, using an existing family as generator. */
export function addUserFamily(input: { name: string; category: string; standard: string; templateId: string; rows: LibraryRow[] }): LibraryFamily | null {
  const template = builtinTemplate(input.templateId);
  if (!template || !input.rows.length) return null;
  let n = 1;
  while (LIBRARY_FAMILIES.some((f) => f.id === `user-${n}`)) n++;
  const family: LibraryFamily = {
    id: `user-${n}`, name: input.name.trim() || template.name, category: input.category.trim() || template.category,
    standard: input.standard.trim() || template.standard, description: tr("Imported library family"),
    params: template.params, rows: input.rows, make: template.make, connectionPoints: template.connectionPoints, templateId: template.id,
  };
  LIBRARY_FAMILIES.push(family);
  persistUserFamilies();
  return family;
}

/** Parses a CSV family table: a designation column plus the template's parameters. */
export function parseCsvFamily(text: string, template: LibraryFamily): { rows: LibraryRow[]; error: string | null } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return { rows: [], error: tr("The CSV needs a header row and at least one data row") };
  const split = (line: string) => line.split(',').map((s) => s.trim());
  const header = split(lines[0]).map((h) => h.toLowerCase());
  const designation = header.findIndex((h) => h === 'designation' || h === 'size' || h === '规格');
  if (designation < 0) return { rows: [], error: tr("The CSV needs a designation column") };
  // Match columns to parameters by key, then by label.
  const columns = template.params.map((p) => {
    let i = header.indexOf(p.key.toLowerCase());
    if (i < 0) i = header.indexOf(p.label.toLowerCase());
    return i;
  });
  if (columns.some((i) => i < 0)) return { rows: [], error: tr("The CSV is missing one of the template parameters") };
  const rows: LibraryRow[] = [];
  const seen = new Set<string>();
  for (const line of lines.slice(1)) {
    const cells = split(line);
    const key = cells[designation] ?? '';
    if (!key || seen.has(key)) continue;
    const params: Record<string, number | string> = {};
    let ok = true;
    template.params.forEach((p, i) => {
      const cell = cells[columns[i]] ?? '';
      if (p.kind === 'text') { params[p.key] = cell; return; }
      const value = Number(cell);
      if (!Number.isFinite(value)) { ok = false; return; }
      params[p.key] = value;
    });
    if (!ok) continue;
    seen.add(key);
    rows.push({ designation: key, params });
  }
  if (!rows.length) return { rows: [], error: tr("No valid rows were found in the CSV") };
  return { rows, error: null };
}

export interface LibraryCategoryStat {
  name: string;
  families: number;
  sizes: number;
  standards: string[];
}

/** Counts families, sizes and standards per category for the overview dialog. */
export function libraryStatistics(): { families: number; sizes: number; categories: LibraryCategoryStat[] } {
  const byCategory = new Map<string, LibraryCategoryStat>();
  let sizes = 0;
  for (const family of LIBRARY_FAMILIES) {
    sizes += family.rows.length;
    let stat = byCategory.get(family.category);
    if (!stat) {
      stat = { name: family.category, families: 0, sizes: 0, standards: [] };
      byCategory.set(family.category, stat);
    }
    stat.families += 1;
    stat.sizes += family.rows.length;
    if (!stat.standards.includes(family.standard)) stat.standards.push(family.standard);
  }
  return {
    families: LIBRARY_FAMILIES.length,
    sizes,
    categories: [...byCategory.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Removes an imported user family and updates the persisted list. */
export function removeUserFamily(id: string): boolean {
  const index = LIBRARY_FAMILIES.findIndex((f) => f.id === id && f.id.startsWith('user-'));
  if (index < 0) return false;
  LIBRARY_FAMILIES.splice(index, 1);
  persistUserFamilies();
  return true;
}



