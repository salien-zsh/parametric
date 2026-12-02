// Sketch profile regions under the cursor: shared by the profile commands
// (Extrude, Revolve, Loft, Sweep) and by the double-click that edits a sketch.

import type { Frame, Vec2 } from '../math/vec';
import { buildProfiles, inRegion, type Region } from '../sketch/profiles';
import { sketchBounds, SketchIndex } from '../sketch/geom';
import { consumedSketches } from '../model/features';
import type { Id } from '../model/types';
import type { App } from './app';

/**
 * Closed regions of a sketch, built once per edit of its entity list: the
 * commands test every sketch under the cursor on each move.
 */
const regionCache = new Map<Id, { entities: unknown; regions: Region[] }>();
export function regionsOf(app: App, id: Id): Region[] {
  const sk = app.store.feature(id);
  if (sk?.type !== 'sketch') return [];
  const cached = regionCache.get(id);
  if (cached && cached.entities === sk.entities) return cached.regions;
  let regions: Region[] = [];
  try { regions = buildProfiles(sk.entities).regions; } catch { regions = []; }
  regionCache.set(id, { entities: sk.entities, regions });
  return regions;
}

/** Sketch ids of the document that the viewport shows, in feature order. */
export function sketchIds(app: App): Id[] {
  const consumed = new Set<Id>();
  for (const f of app.store.doc.features) consumedSketches(f).forEach((s) => consumed.add(s));
  return app.store.doc.features
    .slice(0, app.buildLimit())
    .filter((f) => f.type === 'sketch' && !f.suppressed && (f.hidden === false || (f.hidden === undefined && !consumed.has(f.id))))
    .map((f) => f.id);
}

export interface SketchRegionHit {
  id: Id;
  frame: Frame;
  point: Vec2;
  index: number;
  regions: Region[];
  /** Distance along the eye ray to the sketch plane. */
  depth: number;
}

/**
 * The nearest sketch region under a pixel. Overlapping sketches resolve to the
 * one closest to the eye, the way picking a profile in the graphics area does
 * in Fusion.
 */
export function sketchRegionUnder(app: App, x: number, y: number, ids: Id[]): SketchRegionHit | null {
  let best: SketchRegionHit | null = null;
  let bestDepth = Infinity;
  for (const id of ids) {
    const sk = app.store.feature(id);
    if (sk?.type !== 'sketch') continue;
    const frame = app.frameOfSketch(sk) ?? app.frames[id] ?? null;
    if (!frame) continue;
    const hit = app.viewport.planeHit(frame, x, y);
    if (!hit || hit.depth >= bestDepth) continue;
    const regions = regionsOf(app, id);
    let index = -1;
    let area = Infinity;
    regions.forEach((r, i) => {
      if (!inRegion(hit.point, r)) return;
      const a = Math.abs(r.outer.area);
      if (a < area) { area = a; index = i; }
    });
    if (index < 0) continue;
    bestDepth = hit.depth;
    best = { id, frame, point: hit.point, index, regions, depth: hit.depth };
  }
  return best;
}

/** Boundary loops of a region hit, for the canvas pre-highlight. */
export function hitLoops(hit: SketchRegionHit): Vec2[][] {
  const r = hit.regions[hit.index];
  return [r.outer.poly, ...r.holes.map((h) => h.poly)];
}

/** A point inside a sketch, on its plane: the centre of its bounds, else the frame origin. */
export function sketchCenter(app: App, id: Id): { frame: Frame; point: Vec2 } | null {
  const sk = app.store.feature(id);
  if (sk?.type !== 'sketch') return null;
  const frame = app.frameOfSketch(sk) ?? app.frames[id] ?? null;
  if (!frame) return null;
  const b = sketchBounds(new SketchIndex(sk.entities));
  const point: Vec2 = b ? [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2] : [0, 0];
  return { frame, point };
}
