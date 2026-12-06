// Drawing sheets: sizes, scales, standard view directions, automatic layout
// and a display list (lines, paths, text) that renders identically to SVG
// (on screen and export) and PDF.

import type { ProjectionResult } from '../kernel/protocol';
import { type Vec3, cross, normalize } from '../math/vec';
import type { DrawingDatumModifier, DrawingDimensionFormat, DrawingDoc, DrawingFont, DrawingGdtModifier, DrawingGdtSymbol, DrawingHoleTable, DrawingRoughnessSymbol, DrawingStyle, DrawingText, DrawingTolerance, DrawingView, DrawingViewDisplayStyle, DrawingViewKind, DrawingWeldType, SheetSize } from '../model/types';
import { PdfPage, buildPdf, textWidth } from './pdf';
import { tr } from '../i18n';

/** Fusion leaves standard views unlabelled unless the user typed a label or turned it on. */
export function viewHasLabel(v: DrawingView): boolean {
  if (v.showLabel === false) return false;
  if (v.showLabel === true) return true;
  if (v.label?.trim()) return true;
  return v.kind === 'section' || v.kind === 'detail' || v.kind === 'auxiliary';
}

/** Portrait sizes in millimetres. */
export const SHEETS: Record<SheetSize, [number, number]> = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
  Letter: [215.9, 279.4],
  Tabloid: [279.4, 431.8],
};

export const SHEET_LABELS: Record<SheetSize, string> = {
  A4: tr("A4 (297 x 210 mm)"), A3: tr("A3 (420 x 297 mm)"), A2: tr("A2 (594 x 420 mm)"), A1: tr("A1 (841 x 594 mm)"),
  Letter: tr("Letter (11 x 8.5 in)"), Tabloid: tr("Tabloid (17 x 11 in)"),
};

export function sheetDims(d: Pick<DrawingDoc, 'sheet' | 'landscape' | 'customSheet'>): { w: number; h: number } {
  if (d.customSheet && d.customSheet.w > 0 && d.customSheet.h > 0) {
    return { w: d.customSheet.w, h: d.customSheet.h };
  }
  const [a, b] = SHEETS[d.sheet];
  return d.landscape ? { w: b, h: a } : { w: a, h: b };
}

/** Style after defaults and range limits are applied. */
export interface ResolvedDrawingStyle {
  font: DrawingFont;
  arrowSize: number;
  textHeight: number;
  lineGap: number;
  lineWidth: number;
}

export const DEFAULT_DRAWING_STYLE: ResolvedDrawingStyle = {
  font: 'sans', arrowSize: 2.2, textHeight: 2.6, lineGap: 1.2, lineWidth: 0.18,
};

const clampValue = (v: number | undefined, fallback: number, lo: number, hi: number) =>
  v == null || !Number.isFinite(v) ? fallback : Math.min(hi, Math.max(lo, v));

/** Fills in the defaults and keeps hand-edited files inside the valid ranges. */
export function resolveDrawingStyle(style?: DrawingStyle): ResolvedDrawingStyle {
  return {
    font: style?.font === 'gb' ? 'gb' : 'sans',
    arrowSize: clampValue(style?.arrowSize, DEFAULT_DRAWING_STYLE.arrowSize, 1, 6),
    textHeight: clampValue(style?.textHeight, DEFAULT_DRAWING_STYLE.textHeight, 1.5, 8),
    lineGap: clampValue(style?.lineGap, DEFAULT_DRAWING_STYLE.lineGap, 0.2, 4),
    lineWidth: clampValue(style?.lineWidth, DEFAULT_DRAWING_STYLE.lineWidth, 0.09, 0.7),
  };
}

/** CSS font stack for the chosen lettering. */
export function drawingFontFamily(font: DrawingFont): string {
  return font === 'gb'
    ? '"FangSong", "STFangsong", "仿宋", "FangSong_GB2312", "SimSun", serif'
    : 'Helvetica, Arial, sans-serif';
}

export const STANDARD_SCALES = [20, 10, 5, 4, 2, 1, 1 / 2, 1 / 4, 1 / 5, 1 / 10, 1 / 20, 1 / 25, 1 / 50, 1 / 100, 1 / 200];

export function scaleLabel(s: number): string {
  if (s >= 1) return `${Number(s.toFixed(3))}:1`;
  return `1:${Number((1 / s).toFixed(3))}`;
}

/** Reads a drawing scale typed as 2:1, 1:2.5 or a bare factor. */
export function parseScaleLabel(text: string): number | null {
  const t = text.trim().replace(/：/g, ':').replace(/\s+/g, '');
  if (!t) return null;
  const ratio = t.match(/^(\d+(?:\.\d+)?)[:/](\d+(?:\.\d+)?)$/);
  if (ratio) {
    const a = Number(ratio[1]);
    const b = Number(ratio[2]);
    return a > 0 && b > 0 ? a / b : null;
  }
  const factor = Number(t);
  return Number.isFinite(factor) && factor > 0 ? factor : null;
}

const isoDir = normalize([1, 1, 1]);

/** Direction toward the viewer and paper x axis of each standard view. */
export const VIEW_DIRS: Record<DrawingViewKind, { dir: Vec3; x: Vec3 }> = {
  front: { dir: [0, 0, 1], x: [1, 0, 0] },
  back: { dir: [0, 0, -1], x: [-1, 0, 0] },
  top: { dir: [0, 1, 0], x: [1, 0, 0] },
  bottom: { dir: [0, -1, 0], x: [1, 0, 0] },
  right: { dir: [1, 0, 0], x: [0, 0, -1] },
  left: { dir: [-1, 0, 0], x: [0, 0, 1] },
  isometric: { dir: isoDir, x: normalize(cross([0, 1, 0], isoDir)) },
  // Section views compute their direction from the cut axis; this is only a placeholder.
  section: { dir: [0, 0, 1], x: [1, 0, 0] },
  // Detail views reuse their source view's projection.
  detail: { dir: [0, 0, 1], x: [1, 0, 0] },
  // Auxiliary views supply their own direction from a planar face.
  auxiliary: { dir: [0, 0, 1], x: [1, 0, 0] },
};

export const VIEW_LABELS: Record<DrawingViewKind, string> = {
  front: tr("Front"), back: tr("Back"), top: tr("Top"), bottom: tr("Bottom"), right: tr("Right"), left: tr("Left"), isometric: tr("Isometric"),
  section: tr("Section"),
  detail: tr("Detail"),
  auxiliary: tr("Auxiliary"),
};

/** Fusion Display Style of a view, including documents saved before the field existed. */
export function viewDisplayStyle(v: DrawingView): DrawingViewDisplayStyle {
  return v.displayStyle ?? (v.hidden ? 'hidden' : 'visible');
}

/** Size of a view of a box, in model units (paper width, height). */
export function projectedSize(kind: DrawingViewKind, min: Vec3, max: Vec3): [number, number] {
  const { dir, x } = VIEW_DIRS[kind];
  const y = cross(dir, x);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < 8; i++) {
    const p: Vec3 = [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]];
    const u = p[0] * x[0] + p[1] * x[1] + p[2] * x[2];
    const v = p[0] * y[0] + p[1] * y[1] + p[2] * y[2];
    x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
  }
  return [x1 - x0, y1 - y0];
}

export const MARGIN = 10;
/** GB/T 14689 frame: 25 mm binding edge and 5 mm (A3/A4) or 10 mm other edges. */
export interface SheetFrame { x0: number; y0: number; x1: number; y1: number; gb: boolean }

export function hasGbFrame(d: Pick<DrawingDoc, 'frame' | 'sheet'>): boolean {
  // Only an explicit GB setting uses the GB frame; drawings made before the
  // setting existed keep their original 10 mm border and view layout.
  return d.frame === 'gb';
}

export function sheetFrame(d: Pick<DrawingDoc, 'frame' | 'sheet'>, w: number, h: number): SheetFrame {
  if (!hasGbFrame(d)) return { x0: MARGIN, y0: MARGIN, x1: w - MARGIN, y1: h - MARGIN, gb: false };
  const c = d.sheet === 'A3' || d.sheet === 'A4' ? 5 : 10;
  return { x0: 25, y0: c, x1: w - c, y1: h - c, gb: true };
}

export const TITLE_W = 180;
export const TITLE_H = 56;
const PLAIN_TITLE_W = 170;
const PLAIN_TITLE_H = 32;

/** Border-zone references: numbers along the top/bottom, letters down both sides. */
function zoneMarks(items: Item[], frame: SheetFrame) {
  const fw = frame.x1 - frame.x0;
  const fh = frame.y1 - frame.y0;
  const nx = Math.min(6, Math.max(2, Math.round(fw / 50)));
  const ny = Math.min(6, Math.max(2, Math.round(fh / 50)));
  for (let i = 1; i < nx; i++) {
    const gx = frame.x0 + (fw * i) / nx;
    items.push({ t: 'line', x1: gx, y1: frame.y0, x2: gx, y2: frame.y0 - 2.5, w: 0.25 });
    items.push({ t: 'line', x1: gx, y1: frame.y1, x2: gx, y2: frame.y1 + 2.5, w: 0.25 });
  }
  for (let i = 0; i < nx; i++) {
    const cx = frame.x0 + (fw * (i + 0.5)) / nx;
    items.push({ t: 'text', s: String(i + 1), x: cx, y: frame.y0 - 1.4, size: 1.8, anchor: 'middle' });
    items.push({ t: 'text', s: String(i + 1), x: cx, y: frame.y1 + 4, size: 1.8, anchor: 'middle' });
  }
  for (let i = 1; i < ny; i++) {
    const gy = frame.y0 + (fh * i) / ny;
    items.push({ t: 'line', x1: frame.x0, y1: gy, x2: frame.x0 - 2.5, y2: gy, w: 0.25 });
    items.push({ t: 'line', x1: frame.x1, y1: gy, x2: frame.x1 + 2.5, y2: gy, w: 0.25 });
  }
  for (let i = 0; i < ny; i++) {
    const cy = frame.y0 + (fh * (i + 0.5)) / ny + 0.8;
    const letter = String.fromCharCode(65 + i);
    items.push({ t: 'text', s: letter, x: frame.x0 - 12, y: cy, size: 1.8, anchor: 'middle' });
    items.push({ t: 'text', s: letter, x: frame.x1 + 2.5, y: cy, size: 1.8, anchor: 'middle' });
  }
}

/**
 * Standard three views plus an isometric view, at the largest standard scale
 * that fits. Third angle puts the top view above the front and the right view
 * to its right; first angle mirrors that: top below, right on the left.
 */
export function standardLayout(sheet: { w: number; h: number }, min: Vec3, max: Vec3, bottomReserve = 0, angle: 'first' | 'third' = 'third'): { scale: number; views: Omit<DrawingView, 'id'>[] } {
  const f = projectedSize('front', min, max), t = projectedSize('top', min, max), r = projectedSize('right', min, max), i = projectedSize('isometric', min, max);
  const c1 = Math.max(f[0], t[0]), c2 = Math.max(r[0], i[0]);
  const r1 = Math.max(t[1], i[1]), r2 = Math.max(f[1], r[1]);
  // Room around each view for its dimensions and label: left of a view for
  // its height dimension, below it for its width dimension and label (the
  // top row needs that room as much as the bottom one).
  const gap = 15;
  const top = 5, below = (3 * gap - top) / 2;
  const availW = sheet.w - 2 * MARGIN - 3 * gap;
  const availH = sheet.h - 2 * MARGIN - TITLE_H - bottomReserve - 3 * gap;
  const fit = Math.min(availW / Math.max(c1 + c2, 1e-6), availH / Math.max(r1 + r2, 1e-6));
  const scale = STANDARD_SCALES.find((s) => s <= fit) ?? STANDARD_SCALES[STANDARD_SCALES.length - 1];
  if (angle === 'first') {
    // Mirrored 180°: front above, top below; right view left, isometric right.
    const xLeft = MARGIN + gap + (c2 * scale) / 2;
    const xRight = MARGIN + 2 * gap + c2 * scale + (c1 * scale) / 2;
    const yTop = MARGIN + top + (r2 * scale) / 2;
    const yBottom = MARGIN + top + below + r2 * scale + (r1 * scale) / 2;
    return {
      scale,
      views: [
        { kind: 'front', x: xRight, y: yTop, hidden: true, dims: false },
        { kind: 'top', x: xRight, y: yBottom, hidden: true, dims: false },
        { kind: 'right', x: xLeft, y: yTop, hidden: true, dims: false },
        { kind: 'isometric', x: xLeft, y: yBottom, hidden: false, dims: false },
      ],
    };
  }
  const x1 = MARGIN + gap + (c1 * scale) / 2;
  const x2 = MARGIN + 2 * gap + c1 * scale + (c2 * scale) / 2;
  const y1 = MARGIN + top + (r1 * scale) / 2;
  const y2 = MARGIN + top + below + r1 * scale + (r2 * scale) / 2;
  return {
    scale,
    views: [
      { kind: 'front', x: x1, y: y2, hidden: true, dims: false },
      { kind: 'top', x: x1, y: y1, hidden: true, dims: false },
      { kind: 'right', x: x2, y: y2, hidden: true, dims: false },
      { kind: 'isometric', x: x2, y: y1, hidden: false, dims: false },
    ],
  };
}

// ---------- display list ----------

export interface ItemTransform {
  /** Clockwise sheet rotation in degrees, a multiple of 90. */
  angle: number;
  cx: number;
  cy: number;
}

export type Item =
  | { t: 'path'; d: string; tx: number; ty: number; s: number; w: number; dash?: number[]; fill?: string; fillGray?: number; view?: string; xf?: ItemTransform }
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; w: number; dash?: number[]; xf?: ItemTransform }
  | { t: 'rect'; x: number; y: number; w: number; h: number; sw: number; fill?: boolean; view?: string; xf?: ItemTransform }
  | { t: 'circle'; x: number; y: number; r: number; sw: number; xf?: ItemTransform }
  | { t: 'tri'; a: [number, number]; b: [number, number]; c: [number, number]; xf?: ItemTransform }
  | { t: 'text'; s: string; x: number; y: number; size: number; bold?: boolean; anchor?: 'start' | 'middle' | 'end'; rotate?: number; xf?: ItemTransform }
  | { t: 'image'; href: string; x: number; y: number; w: number; h: number; pxW: number; pxH: number; xf?: ItemTransform };

/** Applies a view's clockwise rotation to a sheet-space point. */
export function rotateItemPoint(x: number, y: number, xf?: ItemTransform): [number, number] {
  if (!xf || !xf.angle) return [x, y];
  const r = (xf.angle * Math.PI) / 180;
  const dx = x - xf.cx, dy = y - xf.cy;
  return [xf.cx + dx * Math.cos(r) - dy * Math.sin(r), xf.cy + dx * Math.sin(r) + dy * Math.cos(r)];
}

/** Per-view 2D annotations in model space, ready to be placed with the view. */
export interface ViewAnnotations {
  /** Circular edges facing the view: centre and radius in model millimetres. */
  circles: { x: number; y: number; r: number }[];
  /** Assembly balloons: the point to lead to, and the bill-of-materials item. */
  balloons: { x: number; y: number; item: number }[];
  /** Hole callouts (opt-in per view): centre and radius, with an optional label. */
  holes?: { x: number; y: number; r: number; label?: string }[];
}

export interface SheetInfo {
  partName: string;
  material: string;
  units: string;
  date: string;
  formatLength: (mm: number) => string;
  bom?: { item: number; part: string; description?: string; quantity: number; material: string }[];
  /** Flat-shaded triangles per view, already in the view's projection coordinates. */
  shaded?: Map<string, { d: string; gray: number }[]>;
  /** Annotations per view id (centre marks, balloons). */
  annotations?: Map<string, ViewAnnotations>;
  /** The assembly is shown exploded, so its isometric view says so. */
  exploded?: boolean;
  /** Total number of sheets and this sheet's 1-based index, for the GB title block. */
  sheetCount?: number;
  sheetIndex?: number;
}

export interface ViewFrame {
  id: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const MIN_TEXT = 1.8;
const VISIBLE_W = 0.35;
const HIDDEN_W = 0.18;
const THIN = 0.18;

/** Builds the sheet's display list. Also returns each view's frame on the sheet. */
export function buildSheet(d: DrawingDoc, projections: Map<string, ProjectionResult>, info: SheetInfo): { items: Item[]; frames: ViewFrame[]; w: number; h: number } {
  const { w, h } = sheetDims(d);
  const items: Item[] = [];
  const frames: ViewFrame[] = [];
  const style = resolveDrawingStyle(d.style);
  const frame = sheetFrame(d, w, h);
  if (frame.gb) {
    // The trim edge is a thin line; the frame itself is a heavy line 25 mm
    // from the binding edge and 5/10 mm from the other edges.
    items.push({ t: 'rect', x: 0, y: 0, w, h, sw: 0.25 });
    items.push({ t: 'rect', x: frame.x0, y: frame.y0, w: frame.x1 - frame.x0, h: frame.y1 - frame.y0, sw: 0.7 });
    zoneMarks(items, frame);
  } else {
    items.push({ t: 'rect', x: frame.x0, y: frame.y0, w: frame.x1 - frame.x0, h: frame.y1 - frame.y0, sw: 0.5 });
  }
  // Each view's paper scale: a detail view enlarges its source view's scale.
  const scales = new Map<string, number>();
  for (const v of d.views) {
    if (v.kind === 'detail' && v.detail) {
      const source = d.views.find((q) => q.id === v.detail!.source);
      const sourceScale = source ? (source.scale ?? d.scale) : d.scale;
      scales.set(v.id, sourceScale * Math.max(0.1, v.detail.scale || 1));
    } else {
      scales.set(v.id, v.scale ?? d.scale);
    }
  }
  // A detail view has no projection of its own: it clips and enlarges the
  // source view's projected curves around the detail circle.
  const detailProjections = new Map<string, ProjectionResult>();
  for (const v of d.views) {
    const detail = v.detail;
    if (v.kind !== 'detail' || !detail) continue;
    const source = projections.get(detail.source);
    if (!source?.bounds) continue;
    const visible = clipPathsToCircle(source.visible, detail.x, detail.y, detail.radius);
    const hidden = clipPathsToCircle(source.hidden, detail.x, detail.y, detail.radius);
    detailProjections.set(v.id, { id: v.id, visible: visible.paths, hidden: hidden.paths, bounds: visible.bounds });
  }
  const placed: { v: DrawingView; pr: ProjectionResult; tx: number; ty: number; f: ViewFrame; rf: ViewFrame; scale: number }[] = [];
  for (const v of d.views) {
    if (v.visible === false) continue;
    const pr = projections.get(v.id) ?? detailProjections.get(v.id);
    if (!pr || !pr.bounds) continue;
    const s = scales.get(v.id) ?? (v.scale ?? d.scale);
    const [bx0, by0, bx1, by1] = pr.bounds;
    const tx = v.x - (s * (bx0 + bx1)) / 2;
    const ty = v.y - (s * (by0 + by1)) / 2;
    const f = { id: v.id, x0: tx + bx0 * s, y0: ty + by0 * s, x1: tx + bx1 * s, y1: ty + by1 * s };
    const turned = ((v.rotation ?? 0) % 360 + 360) % 360;
    const hw = (f.x1 - f.x0) / 2, hh = (f.y1 - f.y0) / 2;
    const rf = turned === 90 || turned === 270
      ? { id: v.id, x0: v.x - hh, x1: v.x + hh, y0: v.y - hw, y1: v.y + hw }
      : f;
    frames.push(rf);
    placed.push({ v, pr, tx, ty, f, rf, scale: s });
  }
  // What a view label must stay clear of: every view with its dimensions,
  // the labels already placed and the title block.
  const taken: Box[] = placed.map(({ v, rf }) => (hasDims(v) ? [rf.x0 - DIM_LEFT, rf.y0, rf.x1, rf.y1 + DIM_BELOW] : [rf.x0, rf.y0, rf.x1, rf.y1]));
  if (d.showTitleBlock !== false) taken.push([frame.x1 - TITLE_W, frame.y1 - TITLE_H, frame.x1, frame.y1]);
  // Section views are lettered in the order they appear: A-A, B-B, ...
  let sectionLetter = 0;
  let detailLetter = 0;
  let auxLetter = 0;
  const letters = new Map<string, string>();
  for (const v of d.views) {
    if (v.kind === 'section') letters.set(v.id, String.fromCharCode(65 + sectionLetter++));
    else if (v.kind === 'detail') letters.set(v.id, String.fromCharCode(65 + detailLetter++));
    else if (v.kind === 'auxiliary') letters.set(v.id, String.fromCharCode(65 + auxLetter++));
  }
  for (const [i, { v, pr, tx, ty, f, rf, scale }] of placed.entries()) {
    const itemStart = items.length;
    let labelIndex = -1;
    const [bx0, by0, bx1, by1] = pr.bounds!;
    const display = viewDisplayStyle(v);
    const filled = display === 'shaded' || display === 'shadedEdges';
    const shade = info.shaded?.get(v.id);
    if (filled && shade?.length) {
      for (const t of shade) {
        items.push({ t: 'path', d: t.d, tx, ty, s: scale, w: 0, fill: `rgb(${Math.round(t.gray * 255)},${Math.round(t.gray * 255)},${Math.round(t.gray * 255)})`, fillGray: t.gray, view: v.id });
      }
    } else if (filled && pr.visible.length) {
      // A flat shaded fill stands in for Fusion's shaded view; joined subpaths
      // keep holes open through the even-odd rule.
      items.push({ t: 'path', d: pr.visible.join(' '), tx, ty, s: scale, w: 0, fill: '#d9dde3', view: v.id });
    }
    if (display === 'hidden' || display === 'wireframe') for (const p of pr.hidden) {
      items.push(display === 'wireframe'
        ? { t: 'path', d: p, tx, ty, s: scale, w: VISIBLE_W, view: v.id }
        : { t: 'path', d: p, tx, ty, s: scale, w: HIDDEN_W, dash: [1.6, 0.8], view: v.id });
    }
    if (display !== 'shaded') for (const p of pr.visible) items.push({ t: 'path', d: p, tx, ty, s: scale, w: VISIBLE_W, view: v.id });
    // The cut face of a section view is hatched; its outline is already drawn.
    if (v.kind === 'detail' && v.detail && v.showWindow !== false) {
      items.push({ t: 'circle', x: v.x, y: v.y, r: v.detail.radius * (scales.get(v.id) ?? d.scale), sw: 0.25 });
    }
    if (v.kind === 'section' && pr.section?.length) {
      const loops = parseLoops(pr.section).map((loop) => loop.map(([x, y]) => [tx + x * scale, ty + y * scale] as [number, number]));
      hatchLoops(items, loops, Math.max(1.6, 2.4 / Math.max(0.25, scale)));
    }
    for (const band of pr.breakBands ?? []) {
      if (band.orientation === 'horizontal') {
        for (const q of [band.start, band.end]) breakLine(items, true, [tx + q * scale, f.y0], [tx + q * scale, f.y1]);
      } else {
        for (const q of [band.start, band.end]) breakLine(items, false, [f.x0, ty + q * scale], [f.x1, ty + q * scale]);
      }
    }
    const { x0: fx0, x1: fx1, y0: fy0, y1: fy1 } = f;
    const letter = letters.get(v.id);
    const base = v.label?.trim() || (v.kind === 'section' && letter
      ? `${tr("SECTION")} ${letter}-${letter}`
      : v.kind === 'detail' && letter ? `${tr("DETAIL")} ${letter}`
        : v.kind === 'auxiliary' && letter ? `${tr("AUXILIARY")} ${letter}` : VIEW_LABELS[v.kind].toUpperCase());
    // An exploded assembly drawing marks the viewpoint that shows it.
    const shown = info.exploded && v.kind === 'isometric' ? `${base} (${tr("EXPLODED")})` : base;
    const scaled = v.kind === 'detail' && v.detail
      ? `${shown} (${scaleLabel(v.detail.scale)})`
      : v.scale != null && v.scale !== d.scale ? `${shown} (${scaleLabel(v.scale)})` : shown;
    const wantsLabel = viewHasLabel(v);
    if (wantsLabel) {
      const label = viewLabel(scaled, rf, hasDims(v), taken.filter((_, j) => j !== i), w, h);
      labelIndex = items.length;
      items.push(label.item);
      taken.push(label.box);
    }
    // Centre marks and balloons ride with the view's own scale and position.
    const annotations = info.annotations?.get(v.id);
    if (annotations?.circles.length) {
      for (const c of annotations.circles) {
        const cx = tx + c.x * scale;
        const cy = ty + c.y * scale;
        centerMark(items, cx, cy, c.r * scale);
      }
    }
    // Fusion-style hole callouts, when the view asks for them.
    for (const h of annotations?.holes ?? []) {
      holeCallout(items, tx + h.x * scale, ty + h.y * scale, h.r * scale, h.label ?? `Ø${info.formatLength(2 * h.r)}`, style);
    }
    if (annotations?.balloons.length) balloon(items, annotations.balloons, tx, ty, scale, f, w, h);
    if (hasDims(v)) {
      const widthFormat = v.dimFormats?.width;
      const heightFormat = v.dimFormats?.height;
      orthogonalDimension(
        items, [fx0, fy1], [fx1, fy1], 'horizontal', 8,
        dimensionValueLabel(info.formatLength(bx1 - bx0), widthFormat),
        widthFormat?.tolerance, info.formatLength, style,
      );
      orthogonalDimension(
        items, [fx0, fy0], [fx0, fy1], 'vertical', 8,
        dimensionValueLabel(info.formatLength(by1 - by0), heightFormat),
        heightFormat?.tolerance, info.formatLength, style,
      );
    }
    // Tolerance callouts on this view.
    for (const c of d.callouts ?? []) {
      if (c.view !== v.id) continue;
      calloutBox(items, [tx + c.p[0] * scale, ty + c.p[1] * scale], c.end ? [tx + c.end[0] * scale, ty + c.end[1] * scale] : undefined, c.text, style);
    }
    // GB/T 131 surface-roughness symbols on this view.
    for (const r of d.roughness ?? []) {
      if (r.view !== v.id) continue;
      surfaceFinish(items, [tx + r.p[0] * scale, ty + r.p[1] * scale], r.offset, r.end ? [tx + r.end[0] * scale, ty + r.end[1] * scale] : undefined, r.symbol, r.parameter, r.value, info.units, style);
    }
    // Datum feature symbols and feature-control frames on this view.
    for (const s of d.datums ?? []) {
      if (s.view !== v.id) continue;
      datumSymbol(items, [tx + s.p[0] * scale, ty + s.p[1] * scale], s.offset, s.end ? [tx + s.end[0] * scale, ty + s.end[1] * scale] : undefined, s.label, style);
    }
    for (const f of d.featureFrames ?? []) {
      if (f.view !== v.id) continue;
      featureFrame(items, [tx + f.p[0] * scale, ty + f.p[1] * scale], f.offset, f.end ? [tx + f.end[0] * scale, ty + f.end[1] * scale] : undefined, f, info.formatLength, style);
    }
    // Manually placed centrelines and centre marks.
    for (const c of d.centerlines ?? []) {
      if (c.view !== v.id) continue;
      centreline(items, [tx + c.a[0] * scale, ty + c.a[1] * scale], [tx + c.b[0] * scale, ty + c.b[1] * scale],
        c.kind ?? 'line', scale, style);
    }
    // Edge extensions carry a visible edge on past its end.
    for (const c of d.extensions ?? []) {
      if (c.view !== v.id) continue;
      items.push({ t: 'line', x1: tx + c.a[0] * scale, y1: ty + c.a[1] * scale, x2: tx + c.b[0] * scale, y2: ty + c.b[1] * scale, w: VISIBLE_W });
    }
    // Manual dimensions: true model lengths or radii, placed at their offset.
    for (const dim of d.dimensions ?? []) {
      if (dim.view !== v.id) continue;
      const kind = dim.kind ?? 'aligned';
      if (kind === 'angular' && dim.lines) {
        const l1: [number, number] = [tx + dim.lines[0].a[0] * scale, ty + dim.lines[0].a[1] * scale];
        const l2: [number, number] = [tx + dim.lines[0].b[0] * scale, ty + dim.lines[0].b[1] * scale];
        const l3: [number, number] = [tx + dim.lines[1].a[0] * scale, ty + dim.lines[1].a[1] * scale];
        const l4: [number, number] = [tx + dim.lines[1].b[0] * scale, ty + dim.lines[1].b[1] * scale];
        angularDimension(items, l1, l2, l3, l4, dim.offset, dim.sector ?? 0, dim.text?.trim() || '', style);
        continue;
      }
      if (kind === 'ordinate') {
        const axis = dim.ordinateAxis === 'y' ? 'y' : 'x';
        const length = Math.abs(axis === 'x' ? dim.b[0] - dim.a[0] : dim.b[1] - dim.a[1]);
        ordinateDimension(
          items,
          [tx + dim.a[0] * scale, ty + dim.a[1] * scale],
          [tx + dim.b[0] * scale, ty + dim.b[1] * scale],
          axis,
          dim.offset,
          dimensionValueLabel(info.formatLength(length), dim),
          dim.tolerance,
          info.formatLength,
          style,
        );
        continue;
      }
      if (kind === 'diameter' || kind === 'radius' || kind === 'jogged' || kind === 'arclength') {
        const radius = Math.hypot(dim.b[0] - dim.a[0], dim.b[1] - dim.a[1]);
        const measured = kind === 'arclength'
          ? info.formatLength(Math.PI * radius * 2)
          : info.formatLength(radius * (kind === 'diameter' ? 2 : 1));
        const prefix = kind === 'diameter' ? 'Ø' : kind === 'arclength' ? '⌒' : 'R';
        const text = dimensionValueLabel(measured, dim, prefix);
        radialDimension(
          items,
          [tx + dim.a[0] * scale, ty + dim.a[1] * scale],
          [tx + dim.b[0] * scale, ty + dim.b[1] * scale],
          kind === 'diameter' ? 'diameter' : kind === 'jogged' ? 'jogged' : 'radius',
          text,
          dim.offset,
          dim.tolerance,
          info.formatLength,
          style,
        );
        continue;
      }
      const p1: [number, number] = [tx + dim.a[0] * scale, ty + dim.a[1] * scale];
      const p2: [number, number] = [tx + dim.b[0] * scale, ty + dim.b[1] * scale];
      if (kind === 'horizontal' || kind === 'vertical') {
        const length = Math.abs(kind === 'horizontal' ? dim.b[0] - dim.a[0] : dim.b[1] - dim.a[1]);
        const measured = info.formatLength(length);
        orthogonalDimension(items, p1, p2, kind, dim.offset, dimensionValueLabel(measured, dim), dim.tolerance, info.formatLength, style, !!dim.breakLine, !!dim.flipArrows);
        continue;
      }
      const length = Math.hypot(dim.b[0] - dim.a[0], dim.b[1] - dim.a[1]);
      linearDimension(items, p1, p2, dim.offset, dimensionValueLabel(info.formatLength(length), dim), dim.tolerance, info.formatLength, style, !!dim.breakLine, !!dim.flipArrows);
    }
    // Breakout views: mask the front face inside the region, then show the
    // edges that were hidden behind it, closed by a Fusion-style boundary.
    for (const bo of v.breakouts ?? []) {
      const bx0 = Math.min(bo.x, bo.x + bo.w), bx1 = Math.max(bo.x, bo.x + bo.w);
      const by0 = Math.min(bo.y, bo.y + bo.h), by1 = Math.max(bo.y, bo.y + bo.h);
      const sx = tx + bx0 * scale, sy = ty + by0 * scale;
      const sw = (bx1 - bx0) * scale, sh = (by1 - by0) * scale;
      if (sw < 1 || sh < 1) continue;
      items.push({ t: 'rect', x: sx, y: sy, w: sw, h: sh, sw: 0, fill: true, view: v.id } as Item);
      for (const p of clipPathsToRect(pr.hidden, bx0, by0, bx1, by1))
        items.push({ t: 'path', d: p, tx, ty, s: scale, w: VISIBLE_W, view: v.id });
      items.push({ t: 'rect', x: sx, y: sy, w: sw, h: sh, sw: 0.35, view: v.id } as Item);
    }
    const angle = ((v.rotation ?? 0) % 360 + 360) % 360;
    if (angle) {
      const xf = { angle, cx: v.x, cy: v.y };
      for (let k = itemStart; k < items.length; k++) if (k !== labelIndex) items[k].xf = xf;
    }
  }
  // Free notes and leader text ride on sheet millimetres, not on a view.
  const placedById = new Map(placed.map((p) => [p.v.id, p]));
  for (const note of d.texts ?? []) {
    const leader = note.leader ? placedById.get(note.leader.view) : undefined;
    const at: [number, number] | null = leader && note.leader
      ? [leader.tx + note.leader.p[0] * leader.scale, leader.ty + note.leader.p[1] * leader.scale]
      : null;
    const turned = leader ? ((leader.v.rotation ?? 0) % 360 + 360) % 360 : 0;
    textNote(items, note, at && turned ? rotateItemPoint(at[0], at[1], { angle: turned, cx: leader!.v.x, cy: leader!.v.y }) : at, style);
  }
  // Revision clouds are sheet-space symbols and ignore view scale.
  for (const cloud of d.revisions ?? []) {
    revisionCloud(items, cloud.x, cloud.y, cloud.w, cloud.h, cloud.label, style);
  }
  // Weld symbols follow the view that carries the welded edge.
  for (const weld of d.welds ?? []) {
    const owner = placedById.get(weld.view);
    if (!owner) continue;
    const start = items.length;
    weldSymbol(items, [owner.tx + weld.p[0] * owner.scale, owner.ty + weld.p[1] * owner.scale], weld.offset,
      weld.end ? [owner.tx + weld.end[0] * owner.scale, owner.ty + weld.end[1] * owner.scale] : undefined,
      weld.type, weld.size, weld.length, style);
    const angle = ((owner.v.rotation ?? 0) % 360 + 360) % 360;
    if (angle) for (let k = start; k < items.length; k++) items[k].xf = { angle, cx: owner.v.x, cy: owner.v.y };
  }
  // Paper-space sketches: line work drawn directly on the sheet.
  for (const sketch of d.sketches ?? []) {
    for (const e of sketch.entities) {
      if (e.kind === 'line') {
        items.push({ t: 'line', x1: e.a[0], y1: e.a[1], x2: e.b[0], y2: e.b[1], w: style.lineWidth });
      } else if (e.kind === 'rectangle') {
        const x = Math.min(e.a[0], e.b[0]), y = Math.min(e.a[1], e.b[1]);
        items.push({ t: 'rect', x, y, w: Math.abs(e.b[0] - e.a[0]), h: Math.abs(e.b[1] - e.a[1]), sw: style.lineWidth });
      } else {
        items.push({ t: 'circle', x: e.c[0], y: e.c[1], r: e.r, sw: style.lineWidth });
      }
    }
  }
  for (const table of d.holeTables ?? []) holeTable(items, table, style);
  for (const image of d.images ?? []) items.push({ t: 'image', href: image.href, x: image.x, y: image.y, w: image.w, h: image.h, pxW: image.pxW, pxH: image.pxH });
  derivedMarkers(items, d, placed, letters, style);
  const notesLines = d.notes.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  // One note fits the title block cell; several become a notes list at the top left.
  if (notesLines.length > 1) notesBlock(items, d, frame);
  const showTitle = d.showTitleBlock !== false;
  let bottom = frame.y1 - (showTitle ? TITLE_H + 4 : 3);
  let bomHeight = 0;
  if (d.showBom !== false) {
    bomHeight = bomTable(items, frame, info.bom ?? [], bottom);
    if (bomHeight) bottom -= bomHeight + 3;
  }
  if (d.showRevisionTable === true) revisionTable(items, frame, d, info, bottom);
  if (showTitle) {
    if (frame.gb) gbTitleBlock(items, frame, d, info);
    else titleBlock(items, frame, d, info);
  }
  return { items, frames, w, h };
}

type Box = [x0: number, y0: number, x1: number, y1: number];

/** An ordinate dimension: a leader from the feature with its X or Y value from a datum. */
function ordinateDimension(
  items: Item[],
  datum: [number, number],
  target: [number, number],
  axis: 'x' | 'y',
  offset: number,
  text: string,
  tol: DrawingTolerance | undefined,
  formatValue: (mm: number) => string,
  style: ResolvedDrawingStyle,
) {
  const dist = Math.max(6, Math.abs(offset || 10));
  const horiz = axis === 'x';
  const out: [number, number] = horiz ? [0, -1] : [1, 0];
  const end: [number, number] = [target[0] + out[0] * dist, target[1] + out[1] * dist];
  const towards = (horiz ? datum[0] - target[0] : datum[1] - target[1]) >= 0 ? 1 : -1;
  const along: [number, number] = horiz ? [towards, 0] : [0, towards];
  const shoulder: [number, number] = [end[0] + along[0] * 4, end[1] + along[1] * 4];
  items.push({ t: 'line', x1: target[0], y1: target[1], x2: end[0], y2: end[1], w: style.lineWidth });
  items.push({ t: 'line', x1: end[0], y1: end[1], x2: shoulder[0], y2: shoulder[1], w: style.lineWidth });
  // A short tick where the ordinate line meets the feature.
  items.push({ t: 'line', x1: target[0] - (horiz ? 1.5 : 0), y1: target[1] - (horiz ? 0 : 1.5), x2: target[0] + (horiz ? 1.5 : 0), y2: target[1] + (horiz ? 0 : 1.5), w: style.lineWidth });
  const anchor = horiz ? (towards > 0 ? 'start' : 'end') : 'end';
  const lx = shoulder[0] + (horiz ? towards * 0.8 : -0.8);
  const ly = shoulder[1] - style.textHeight * 0.3;
  dimensionLabel(items, text, tol, formatValue, lx, ly, style.textHeight, anchor, horiz ? 0 : -90, style.lineGap);
}

/** A diameter callout led off a hole: leader, short shoulder and the text. */
function holeCallout(items: Item[], cx: number, cy: number, r: number, text: string, style: ResolvedDrawingStyle) {
  const ux = Math.SQRT1_2, uy = -Math.SQRT1_2;
  const x1 = cx + r * ux, y1 = cy + r * uy;
  const x2 = x1 + 8, y2 = y1 - 4;
  items.push({ t: 'line', x1, y1, x2, y2, w: style.lineWidth });
  items.push({ t: 'line', x1: x2, y1: y2, x2: x2 + 9, y2, w: style.lineWidth });
  items.push({ t: 'text', s: text, x: x2 + 1, y: y2 - 1, size: style.textHeight * 0.85, anchor: 'start' });
}

/** A GB leader arrowhead whose tip touches the feature. */
function leaderArrow(items: Item[], at: [number, number], end: [number, number], style: ResolvedDrawingStyle) {
  const dx = end[0] - at[0], dy = end[1] - at[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return;
  const ux = dx / len, uy = dy / len;
  const nx = -uy, ny = ux;
  const arrow = Math.max(style.arrowSize, style.textHeight * 0.9);
  const half = arrow / 3.2;
  items.push({
    t: 'tri',
    a: at,
    b: [at[0] - ux * arrow + nx * half, at[1] - uy * arrow + ny * half],
    c: [at[0] - ux * arrow - nx * half, at[1] - uy * arrow - ny * half],
  });
}

/** The free end of a leader: the clicked point, or the legacy fixed offset. */
function annotationEnd(at: [number, number], offset: number, end?: [number, number]): [number, number] {
  if (end) {
    const dx = end[0] - at[0], dy = end[1] - at[1];
    if (Math.hypot(dx, dy) >= 2) return end;
  }
  const dist = Math.max(8, Math.abs(offset || 10));
  const sign = offset < 0 ? -1 : 1;
  return [at[0] + sign * dist * 0.62, at[1] - sign * dist * 0.78];
}

/** A framed tolerance note led to the measured point. */
function calloutBox(items: Item[], at: [number, number], end: [number, number] | undefined, text: string, style: ResolvedDrawingStyle) {
  const size = style.textHeight * 0.92;
  const wid = textWidth(text, size) + 4;
  const h = Math.max(6, size * 2.3);
  const target = annotationEnd(at, 19, end);
  const x = target[0] >= at[0] ? target[0] : target[0] - wid;
  const y = target[1] - h / 2;
  const edge: [number, number] = [target[0] >= at[0] ? x : x + wid, target[1]];
  items.push({ t: 'line', x1: at[0], y1: at[1], x2: edge[0], y2: edge[1], w: style.lineWidth });
  leaderArrow(items, at, edge, style);
  items.push({ t: 'rect', x, y, w: wid, h, sw: Math.max(style.lineWidth, 0.25) });
  items.push({ t: 'text', s: text, x: x + wid / 2, y: y + h * 0.7, size, anchor: 'middle' });
}

/** Longest line width of a text note, used for hit testing. */
export function noteWidth(text: string, size: number): number {
  return Math.max(...text.split(/\r?\n/).map((line) => textWidth(line, size)), size * 2);
}

/** A free text note, with an optional leader to a projected point. */
function textNote(items: Item[], note: DrawingText, at: [number, number] | null, style: ResolvedDrawingStyle) {
  const size = Math.max(1.5, Math.min(20, note.height ?? style.textHeight));
  const lines = note.text.split(/\r?\n/);
  const lineH = size * 1.45;
  const rad = ((note.angle ?? 0) * Math.PI) / 180;
  if (at) {
    items.push({ t: 'line', x1: at[0], y1: at[1], x2: note.x, y2: note.y, w: style.lineWidth });
    leaderArrow(items, at, [note.x, note.y], style);
  }
  for (const [i, line] of lines.entries()) {
    if (!line) continue;
    items.push({
      t: 'text', s: line,
      x: note.x + i * lineH * Math.sin(rad),
      y: note.y + i * lineH * Math.cos(rad),
      size, rotate: note.angle ? -note.angle : undefined, bold: note.bold,
    });
  }
}

/** A revision cloud: a rectangle blown out into scalloped arcs. */
function revisionCloud(items: Item[], x: number, y: number, w: number, h: number, label: string | undefined, style: ResolvedDrawingStyle) {
  const depth = Math.max(1.6, Math.min(3.2, Math.min(w, h) / 8));
  const d: string[] = [];
  const edge = (x0: number, y0: number, x1: number, y1: number, cx: number, cy: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n, tm = (t0 + t1) / 2;
      const ax = x0 + (x1 - x0) * t0, ay = y0 + (y1 - y0) * t0;
      const bx = x0 + (x1 - x0) * t1, by = y0 + (y1 - y0) * t1;
      if (i === 0 && !d.length) d.push(`M${ax.toFixed(3)} ${ay.toFixed(3)}`);
      d.push(`Q${(x0 + (x1 - x0) * tm + cx).toFixed(3)} ${(y0 + (y1 - y0) * tm + cy).toFixed(3)} ${bx.toFixed(3)} ${by.toFixed(3)}`);
    }
  };
  edge(x, y, x + w, y, 0, -depth, Math.max(2, Math.round(w / 6)));
  edge(x + w, y, x + w, y + h, depth, 0, Math.max(2, Math.round(h / 6)));
  edge(x + w, y + h, x, y + h, 0, depth, Math.max(2, Math.round(w / 6)));
  edge(x, y + h, x, y, -depth, 0, Math.max(2, Math.round(h / 6)));
  items.push({ t: 'path', d: d.join(''), tx: 0, ty: 0, s: 1, w: style.lineWidth });
  if (label) items.push({ t: 'text', s: label, x: x + w + 2, y: y + style.textHeight * 0.8, size: style.textHeight * 0.9 });
}

/** An ISO weld symbol: leader, horizontal reference line and the weld glyph. */
function weldSymbol(
  items: Item[],
  at: [number, number],
  offset: number,
  end: [number, number] | undefined,
  type: DrawingWeldType,
  size: number | undefined,
  length: number | undefined,
  style: ResolvedDrawingStyle,
) {
  const target = annotationEnd(at, offset || 15, end);
  const side = target[0] >= at[0] ? 1 : -1;
  const text = Math.max(1.5, style.textHeight * 0.85);
  const refEnd: [number, number] = [target[0] + side * 18, target[1]];
  items.push({ t: 'line', x1: at[0], y1: at[1], x2: target[0], y2: target[1], w: style.lineWidth });
  leaderArrow(items, at, target, style);
  items.push({ t: 'line', x1: target[0], y1: target[1], x2: refEnd[0], y2: refEnd[1], w: style.lineWidth });
  const sx = target[0] + side * 9;
  if (type === 'fillet') {
    items.push({ t: 'tri', a: [sx - 3, target[1] - 0.2], b: [sx + 3, target[1] - 0.2], c: [sx, target[1] - 4.2] });
  } else if (type === 'square') {
    items.push({ t: 'rect', x: sx - 2.6, y: target[1] - 4.2, w: 5.2, h: 4, sw: style.lineWidth });
  } else if (type === 'groove') {
    items.push({ t: 'path', d: `M${sx - 3} ${target[1]}L${sx} ${target[1] + 3.2}L${sx + 3} ${target[1]}`, tx: 0, ty: 0, s: 1, w: style.lineWidth });
  } else {
    items.push({ t: 'line', x1: sx, y1: target[1] - 4.2, x2: sx, y2: target[1] + 0.2, w: style.lineWidth });
    items.push({ t: 'line', x1: sx - 3.2, y1: target[1] - 4.2, x2: sx + 3.2, y2: target[1] - 4.2, w: style.lineWidth });
  }
  if (size != null) items.push({ t: 'text', s: String(size), x: target[0] + side * 1.5, y: target[1] - 2, size: text });
  if (length != null) items.push({ t: 'text', s: `-${length}`, x: target[0] + side * 13.5, y: target[1] - 2, size: text });
}

export function weldPreviewItems(at: [number, number], offset: number, style: ResolvedDrawingStyle, end?: [number, number]): Item[] {
  const items: Item[] = [];
  weldSymbol(items, at, offset, end, 'fillet', 5, undefined, style);
  return items;
}

export function textPreviewItems(at: [number, number], style: ResolvedDrawingStyle): Item[] {
  const size = style.textHeight;
  return [
    { t: 'line', x1: at[0], y1: at[1] - size * 0.2, x2: at[0] + size * 4.4, y2: at[1] - size * 0.2, w: style.lineWidth, dash: [1.6, 0.8] },
    { t: 'text', s: tr("Text"), x: at[0], y: at[1], size },
  ];
}

/**
 * A GB/T 131 surface-texture symbol. The two unequal legs meet at the apex on
 * a 60° angle; its complete form adds a horizontal line along the top of the
 * long leg, with the parameter above it. A short cross-bar marks required
 * material removal, a circle marks removal prohibited.
 */
function surfaceFinish(
  items: Item[],
  at: [number, number],
  offset: number,
  end: [number, number] | undefined,
  symbol: DrawingRoughnessSymbol,
  parameter: 'Ra' | 'Rz',
  value: number,
  units: string,
  style: ResolvedDrawingStyle,
) {
  const apex = annotationEnd(at, offset, end);
  const h = Math.max(2.5, style.textHeight);
  const h1 = h * 1.4; // short leg, GB/T 131 table A.1
  const h2 = h * 3; // long leg
  const run = 1 / Math.sqrt(3); // 60° to the surface
  const short: [number, number] = [apex[0] - h1 * run, apex[1] - h1];
  const top: [number, number] = [apex[0] + h2 * run, apex[1] - h2];
  const stroke = Math.max(style.lineWidth * 1.6, 0.25);
  items.push({ t: 'line', x1: at[0], y1: at[1], x2: apex[0], y2: apex[1], w: style.lineWidth });
  leaderArrow(items, at, apex, style);
  items.push({ t: 'line', x1: apex[0], y1: apex[1], x2: short[0], y2: short[1], w: stroke });
  items.push({ t: 'line', x1: apex[0], y1: apex[1], x2: top[0], y2: top[1], w: stroke });
  if (symbol === 'material') {
    // The removal bar crosses the long leg at the short-leg height.
    const yBar = apex[1] - h1;
    const xBar = apex[0] + h1 * run;
    items.push({ t: 'line', x1: xBar - h * 0.55, y1: yBar, x2: xBar + h * 0.85, y2: yBar, w: stroke });
  }
  if (symbol === 'prohibited') {
    const centreY = apex[1] - h1 * 0.55;
    items.push({ t: 'circle', x: apex[0], y: centreY, r: h1 * 0.48, sw: stroke });
  }
  const display = units === 'in' ? value / 0.0254 : value;
  const number = String(Number(display.toFixed(2)));
  const label = `${parameter} ${number}${units === 'in' ? ' µin' : ''}`;
  // A complete symbol carries the value on a horizontal line along the long leg.
  const size = h;
  const lineLen = Math.max(8, textWidth(label, size) + 2);
  items.push({ t: 'line', x1: top[0], y1: top[1], x2: top[0] + lineLen, y2: top[1], w: stroke });
  items.push({ t: 'text', s: label, x: top[0] + 1, y: top[1] - h * 0.35, size, anchor: 'start' });
}

/** A GB/T 1182 datum feature symbol: filled triangle on the surface, leader and lettered box. */
function datumSymbol(items: Item[], at: [number, number], offset: number, end: [number, number] | undefined, label: string, style: ResolvedDrawingStyle) {
  const box = Math.max(8, style.textHeight * 3);
  const target = annotationEnd(at, offset || 12, end);
  const dx = target[0] - at[0], dy = target[1] - at[1];
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist, uy = dy / dist;
  const height = Math.max(4, style.textHeight * 1.8);
  const halfBase = height / Math.sqrt(3);
  const nx = -uy, ny = ux;
  // ISO 5459: the triangle's base rests on the datum surface and its apex
  // carries the leader; the old shape pointed the tip into the surface.
  const apex: [number, number] = [at[0] + ux * height, at[1] + uy * height];
  items.push({ t: 'tri', a: apex, b: [at[0] + nx * halfBase, at[1] + ny * halfBase], c: [at[0] - nx * halfBase, at[1] - ny * halfBase] });
  const right = target[0] >= at[0];
  const boxX = right ? target[0] : target[0] - box;
  const edge: [number, number] = [target[0], target[1]];
  items.push({ t: 'line', x1: apex[0], y1: apex[1], x2: edge[0], y2: edge[1], w: style.lineWidth });
  items.push({ t: 'rect', x: boxX, y: target[1] - box / 2, w: box, h: box, sw: Math.max(style.lineWidth, 0.25) });
  const letter = Math.max(style.textHeight * 1.3, 2.6);
  items.push({ t: 'text', s: label, x: boxX + box / 2, y: target[1] + letter * 0.35, size: letter, bold: true, anchor: 'middle' });
}

interface FrameRow {
  tolerance: number;
  diameter?: boolean;
  datum?: string;
  modifier?: DrawingGdtModifier;
  datumModifier?: DrawingDatumModifier;
}

interface FrameLike extends FrameRow {
  symbol: DrawingGdtSymbol;
  rows?: FrameRow[];
}

/** A circled material-condition or projected-tolerance symbol. */
function modifierMark(items: Item[], kind: DrawingGdtModifier | DrawingDatumModifier, cx: number, cy: number, r = 2.1) {
  const letter = kind === 'maximum' ? 'M' : kind === 'minimum' ? 'L' : 'P';
  items.push({ t: 'circle', x: cx, y: cy, r, sw: 0.2 });
  items.push({ t: 'text', s: letter, x: cx, y: cy + r * 0.43, size: r * 1.1, bold: true, anchor: 'middle' });
}

/** A feature-control frame, optionally with a second toleranced row. */
function featureFrame(
  items: Item[],
  at: [number, number],
  offset: number,
  end: [number, number] | undefined,
  f: FrameLike,
  formatValue: (mm: number) => string,
  style: ResolvedDrawingStyle,
) {
  const target = annotationEnd(at, offset || 12, end);
  const rows = [f, ...(f.rows ?? [])];
  const size = style.textHeight * 0.96;
  const h = Math.round(Math.max(8, style.textHeight * 3.1) * 2) / 2;
  const w1 = Math.max(10, h + 2);
  const markR = Math.max(2.1, style.textHeight * 0.81);
  const maxDatums = Math.max(0, ...rows.map((row) => (row.datum ?? '').split('|').filter((s) => s.trim()).slice(0, 3).length));
  const dw = rows.some((row) => row.datumModifier) ? 12 : 8;
  const labels = rows.map((row) => `${row.diameter ? 'Ø' : ''}${formatValue(row.tolerance)}`);
  const w2 = Math.max(16, ...labels.map((label, i) => textWidth(label, size) + (rows[i].modifier ? markR * 3.3 : 0) + 6));
  const total = w1 + w2 + maxDatums * dw;
  const boxH = h * rows.length;
  const right = target[0] >= at[0];
  const x = right ? target[0] : target[0] - total;
  const y = target[1] - boxH / 2;
  const edge: [number, number] = [right ? x : x + total, target[1]];
  items.push({ t: 'line', x1: at[0], y1: at[1], x2: edge[0], y2: edge[1], w: style.lineWidth });
  leaderArrow(items, at, edge, style);
  items.push({ t: 'rect', x, y, w: total, h: boxH, sw: Math.max(style.lineWidth, 0.25) });
  items.push({ t: 'line', x1: x + w1, y1: y, x2: x + w1, y2: y + boxH, w: Math.max(style.lineWidth, 0.25) });
  gdtIcon(items, f.symbol, x + w1 / 2, y + boxH / 2);
  rows.forEach((row, i) => {
    const top = y + i * h;
    if (i) items.push({ t: 'line', x1: x + w1, y1: top, x2: x + total, y2: top, w: Math.max(style.lineWidth, 0.25) });
    items.push({ t: 'line', x1: x + w1 + w2, y1: top, x2: x + w1 + w2, y2: top + h, w: Math.max(style.lineWidth, 0.25) });
    for (let j = 1; j < maxDatums; j++) {
      const dx = x + w1 + w2 + j * dw;
      items.push({ t: 'line', x1: dx, y1: top, x2: dx, y2: top + h, w: Math.max(style.lineWidth, 0.25) });
    }
    const cy = top + h / 2;
    const tolX = x + w1 + w2 / 2;
    const label = labels[i];
    items.push({ t: 'text', s: label, x: tolX, y: cy + size * 0.56, size, anchor: 'middle' });
    if (row.modifier) modifierMark(items, row.modifier, tolX + textWidth(label, size) / 2 + markR * 1.3, cy, markR);
    const datums = (row.datum ?? '').split('|').map((s) => s.trim()).filter(Boolean).slice(0, 3);
    datums.forEach((d, j) => {
      const cx = x + w1 + w2 + j * dw + dw / 2;
      const letter = size * 1.15;
      items.push({ t: 'text', s: d, x: row.datumModifier ? cx - 1.6 : cx, y: cy + letter * 0.5, size: letter, bold: true, anchor: 'middle' });
      if (row.datumModifier) modifierMark(items, row.datumModifier, cx + 2.6, cy, markR);
    });
  });
}
/** Ghost of a callout at the point a click will attach it to. */
export function calloutPreviewItems(at: [number, number], text: string, style: ResolvedDrawingStyle, end?: [number, number]): Item[] {
  const items: Item[] = [];
  calloutBox(items, at, end, text, style);
  return items;
}

/** Ghost of a surface-roughness symbol, matching the one a click adds. */
export function roughnessPreviewItems(at: [number, number], offset: number, style: ResolvedDrawingStyle, end?: [number, number]): Item[] {
  const items: Item[] = [];
  surfaceFinish(items, at, offset, end, 'material', 'Ra', 3.2, 'mm', style);
  return items;
}

/** Ghost of a datum feature symbol, matching the one a click adds. */
export function datumPreviewItems(at: [number, number], offset: number, label: string, style: ResolvedDrawingStyle, end?: [number, number]): Item[] {
  const items: Item[] = [];
  datumSymbol(items, at, offset, end, label, style);
  return items;
}

/** Ghost of a feature-control frame, matching the one a click adds. */
export function framePreviewItems(at: [number, number], offset: number, style: ResolvedDrawingStyle, end?: [number, number]): Item[] {
  const items: Item[] = [];
  featureFrame(items, at, offset, end, { symbol: 'position', tolerance: 0.2, diameter: true, datum: 'A' }, String, style);
  return items;
}

function gdtIcon(items: Item[], kind: DrawingGdtSymbol, cx: number, cy: number) {
  const w = 0.3;
  const line = (x1: number, y1: number, x2: number, y2: number) => items.push({ t: 'line', x1, y1, x2, y2, w });
  switch (kind) {
    case 'straightness':
      line(cx - 2.5, cy, cx + 2.5, cy);
      break;
    case 'flatness':
      line(cx - 2.5, cy + 1.4, cx - 1.2, cy - 1.4);
      line(cx - 1.2, cy - 1.4, cx + 2.5, cy - 1.4);
      line(cx + 2.5, cy - 1.4, cx + 1.2, cy + 1.4);
      line(cx + 1.2, cy + 1.4, cx - 2.5, cy + 1.4);
      break;
    case 'circularity':
      items.push({ t: 'circle', x: cx, y: cy, r: 2.2, sw: w });
      break;
    case 'cylindricity':
      items.push({ t: 'circle', x: cx, y: cy, r: 2.0, sw: w });
      line(cx - 2.5, cy - 2.3, cx - 2.5, cy + 2.3);
      line(cx + 2.5, cy - 2.3, cx + 2.5, cy + 2.3);
      break;
    case 'perpendicularity':
      line(cx + 1.6, cy - 2.4, cx + 1.6, cy + 2.4);
      line(cx - 2.4, cy + 1.6, cx + 2.4, cy + 1.6);
      break;
    case 'parallelism':
      line(cx - 2.2, cy + 1.6, cx + 0.2, cy - 1.6);
      line(cx + 0.2, cy + 1.6, cx + 2.6, cy - 1.6);
      break;
    case 'position':
      items.push({ t: 'circle', x: cx, y: cy, r: 2.0, sw: w });
      line(cx - 2.7, cy, cx + 2.7, cy);
      line(cx, cy - 2.7, cx, cy + 2.7);
      break;
    case 'concentricity':
      items.push({ t: 'circle', x: cx, y: cy, r: 2.2, sw: w });
      items.push({ t: 'circle', x: cx, y: cy, r: 1.1, sw: w });
      break;
  }
}

/** The two points where an infinite line crosses a rectangle, if it does. */
function lineRect(
  cx: number, cy: number, dx: number, dy: number,
  x0: number, y0: number, x1: number, y1: number,
): [[number, number], [number, number]] | null {
  const hits: [number, number][] = [];
  if (Math.abs(dx) > 1e-9) {
    for (const x of [x0, x1]) {
      const t = (x - cx) / dx, y = cy + dy * t;
      if (y >= y0 - 1e-6 && y <= y1 + 1e-6) hits.push([x, y]);
    }
  }
  if (Math.abs(dy) > 1e-9) {
    for (const y of [y0, y1]) {
      const t = (y - cy) / dy, x = cx + dx * t;
      if (x >= x0 - 1e-6 && x <= x1 + 1e-6) hits.push([x, y]);
    }
  }
  const unique = hits.filter((p, i) => hits.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-5) === i);
  if (unique.length < 2) return null;
  unique.sort((a, b) => ((a[0] - cx) * dx + (a[1] - cy) * dy) - ((b[0] - cx) * dx + (b[1] - cy) * dy));
  return [unique[0], unique[unique.length - 1]];
}

/**
 * Source-view marks for derived views: the cutting line, arrows and A-A
 * lettering for a section, and the circled window for a detail.
 */
function derivedMarkers(
  items: Item[],
  d: DrawingDoc,
  placed: { v: DrawingView; tx: number; ty: number; f: ViewFrame; scale: number }[],
  letters: Map<string, string>,
  style: ResolvedDrawingStyle,
) {
  const byId = new Map(placed.map((p) => [p.v.id, p]));
  for (const v of d.views) {
    if (v.kind === 'section' && v.section?.source) {
      const src = byId.get(v.section.source);
      const letter = letters.get(v.id) ?? 'A';
      if (!src) continue;
      const sec = v.section;
      if (sec.axis !== 'x' && sec.axis !== 'y' && sec.angle == null) continue;
      const w = Math.max(style.lineWidth, 0.18);
      const endW = Math.max(style.lineWidth * 3, 0.6);
      const arrow = Math.max(2.5, style.arrowSize);
      const dir = sec.flip ? -1 : 1;
      const labelSize = Math.max(3, style.textHeight * 1.2);
      if (sec.angle != null && sec.at) {
        // An oblique cutting line runs through its picked point at any angle.
        const rad = (sec.angle * Math.PI) / 180;
        const cx = src.v.x + sec.at[0] * src.scale;
        const cy = src.v.y - sec.at[1] * src.scale;
        const dx = Math.cos(rad), dy = -Math.sin(rad);
        const x0 = src.f.x0 - 4, y0 = src.f.y0 - 4, x1 = src.f.x1 + 4, y1 = src.f.y1 + 4;
        const ends = lineRect(cx, cy, dx, dy, x0, y0, x1, y1) ?? [[cx - dx * 40, cy - dy * 40], [cx + dx * 40, cy + dy * 40]];
        const endLen = Math.min(8, Math.max(4, Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]) * 0.18));
        items.push({ t: 'line', x1: ends[0][0], y1: ends[0][1], x2: ends[1][0], y2: ends[1][1], w, dash: [6, 2, 1.5, 2] });
        for (const [i, e] of ends.entries()) {
          const toward = i === 0 ? 1 : -1;
          items.push({ t: 'line', x1: e[0], y1: e[1], x2: e[0] + dx * endLen * toward, y2: e[1] + dy * endLen * toward, w: endW });
          const ax = (sec.arrow?.[0] ?? -dy) * dir, ay = -(sec.arrow?.[1] ?? dx) * dir;
          items.push({ t: 'line', x1: e[0], y1: e[1], x2: e[0] + ax * arrow, y2: e[1] + ay * arrow, w });
          items.push({
            t: 'tri',
            a: [e[0] + ax * arrow, e[1] + ay * arrow],
            b: [e[0] - ay * 1.1, e[1] + ax * 1.1],
            c: [e[0] + ay * 1.1, e[1] - ax * 1.1],
          });
          items.push({ t: 'text', s: letter, x: e[0] + ax * (arrow + 1.5), y: e[1] + ay * (arrow + 1.5), size: labelSize, anchor: 'middle' });
        }
      } else if (sec.axis === 'x') {
        const x = src.v.x + sec.offset * src.scale;
        const y0 = src.f.y0 - 4;
        const y1 = src.f.y1 + 4;
        const endLen = Math.min(8, Math.max(4, (y1 - y0) * 0.18));
        items.push({ t: 'line', x1: x, y1: y0, x2: x, y2: y1, w, dash: [6, 2, 1.5, 2] });
        items.push({ t: 'line', x1: x, y1: y0, x2: x, y2: y0 + endLen, w: endW });
        items.push({ t: 'line', x1: x, y1: y1, x2: x, y2: y1 - endLen, w: endW });
        for (const y of [y0, y1]) {
          items.push({ t: 'line', x1: x, y1: y, x2: x + dir * arrow, y2: y, w });
          items.push({
            t: 'tri',
            a: [x + dir * arrow, y],
            b: [x, y - 1.1],
            c: [x, y + 1.1],
          });
        }
        items.push({ t: 'text', s: letter, x: x + dir * (arrow + 1.5), y: y0, size: labelSize, anchor: 'middle' });
        items.push({ t: 'text', s: letter, x: x + dir * (arrow + 1.5), y: y1, size: labelSize, anchor: 'middle' });
      } else {
        const y = src.v.y - sec.offset * src.scale;
        const x0 = src.f.x0 - 4;
        const x1 = src.f.x1 + 4;
        const endLen = Math.min(8, Math.max(4, (x1 - x0) * 0.18));
        items.push({ t: 'line', x1: x0, y1: y, x2: x1, y2: y, w, dash: [6, 2, 1.5, 2] });
        items.push({ t: 'line', x1: x0, y1: y, x2: x0 + endLen, y2: y, w: endW });
        items.push({ t: 'line', x1: x1, y1: y, x2: x1 - endLen, y2: y, w: endW });
        const screenDir = sec.flip ? 1 : -1;
        for (const x of [x0, x1]) {
          items.push({ t: 'line', x1: x, y1: y, x2: x, y2: y + screenDir * arrow, w });
          items.push({
            t: 'tri',
            a: [x, y + screenDir * arrow],
            b: [x - 1.1, y],
            c: [x + 1.1, y],
          });
        }
        items.push({ t: 'text', s: letter, x: x0, y: y + screenDir * (arrow + 1.5), size: labelSize, anchor: 'middle' });
        items.push({ t: 'text', s: letter, x: x1, y: y + screenDir * (arrow + 1.5), size: labelSize, anchor: 'middle' });
      }
    }
    if (v.kind === 'detail' && v.detail) {
      const src = byId.get(v.detail.source);
      if (!src) continue;
      const cx = src.tx + v.detail.x * src.scale;
      const cy = src.ty + v.detail.y * src.scale;
      const r = v.detail.radius * src.scale;
      items.push({ t: 'circle', x: cx, y: cy, r, sw: 0.3 });
      const letter = letters.get(v.id) ?? 'A';
      items.push({
        t: 'text', s: letter, x: cx - r, y: cy - r - 2, size: Math.max(3, style.textHeight * 1.2),
        anchor: 'start',
      });
    }
  }
}

/** Text after a dimension value: fit class and upper/lower deviations. */
/**
 * Prints a dimension value with its optional symbol prefix and text override.
 * Missing or blank fields keep the measured value and the default prefix.
 */
export function dimensionValueLabel(
  measured: string,
  format: Pick<DrawingDimensionFormat, 'prefix' | 'text'> | undefined,
  defaultPrefix = '',
): string {
  const value = format?.text?.trim() || measured;
  const prefix = (format?.prefix ?? defaultPrefix).trim();
  return `${prefix}${value}`;
}

export function toleranceSuffix(tol: DrawingTolerance | undefined, formatValue: (mm: number) => string): string {
  if (!tol) return '';
  let out = '';
  const fit = tol.fit?.trim();
  if (fit) out += ` ${fit}`;
  const upper = tol.upper;
  const lower = tol.lower;
  // Two equal and opposite deviations are the usual symmetric tolerance.
  if (upper != null && lower != null && Math.abs(upper + lower) < 1e-9) {
    if (Math.abs(upper) > 1e-9) out += ` ±${formatValue(Math.abs(upper))}`;
  } else {
    if (upper != null) out += ` ${upper >= 0 ? '+' : ''}${formatValue(upper)}`;
    if (lower != null) out += `/${lower >= 0 ? '+' : ''}${formatValue(lower)}`;
  }
  return out;
}

/** Where a dimension's value sits relative to the point it is drawn at. */
type DimensionAnchor = 'start' | 'middle' | 'end';

/**
 * Draws a dimension value and its tolerance. Equal upper/lower deviations
 * stay on the line as ±; unequal ones are stacked to GB style, with the
 * deviation block laid out along the text direction so vertical dimensions
 * rotate correctly.
 */
function dimensionLabel(
  items: Item[],
  text: string,
  tol: DrawingTolerance | undefined,
  formatValue: (mm: number) => string,
  x: number,
  y: number,
  size: number,
  anchor: DimensionAnchor = 'middle',
  rotate = 0,
  gap = 1.2,
) {
  const fit = tol?.fit?.trim() ?? '';
  const upper = tol?.upper;
  const lower = tol?.lower;
  let main = `${text}${fit ? ` ${fit}` : ''}`;
  const symmetric = upper != null && lower != null && Math.abs(upper + lower) < 1e-9;
  if (symmetric) {
    if (Math.abs(upper) > 1e-9) main += ` ±${formatValue(Math.abs(upper))}`;
    items.push({ t: 'text', s: main, x, y, size, anchor, rotate: rotate || undefined });
    return;
  }
  if (upper == null && lower == null) {
    items.push({ t: 'text', s: main, x, y, size, anchor, rotate: rotate || undefined });
    return;
  }
  const upperText = upper == null ? '' : `${upper >= 0 ? '+' : ''}${formatValue(upper)}`;
  const lowerText = lower == null ? '' : `${lower >= 0 ? '+' : ''}${formatValue(lower)}`;
  const tolSize = Math.max(1.6, size * 0.62);
  const mainW = textWidth(main, size);
  const tolW = Math.max(upperText ? textWidth(upperText, tolSize) : 0, lowerText ? textWidth(lowerText, tolSize) : 0);
  const total = mainW + (tolW ? gap + tolW : 0);
  // Text runs along `right`; `up` points above the glyphs. Works for any
  // angle, so slanted and vertical dimensions rotate their tolerances too.
  const rad = (rotate * Math.PI) / 180;
  const right: [number, number] = [Math.cos(rad), Math.sin(rad)];
  const up: [number, number] = [Math.sin(rad), -Math.cos(rad)];
  let at: [number, number];
  let tolAt: [number, number];
  let tolAnchor: DimensionAnchor;
  if (anchor === 'middle') {
    at = [x - right[0] * total / 2, y - right[1] * total / 2];
    tolAt = [at[0] + right[0] * (mainW + gap), at[1] + right[1] * (mainW + gap)];
    tolAnchor = 'start';
  } else if (anchor === 'start') {
    at = [x, y];
    tolAt = [x + right[0] * (mainW + gap), y + right[1] * (mainW + gap)];
    tolAnchor = 'start';
  } else {
    at = [x, y];
    tolAt = [x - right[0] * gap, y - right[1] * gap];
    tolAnchor = 'end';
  }
  items.push({ t: 'text', s: main, x: at[0], y: at[1], size, anchor: anchor === 'middle' ? 'start' : anchor, rotate: rotate || undefined });
  const step = Math.max(1.8, size * 0.9);
  if (upperText) {
    items.push({ t: 'text', s: upperText, x: tolAt[0] + up[0] * step, y: tolAt[1] + up[1] * step, size: tolSize, anchor: tolAnchor, rotate: rotate || undefined });
  }
  if (lowerText) {
    items.push({ t: 'text', s: lowerText, x: tolAt[0] - up[0] * step, y: tolAt[1] - up[1] * step, size: tolSize, anchor: tolAnchor, rotate: rotate || undefined });
  }
}

/** Draws a short zigzag break across a dimension line at its midpoint. */
function dimensionBreak(items: Item[], at: [number, number], ux: number, uy: number, nx: number, ny: number, w: number) {
  const half = 2.4, amp = 0.9;
  const a: [number, number] = [at[0] - ux * half, at[1] - uy * half];
  const b: [number, number] = [at[0] + ux * half, at[1] + uy * half];
  const zig: [number, number][] = [
    [a[0] - nx * amp, a[1] - ny * amp],
    [at[0] - ux * half * 0.35, at[1] - uy * half * 0.35],
    [at[0] + ux * half * 0.35, at[1] + uy * half * 0.35],
    [b[0] + nx * amp, b[1] + ny * amp],
  ];
  items.push({ t: 'line', x1: a[0], y1: a[1], x2: zig[0][0], y2: zig[0][1], w });
  items.push({ t: 'line', x1: zig[0][0], y1: zig[0][1], x2: zig[1][0], y2: zig[1][1], w });
  items.push({ t: 'line', x1: zig[1][0], y1: zig[1][1], x2: zig[2][0], y2: zig[2][1], w });
  items.push({ t: 'line', x1: zig[2][0], y1: zig[2][1], x2: zig[3][0], y2: zig[3][1], w });
  items.push({ t: 'line', x1: zig[3][0], y1: zig[3][1], x2: b[0], y2: b[1], w });
}

/** An aligned linear dimension with arrows, extension lines and its value. */
function linearDimension(
  items: Item[],
  p1: [number, number],
  p2: [number, number],
  offset: number,
  text: string,
  tol: DrawingTolerance | undefined,
  formatValue: (mm: number) => string,
  style: ResolvedDrawingStyle,
  broken = false,
  flip = false,
) {
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const q1: [number, number] = [p1[0] + nx * offset, p1[1] + ny * offset];
  const q2: [number, number] = [p2[0] + nx * offset, p2[1] + ny * offset];
  const w = style.lineWidth;
  // Extension lines run just past the dimension line.
  const over = 1.5 * Math.sign(offset || 1);
  items.push({ t: 'line', x1: p1[0], y1: p1[1], x2: q1[0] + nx * over, y2: q1[1] + ny * over, w });
  items.push({ t: 'line', x1: p2[0], y1: p2[1], x2: q2[0] + nx * over, y2: q2[1] + ny * over, w });
  if (broken && len > 10) {
    const mid: [number, number] = [(q1[0] + q2[0]) / 2, (q1[1] + q2[1]) / 2];
    dimensionBreak(items, mid, ux, uy, nx, ny, w);
  } else {
    items.push({ t: 'line', x1: q1[0], y1: q1[1], x2: q2[0], y2: q2[1], w });
  }
  const arrow = (at: [number, number], sign: 1 | -1) => {
    const tip: [number, number] = at;
    const back = style.arrowSize;
    const half = Math.max(0.45, style.arrowSize * 0.32);
    const base: [number, number] = [at[0] + ux * sign * back, at[1] + uy * sign * back];
    items.push({
      t: 'tri',
      a: tip,
      b: [base[0] + nx * half, base[1] + ny * half],
      c: [base[0] - nx * half, base[1] - ny * half],
    });
  };
  arrow(q1, flip ? -1 : 1);
  arrow(q2, flip ? 1 : -1);
  const mid: [number, number] = [(q1[0] + q2[0]) / 2, (q1[1] + q2[1]) / 2];
  // ISO 129: the value runs parallel to the dimension line and stays readable
  // from the bottom or right of the sheet.
  let angle = (Math.atan2(uy, ux) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle <= -90) angle += 180;
  const side = offset >= 0 ? -1 : 1;
  const gap = style.lineGap;
  const labelAt: [number, number] = [mid[0] + nx * side * gap, mid[1] + ny * side * gap];
  dimensionLabel(items, text, tol, formatValue, labelAt[0], labelAt[1], style.textHeight, 'middle', angle, style.lineGap);
}

/**
 * A horizontal or vertical dimension: extension lines from both picked points,
 * a dimension line offset below (horizontal) or left (vertical).
 */
function orthogonalDimension(
  items: Item[],
  p1: [number, number],
  p2: [number, number],
  axis: 'horizontal' | 'vertical',
  offset: number,
  text: string,
  tol: DrawingTolerance | undefined,
  formatValue: (mm: number) => string,
  style: ResolvedDrawingStyle,
  broken = false,
  flip = false,
) {
  const w = style.lineWidth, over = 1.5, back = style.arrowSize, half = Math.max(0.45, style.arrowSize * 0.32);
  const tip = (at: [number, number], inward: [number, number]) => {
    const base: [number, number] = [at[0] + inward[0] * back, at[1] + inward[1] * back];
    items.push({ t: 'tri', a: at, b: [base[0] - inward[1] * half, base[1] + inward[0] * half], c: [base[0] + inward[1] * half, base[1] - inward[0] * half] });
  };
  if (axis === 'horizontal') {
    const y = Math.max(p1[1], p2[1]) + offset;
    const x1 = p1[0], x2 = p2[0];
    if (Math.abs(x2 - x1) < 1e-6) return;
    items.push({ t: 'line', x1, y1: p1[1], x2: x1, y2: y + over * Math.sign(offset || 1), w });
    items.push({ t: 'line', x1: x2, y1: p2[1], x2, y2: y + over * Math.sign(offset || 1), w });
    if (broken && Math.abs(x2 - x1) > 10) dimensionBreak(items, [(x1 + x2) / 2, y], 1, 0, 0, 1, w);
    else items.push({ t: 'line', x1, y1: y, x2, y2: y, w });
    const inward = x2 > x1 ? 1 : -1;
    tip([x1, y], [inward * (flip ? -1 : 1), 0]);
    tip([x2, y], [-inward * (flip ? -1 : 1), 0]);
    dimensionLabel(items, text, tol, formatValue, (x1 + x2) / 2, y - style.lineGap, style.textHeight, 'middle', 0, style.lineGap);
  } else {
    const x = Math.min(p1[0], p2[0]) - offset;
    const y1 = p1[1], y2 = p2[1];
    if (Math.abs(y2 - y1) < 1e-6) return;
    items.push({ t: 'line', x1: p1[0], y1, x2: x - over * Math.sign(offset || 1), y2: y1, w });
    items.push({ t: 'line', x1: p2[0], y1: y2, x2: x - over * Math.sign(offset || 1), y2, w });
    if (broken && Math.abs(y2 - y1) > 10) dimensionBreak(items, [x, (y1 + y2) / 2], 0, 1, 1, 0, w);
    else items.push({ t: 'line', x1: x, y1, x2: x, y2, w });
    const inward = y2 > y1 ? 1 : -1;
    tip([x, y1], [0, inward * (flip ? -1 : 1)]);
    tip([x, y2], [0, -inward * (flip ? -1 : 1)]);
    dimensionLabel(items, text, tol, formatValue, x - style.lineGap, (y1 + y2) / 2, style.textHeight, 'middle', -90, style.lineGap);
  }
}

/** Intersection of two infinite paper lines, or null when they are parallel. */
function lineIntersection(
  a1: [number, number], b1: [number, number], a2: [number, number], b2: [number, number],
): [number, number] | null {
  const d1x = b1[0] - a1[0], d1y = b1[1] - a1[1];
  const d2x = b2[0] - a2[0], d2y = b2[1] - a2[1];
  const den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((a2[0] - a1[0]) * d2y - (a2[1] - a1[1]) * d2x) / den;
  return [a1[0] + d1x * t, a1[1] + d1y * t];
}

/** Direction of the ray an angle dimension uses for one of its picked lines. */
function angleRay(a: [number, number], b: [number, number], at: [number, number]): [number, number] {
  const da = Math.hypot(a[0] - at[0], a[1] - at[1]);
  const db = Math.hypot(b[0] - at[0], b[1] - at[1]);
  const far = da > db ? a : b;
  const dx = far[0] - at[0], dy = far[1] - at[1];
  const len = Math.hypot(dx, dy) || 1;
  return [dx / len, dy / len];
}

const TAU = Math.PI * 2;

/** Arc and arrows for the angle between two paper lines. */
function angularDimension(
  items: Item[],
  a1: [number, number], b1: [number, number], a2: [number, number], b2: [number, number],
  radius: number, sector: 0 | 1, text: string, style: ResolvedDrawingStyle,
) {
  const at = lineIntersection(a1, b1, a2, b2);
  if (!at) return;
  const u1 = angleRay(a1, b1, at);
  const u2 = angleRay(a2, b2, at);
  const t1 = Math.atan2(u1[1], u1[0]);
  const t2 = Math.atan2(u2[1], u2[0]);
  let delta = t2 - t1;
  while (delta <= 0) delta += TAU;
  const start = sector === 0 ? t1 : t2;
  const sweep = sector === 0 ? delta : TAU - delta;
  if (sweep < 1e-3 || sweep > TAU - 1e-3) return;
  const r = Math.max(4, Math.abs(radius));
  const w = style.lineWidth;
  const steps = Math.max(12, Math.ceil(sweep * 12));
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = start + sweep * (i / steps);
    pts.push([at[0] + Math.cos(a) * r, at[1] + Math.sin(a) * r]);
  }
  for (let i = 1; i < pts.length; i++) items.push({ t: 'line', x1: pts[i - 1][0], y1: pts[i - 1][1], x2: pts[i][0], y2: pts[i][1], w });
  // Extension lines reach the arc when the picked edge stops short of it.
  const rayEnd = (u: [number, number], a: [number, number], b: [number, number]) => {
    const da = Math.hypot(a[0] - at[0], a[1] - at[1]);
    const db = Math.hypot(b[0] - at[0], b[1] - at[1]);
    if (Math.max(da, db) < r) items.push({ t: 'line', x1: at[0] + u[0] * Math.max(da, db), y1: at[1] + u[1] * Math.max(da, db), x2: at[0] + u[0] * (r + 1.5), y2: at[1] + u[1] * (r + 1.5), w });
  };
  rayEnd(u1, a1, b1);
  rayEnd(u2, a2, b2);
  const back = style.arrowSize;
  const half = Math.max(0.45, style.arrowSize * 0.32);
  const arrow = (angle: number, inward: 1 | -1) => {
    const tip: [number, number] = [at[0] + Math.cos(angle) * r, at[1] + Math.sin(angle) * r];
    const tx = -Math.sin(angle) * inward, ty = Math.cos(angle) * inward;
    const base: [number, number] = [tip[0] + tx * back, tip[1] + ty * back];
    items.push({ t: 'tri', a: tip, b: [base[0] - ty * half, base[1] + tx * half], c: [base[0] + ty * half, base[1] - tx * half] });
  };
  arrow(start, 1);
  arrow(start + sweep, -1);
  const mid = start + sweep / 2;
  const lift = r + style.lineGap;
  const degrees = sweep * 180 / Math.PI;
  dimensionLabel(items, text || `${degrees.toFixed(1)}°`, undefined, String, at[0] + Math.cos(mid) * lift, at[1] + Math.sin(mid) * lift + style.textHeight * 0.35, style.textHeight, 'middle', 0, style.lineGap);
}

/** Live angle preview while the pointer chooses the arc side and radius. */
export function angularPreviewItems(
  a1: [number, number], b1: [number, number], a2: [number, number], b2: [number, number],
  pointer: [number, number], text: string, style: ResolvedDrawingStyle,
): Item[] {
  const at = lineIntersection(a1, b1, a2, b2);
  if (!at) return [];
  const r = Math.max(6, Math.hypot(pointer[0] - at[0], pointer[1] - at[1]));
  const u1 = angleRay(a1, b1, at);
  const u2 = angleRay(a2, b2, at);
  const t1 = Math.atan2(u1[1], u1[0]);
  let d2 = Math.atan2(u2[1], u2[0]) - t1;
  while (d2 <= 0) d2 += TAU;
  const click = Math.atan2(pointer[1] - at[1], pointer[0] - at[0]);
  let c = click - t1;
  while (c < 0) c += TAU;
  const sector: 0 | 1 = c <= d2 ? 0 : 1;
  const items: Item[] = [];
  angularDimension(items, a1, b1, a2, b2, r, sector, text, style);
  return items;
}

/** Angle text for a dimension, in degrees, for the panel and previews. */
export function dimensionAngleDegrees(a1: [number, number], b1: [number, number], a2: [number, number], b2: [number, number], sector: 0 | 1): number {
  const at = lineIntersection(a1, b1, a2, b2);
  if (!at) return NaN;
  const u1 = angleRay(a1, b1, at);
  const u2 = angleRay(a2, b2, at);
  const t1 = Math.atan2(u1[1], u1[0]);
  let d = Math.atan2(u2[1], u2[0]) - t1;
  while (d <= 0) d += TAU;
  return (sector === 0 ? d : TAU - d) * 180 / Math.PI;
}


function radialDimension(
  items: Item[],
  centre: [number, number],
  rim: [number, number],
  kind: 'diameter' | 'radius' | 'jogged',
  text: string,
  offset: number,
  tol: DrawingTolerance | undefined,
  formatValue: (mm: number) => string,
  style: ResolvedDrawingStyle,
) {
  const dx = rim[0] - centre[0], dy = rim[1] - centre[1];
  const r = Math.hypot(dx, dy);
  if (r < 1e-6) return;
  const ux = dx / r, uy = dy / r;
  const far: [number, number] = [centre[0] - ux * r, centre[1] - uy * r];
  const near: [number, number] = [centre[0] + ux * r, centre[1] + uy * r];
  const w = style.lineWidth, back = style.arrowSize, half = Math.max(0.45, style.arrowSize * 0.32);
  const tip = (at: [number, number], inward: [number, number]) => {
    const base: [number, number] = [at[0] + inward[0] * back, at[1] + inward[1] * back];
    items.push({ t: 'tri', a: at, b: [base[0] - inward[1] * half, base[1] + inward[0] * half], c: [base[0] + inward[1] * half, base[1] - inward[0] * half] });
  };
  if (kind === 'diameter') {
    items.push({ t: 'line', x1: far[0], y1: far[1], x2: near[0], y2: near[1], w });
    tip(far, [ux, uy]);
    tip(near, [-ux, -uy]);
  } else {
    items.push({ t: 'line', x1: centre[0], y1: centre[1], x2: near[0], y2: near[1], w });
    tip(near, [-ux, -uy]);
  }
  const reach = Math.max(6, offset);
  let label: [number, number] = [near[0] + ux * reach, near[1] + uy * reach];
  if (kind === 'jogged') {
    // A jogged radial leader steps aside so the value can sit clear of crowded geometry.
    const nx = -uy, ny = ux;
    const jog = Math.max(2.5, style.textHeight * 0.9);
    const p1: [number, number] = [near[0] + ux * reach * 0.45, near[1] + uy * reach * 0.45];
    const p2: [number, number] = [p1[0] + nx * jog + ux * reach * 0.12, p1[1] + ny * jog + uy * reach * 0.12];
    const p3: [number, number] = [p2[0] - nx * jog + ux * reach * 0.3, p2[1] - ny * jog + uy * reach * 0.3];
    items.push({ t: 'line', x1: near[0], y1: near[1], x2: p1[0], y2: p1[1], w });
    items.push({ t: 'line', x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1], w });
    items.push({ t: 'line', x1: p2[0], y1: p2[1], x2: p3[0], y2: p3[1], w });
    label = p3;
  } else {
    items.push({ t: 'line', x1: near[0], y1: near[1], x2: label[0], y2: label[1], w });
  }
  const anchor = ux >= 0 ? 'start' : 'end';
  dimensionLabel(items, text, tol, formatValue, label[0] + (ux >= 0 ? 0.8 : -0.8), label[1] - style.textHeight * 0.3, style.textHeight * 1.08, anchor, 0, style.lineGap);
}

/** Geometry for the live dimension preview while the user places its line. */
export function dimensionPreviewItems(
  p1: [number, number], p2: [number, number], kind: 'aligned' | 'horizontal' | 'vertical' | 'diameter' | 'radius' | 'jogged' | 'arclength', offset: number, text: string, style: ResolvedDrawingStyle,
): Item[] {
  const items: Item[] = [];
  if (kind === 'diameter' || kind === 'radius' || kind === 'jogged' || kind === 'arclength') {
    radialDimension(items, p1, p2, kind === 'diameter' ? 'diameter' : kind === 'jogged' ? 'jogged' : 'radius', text, offset, undefined, String, style);
  } else if (kind === 'horizontal' || kind === 'vertical') orthogonalDimension(items, p1, p2, kind, offset, text, undefined, String, style);
  else linearDimension(items, p1, p2, offset, text, undefined, String, style);
  return items;
}

/** A centreline between two paper points, or a centre mark across a circle. */
/** A compact Fusion-style hole table: title, column header, one row per hole. */
function holeTable(items: Item[], table: DrawingHoleTable, style: ResolvedDrawingStyle) {
  const w = 68, head = 6, row = 5.2;
  const h = head * 2 + Math.max(1, table.rows.length) * row;
  const x = table.x, y = table.y;
  items.push({ t: 'rect', x, y, w, h, sw: Math.max(style.lineWidth, 0.18) });
  items.push({ t: 'line', x1: x, y1: y + head, x2: x + w, y2: y + head, w: style.lineWidth });
  items.push({ t: 'line', x1: x, y1: y + head * 2, x2: x + w, y2: y + head * 2, w: style.lineWidth });
  const cols = [2, 16, 37, 51];
  for (const cx of cols.slice(1)) items.push({ t: 'line', x1: x + cx - 2, y1: y + head, x2: x + cx - 2, y2: y + h, w: style.lineWidth * 0.6 });
  const size = Math.max(1.8, style.textHeight * 0.8);
  items.push({ t: 'text', s: table.title || tr("HOLE TABLE"), x: x + 2, y: y + 4.2, size: size + 0.3, bold: true, anchor: 'start' });
  const headers = [tr("TAG"), 'X', 'Y', tr("SIZE")];
  headers.forEach((s, i) => items.push({ t: 'text', s, x: x + cols[i], y: y + head + 4.1, size, bold: true, anchor: 'start' }));
  if (!table.rows.length) items.push({ t: 'text', s: tr("No holes found"), x: x + 2, y: y + head * 2 + 3.8, size, anchor: 'start' });
  table.rows.forEach((r, i) => {
    const ty = y + head * 2 + (i + 1) * row - 1.4;
    items.push({ t: 'text', s: r.tag, x: x + cols[0], y: ty, size, anchor: 'start' });
    items.push({ t: 'text', s: r.x, x: x + cols[1], y: ty, size, anchor: 'start' });
    items.push({ t: 'text', s: r.y, x: x + cols[2], y: ty, size, anchor: 'start' });
    items.push({ t: 'text', s: r.size, x: x + cols[3], y: ty, size, anchor: 'start' });
  });
}

function centreline(
  items: Item[],
  a: [number, number],
  b: [number, number],
  kind: 'line' | 'mark' | 'symmetry' | 'circular',
  scale: number,
  style: ResolvedDrawingStyle,
) {
  const w = Math.max(style.lineWidth, 0.18);
  const dash = [5, 1.5, 1.5, 1.5];
  if (kind === 'mark' || kind === 'circular') {
    const radius = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // A circular centreline runs past the rim; the plain mark stops just outside it.
    const arm = kind === 'circular' ? radius * 1.2 + 4 : Math.max(2.5, radius + 2);
    items.push({ t: 'line', x1: a[0] - arm, y1: a[1], x2: a[0] + arm, y2: a[1], w, dash });
    items.push({ t: 'line', x1: a[0], y1: a[1] - arm, x2: a[0], y2: a[1] + arm, w, dash });
    return;
  }
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return;
  const ux = dx / len, uy = dy / len;
  const over = 3;
  items.push({
    t: 'line', x1: a[0] - ux * over, y1: a[1] - uy * over,
    x2: b[0] + ux * over, y2: b[1] + uy * over, w, dash,
  });
  // `scale` is only used by callers to express the view's paper scale; the
  // points already arrive in paper millimetres.
  void scale;
}

const LABEL_SIZE = 2.6;
/** How far a view's dimensions reach left of and below its outline. */
const DIM_LEFT = 12;
const DIM_BELOW = 10.5;

const hasDims = (v: DrawingView) => v.dims && v.kind !== 'isometric';

/**
 * A view's label: centred below the view (past its width dimension) unless
 * something else is there, then above it, then to its right; below when
 * nothing is free, as before.
 */
function viewLabel(s: string, f: ViewFrame, dims: boolean, taken: Box[], w: number, h: number): { item: Item; box: Box } {
  const half = textWidth(s, LABEL_SIZE) / 2;
  const cx = (f.x0 + f.x1) / 2;
  // Each candidate's text box allows 1 mm of air around the capitals.
  const at = (x: number, y: number, anchor: 'start' | 'middle') => {
    const x0 = anchor === 'start' ? x : x - half;
    const box: Box = [x0 - 1, y - LABEL_SIZE * 0.75 - 1, x0 + 2 * half + 1, y + 1];
    return { item: { t: 'text', s, x, y, size: LABEL_SIZE, anchor } as Item, box };
  };
  const below = at(cx, f.y1 + (dims ? 16 : 7), 'middle');
  const candidates = [below, at(cx, f.y0 - 3, 'middle'), at(f.x1 + 4, (f.y0 + f.y1) / 2 + LABEL_SIZE * 0.375, 'start')];
  const free = (b: Box) =>
    b[0] >= MARGIN && b[1] >= MARGIN && b[2] <= w - MARGIN && b[3] <= h - MARGIN &&
    !taken.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
  return candidates.find((c) => free(c.box)) ?? below;
}

/** The part of a segment inside the circle, or null when it misses it. */
export function clipSegment(
  a: [number, number], b: [number, number], cx: number, cy: number, r: number,
): [[number, number], [number, number]] | null {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const fx = a[0] - cx, fy = a[1] - cy;
  const qa = dx * dx + dy * dy;
  if (qa < 1e-12) return Math.hypot(fx, fy) <= r ? [a, b] : null;
  const qb = 2 * (fx * dx + fy * dy);
  const qc = fx * fx + fy * fy - r * r;
  const disc = qb * qb - 4 * qa * qc;
  let t0 = 0, t1 = 1;
  if (disc < 0) {
    // No crossing: the whole segment is inside or outside.
    return qc <= 0 ? [a, b] : null;
  }
  const sq = Math.sqrt(disc);
  t0 = Math.max(t0, (-qb - sq) / (2 * qa));
  t1 = Math.min(t1, (-qb + sq) / (2 * qa));
  if (t1 - t0 < 1e-9) return null;
  return [[a[0] + dx * t0, a[1] + dy * t0], [a[0] + dx * t1, a[1] + dy * t1]];
}

/**
 * Cuts projected polylines down to what falls inside a circle (a detail
 * view), returning runs of space-separated path data and the circle's bounds.
 */
export function clipPathsToCircle(
  paths: string[], cx: number, cy: number, r: number,
): { paths: string[]; bounds: [number, number, number, number] } {
  const out: string[] = [];
  for (const d of paths) {
    for (const loop of parseLoops([d])) {
      let run: [number, number][] = [];
      const flush = () => {
        if (run.length >= 2) out.push('M ' + run.map((p, i) => `${i ? 'L ' : ''}${p[0].toFixed(4)} ${p[1].toFixed(4)}`).join(' '));
        run = [];
      };
      for (let i = 1; i < loop.length; i++) {
        const cut = clipSegment(loop[i - 1], loop[i], cx, cy, r);
        if (!cut) { flush(); continue; }
        const [c0, c1] = cut;
        if (!run.length) run.push(c0);
        else {
          const last = run[run.length - 1];
          if (Math.hypot(last[0] - c0[0], last[1] - c0[1]) > 1e-6) { flush(); run.push(c0); }
        }
        run.push(c1);
        if (Math.hypot(loop[i][0] - cx, loop[i][1] - cy) > r) flush();
      }
      flush();
    }
  }
  return { paths: out, bounds: [cx - r, cy - r, cx + r, cy + r] };
}

/** Cuts projected polylines down to what falls inside an axis-aligned rectangle. */
export function clipPathsToRect(
  paths: string[], x0: number, y0: number, x1: number, y1: number,
): string[] {
  const out: string[] = [];
  const loX = Math.min(x0, x1), hiX = Math.max(x0, x1);
  const loY = Math.min(y0, y1), hiY = Math.max(y0, y1);
  const clipSeg = (a: [number, number], b: [number, number]): [[number, number], [number, number]] | null => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    let t0 = 0, t1 = 1;
    const tests: [number, number][] = [[-dx, a[0] - loX], [dx, hiX - a[0]], [-dy, a[1] - loY], [dy, hiY - a[1]]];
    for (const [p, q] of tests) {
      if (Math.abs(p) < 1e-12) { if (q < 0) return null; continue; }
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) return null;
    }
    return [[a[0] + dx * t0, a[1] + dy * t0], [a[0] + dx * t1, a[1] + dy * t1]];
  };
  for (const d of paths) {
    for (const loop of parseLoops([d])) {
      let run: [number, number][] = [];
      const flush = () => {
        if (run.length >= 2) out.push('M ' + run.map((p, i) => `${i ? 'L ' : ''}${p[0].toFixed(4)} ${p[1].toFixed(4)}`).join(' '));
        run = [];
      };
      for (let i = 1; i < loop.length; i++) {
        const cut = clipSeg(loop[i - 1], loop[i]);
        if (!cut) { flush(); continue; }
        if (!run.length) run.push(cut[0]);
        else {
          const last = run[run.length - 1];
          if (Math.hypot(last[0] - cut[0][0], last[1] - cut[0][1]) > 1e-6) { flush(); run.push(cut[0]); }
        }
        run.push(cut[1]);
        const p = loop[i];
        if (p[0] < loX || p[0] > hiX || p[1] < loY || p[1] > hiY) flush();
      }
      flush();
    }
  }
  return out;
}

/**
 * Polyline loops from projected SVG paths (M/L/Z, absolute or relative).
 * Other commands are skipped, which loses curved segments but never the shape.
 */
export function parseLoops(paths: string[]): [number, number][][] {
  const out: [number, number][][] = [];
  for (const d of paths) {
    const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:[eE][-+]?\d+)?/g);
    if (!tokens) continue;
    let i = 0;
    let cmd = '';
    let cur: [number, number] = [0, 0];
    let start: [number, number] = [0, 0];
    let loop: [number, number][] = [];
    const num = () => Number(tokens[i++]);
    const finish = () => {
      if (loop.length >= 3) out.push(loop);
      loop = [];
    };
    while (i < tokens.length) {
      if (/^[a-zA-Z]$/.test(tokens[i])) {
        cmd = tokens[i++];
        if (cmd === 'Z' || cmd === 'z') {
          if (loop.length) loop.push([start[0], start[1]]);
          finish();
          continue;
        }
      }
      switch (cmd) {
        case 'M': finish(); cur = [num(), num()]; start = [...cur]; loop = [[...cur]]; cmd = 'L'; break;
        case 'm': finish(); cur = [cur[0] + num(), cur[1] + num()]; start = [...cur]; loop = [[...cur]]; cmd = 'l'; break;
        case 'L': cur = [num(), num()]; loop.push([...cur]); break;
        case 'l': cur = [cur[0] + num(), cur[1] + num()]; loop.push([...cur]); break;
        case 'H': cur = [num(), cur[1]]; loop.push([...cur]); break;
        case 'h': cur = [cur[0] + num(), cur[1]]; loop.push([...cur]); break;
        case 'V': cur = [cur[0], num()]; loop.push([...cur]); break;
        case 'v': cur = [cur[0], cur[1] + num()]; loop.push([...cur]); break;
        default: i++; break;
      }
    }
    finish();
  }
  return out;
}

/** A freehand-looking break line across a view (Fusion's shortened-view mark). */
function breakLine(items: Item[], vertical: boolean, a: [number, number], b: [number, number]) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const steps = Math.max(4, Math.round(length / 5));
  const amp = 1.1;
  const nx = vertical ? 1 : 0, ny = vertical ? 0 : 1;
  let prev = a;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const w = i === steps || i === 1 ? 0 : (i % 2 ? amp : -amp);
    const p: [number, number] = [a[0] + (b[0] - a[0]) * t + nx * w, a[1] + (b[1] - a[1]) * t + ny * w];
    items.push({ t: 'line', x1: prev[0], y1: prev[1], x2: p[0], y2: p[1], w: 0.5 });
    prev = p;
  }
}

/**
 * 45 degree section hatching inside the loops (even-odd, so holes stay clear),
 * as thin lines in sheet millimetres.
 */
export function hatchLoops(items: Item[], loops: [number, number][][], spacing = 2.4) {
  if (!loops.length) return;
  const a = Math.PI / 4;
  const cos = Math.cos(a), sin = Math.sin(a);
  const rot = ([x, y]: [number, number]): [number, number] => [x * cos + y * sin, -x * sin + y * cos];
  const back = ([x, y]: [number, number]): [number, number] => [x * cos - y * sin, x * sin + y * cos];
  const poly = loops.map((loop) => loop.map(rot));
  let minY = Infinity, maxY = -Infinity;
  for (const loop of poly) for (const [, y] of loop) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
  for (let y = Math.ceil(minY / spacing) * spacing; y < maxY; y += spacing) {
    const xs: number[] = [];
    for (const loop of poly) {
      for (let i = 0; i < loop.length; i++) {
        const [x1, y1] = loop[i];
        const [x2, y2] = loop[(i + 1) % loop.length];
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const p1 = back([xs[i], y]);
      const p2 = back([xs[i + 1], y]);
      items.push({ t: 'line', x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1], w: 0.13 });
    }
  }
}

/** A centre mark: a small cross plus dashed centre lines across the circle. */
function centerMark(items: Item[], x: number, y: number, radius: number) {
  const arm = 3;
  items.push({ t: 'line', x1: x - arm, y1: y, x2: x + arm, y2: y, w: THIN });
  items.push({ t: 'line', x1: x, y1: y - arm, x2: x, y2: y + arm, w: THIN });
  const reach = Math.max(radius + 2, arm + 2);
  if (reach > arm) {
    items.push({ t: 'line', x1: x - reach, y1: y, x2: x - arm - 1, y2: y, w: THIN, dash: [2, 1] });
    items.push({ t: 'line', x1: x + arm + 1, y1: y, x2: x + reach, y2: y, w: THIN, dash: [2, 1] });
    items.push({ t: 'line', x1: x, y1: y - reach, x2: x, y2: y - arm - 1, w: THIN, dash: [2, 1] });
    items.push({ t: 'line', x1: x, y1: y + arm + 1, x2: x, y2: y + reach, w: THIN, dash: [2, 1] });
  }
}

/**
 * Balloons for an assembly drawing: a numbered circle just outside each part's
 * projected centre, with a short leader back to it. The circle is placed away
 * from the view centre so the leaders fan out instead of piling up.
 */
function balloon(
  items: Item[],
  parts: { x: number; y: number; item: number }[],
  tx: number,
  ty: number,
  scale: number,
  frame: ViewFrame,
  w: number,
  h: number,
) {
  const r = 3;
  const cx = (frame.x0 + frame.x1) / 2;
  const cy = (frame.y0 + frame.y1) / 2;
  parts.forEach((part, i) => {
    const px = tx + part.x * scale;
    const py = ty + part.y * scale;
    if (px < frame.x0 || px > frame.x1 || py < frame.y0 || py > frame.y1) return;
    const away = 12 + (i % 3) * 5;
    const ox = px >= cx ? 1 : -1;
    const oy = py >= cy ? 1 : -1;
    const bx = Math.max(MARGIN + r, Math.min(w - MARGIN - r, px + ox * away));
    const by = Math.max(MARGIN + r, Math.min(h - MARGIN - r, py + oy * away));
    const dx = bx - px, dy = by - py;
    const len = Math.hypot(dx, dy) || 1;
    items.push({ t: 'line', x1: bx - (dx / len) * r, y1: by - (dy / len) * r, x2: px, y2: py, w: THIN });
    items.push({ t: 'circle', x: bx, y: by, r, sw: 0.3 });
    items.push({ t: 'text', s: String(part.item), x: bx, y: by + 0.9, size: 2.6, anchor: 'middle' });
  });
}

/** Free notes at the top left of the sheet, one line each (up to ten). */
function notesBlock(items: Item[], d: DrawingDoc, frame: SheetFrame) {
  const lines = d.notes.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 10);
  if (!lines.length) return;
  const x = frame.x0 + 6;
  let y = frame.y0 + 8;
  items.push({ t: 'text', s: tr("NOTES"), x, y, size: 3, bold: true });
  y += 5.5;
  for (const line of lines) {
    items.push({ t: 'text', s: line, x, y, size: 3 });
    y += 4.5;
  }
}

/** Fit text into a title-block cell, shrinking it and finally cutting it short. */
function titleValue(items: Item[], s: string, lx: number, ly: number, cellW: number, rowH: number, size = 3.2, bold = false) {
  const room = cellW - 3;
  let fitted = s;
  const width = textWidth(s, size, bold);
  if (width > room) {
    size = Math.max(MIN_TEXT, (size * room) / width);
    if (textWidth(s, size, bold) > room + 1e-9) {
      let n = s.length;
      while (n > 0 && textWidth(`${s.slice(0, n).trimEnd()}\u2026`, size, bold) > room) n--;
      fitted = `${s.slice(0, n).trimEnd()}\u2026`;
    }
  }
  items.push({ t: 'text', s: fitted, x: lx + 1.5, y: ly + rowH - 2, size, bold });
}

function titleLabel(items: Item[], s: string, x: number, y: number, size = 2) {
  items.push({ t: 'text', s, x: x + 1.5, y: y + 3, size });
}

/** The plain 170 x 32 title block used on inch sheets or sheets with no GB frame. */
function titleBlock(items: Item[], frame: SheetFrame, d: DrawingDoc, info: SheetInfo) {
  const notesLines = d.notes.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const x = frame.x1 - PLAIN_TITLE_W, y = frame.y1 - PLAIN_TITLE_H;
  const row = PLAIN_TITLE_H / 3;
  items.push({ t: 'rect', x, y, w: PLAIN_TITLE_W, h: PLAIN_TITLE_H, sw: 0.5 });
  items.push({ t: 'line', x1: x, y1: y + row, x2: x + PLAIN_TITLE_W, y2: y + row, w: 0.25 });
  items.push({ t: 'line', x1: x, y1: y + 2 * row, x2: x + PLAIN_TITLE_W, y2: y + 2 * row, w: 0.25 });
  const c1 = x + 110, c2 = x + 56;
  items.push({ t: 'line', x1: c1, y1: y, x2: c1, y2: y + PLAIN_TITLE_H, w: 0.25 });
  items.push({ t: 'line', x1: c2, y1: y + row, x2: c2, y2: y + PLAIN_TITLE_H, w: 0.25 });
  const right = x + PLAIN_TITLE_W;
  titleLabel(items, tr("TITLE"), x, y); titleValue(items, d.title || info.partName, x, y, c1 - x, row, 4, true);
  titleLabel(items, tr("SCALE"), c1, y); titleValue(items, scaleLabel(d.scale), c1, y, right - c1, row);
  titleLabel(items, tr("MATERIAL"), x, y + row); titleValue(items, info.material, x, y + row, c2 - x, row, 2.8);
  titleLabel(items, tr("UNITS"), c2, y + row); titleValue(items, info.units, c2, y + row, c1 - c2, row, 2.8);
  titleLabel(items, tr("DATE"), c1, y + row); titleValue(items, info.date, c1, y + row, right - c1, row, 2.8);
  titleLabel(items, tr("DRAWN BY"), x, y + 2 * row); titleValue(items, d.drawnBy || '', x, y + 2 * row, c2 - x, row, 2.8);
  titleLabel(items, tr("DWG NO"), c2, y + 2 * row); titleValue(items, d.number || '', c2, y + 2 * row, c1 - c2, row, 2.8);
  titleLabel(items, tr("REV"), c1, y + 2 * row); titleValue(items, d.revision || '', c1, y + 2 * row, right - c1, row, 2.8);
  titleLabel(items, tr("SHEET"), c2, y + 2 * row); titleValue(items, `${d.sheet}${d.landscape ? '' : tr(" portrait")}`, c2, y + 2 * row, c1 - c2, row, 2.8);
  titleLabel(items, tr("NOTES"), c1, y + 2 * row); titleValue(items, notesLines.length > 1 ? '' : d.notes || '', c1, y + 2 * row, right - c1, row, 2.4);
}

/**
 * A 180 x 56 GB/T 10609.1 title block: a proper change table and a five-role
 * signature table on the left, material and mass cells in the middle, and the
 * unit name, drawing name and drawing number on the right.
 */
function gbTitleBlock(items: Item[], frame: SheetFrame, d: DrawingDoc, info: SheetInfo) {
  const x = frame.x1 - TITLE_W, y = frame.y1 - TITLE_H;
  const right = frame.x1, bottom = frame.y1;
  const split = x + 120;
  items.push({ t: 'rect', x, y, w: TITLE_W, h: TITLE_H, sw: 0.7 });
  items.push({ t: 'line', x1: split, y1: y, x2: split, y2: bottom, w: 0.5 });
  // Right column: unit, drawing name and drawing number.
  items.push({ t: 'line', x1: split, y1: y + 18, x2: right, y2: y + 18, w: 0.3 });
  items.push({ t: 'line', x1: split, y1: y + 38, x2: right, y2: y + 38, w: 0.3 });
  titleLabel(items, tr("UNIT NAME"), split, y, 1.9);
  titleValue(items, d.company || '', split, y, right - split, 18, 3.6);
  titleLabel(items, tr("DRAWING NAME"), split, y + 18, 1.9);
  titleValue(items, d.title || info.partName, split, y + 18, right - split, 20, 4.8, true);
  titleLabel(items, tr("DWG NO"), split, y + 38, 1.9);
  titleValue(items, d.number || '', split, y + 38, right - split, 18, 4);

  // Upper left: the change table, with the standard six columns and three rows.
  const changeBottom = y + 28;
  const changeW = 80;
  const cols = [0, 10, 20, 30, 52, 64, 80];
  const headers = [tr("MARK"), tr("COUNT"), tr("ZONE"), tr("CHANGE NO"), tr("SIGN"), tr("DATE")];
  const headerH = 5.5;
  const rowH = (28 - headerH) / 3;
  for (const col of cols.slice(1)) {
    items.push({ t: 'line', x1: x + col, y1: y, x2: x + col, y2: changeBottom, w: 0.2 });
  }
  items.push({ t: 'line', x1: x, y1: y + headerH, x2: x + changeW, y2: y + headerH, w: 0.25 });
  for (let i = 1; i <= 2; i++) {
    items.push({ t: 'line', x1: x, y1: y + headerH + i * rowH, x2: x + changeW, y2: y + headerH + i * rowH, w: 0.2 });
  }
  headers.forEach((key, i) => {
    items.push({ t: 'text', s: key, x: x + cols[i] + 1.2, y: y + 3.7, size: 1.55 });
  });
  const changeRows = [{ mark: d.revision || '', date: info.date }, ...(d.changeRows ?? [])].slice(0, 3);
  for (let r = 0; r < 3; r++) {
    const row = changeRows[r] ?? {};
    const values = [row.mark || '', row.count || '', row.zone || '', row.fileNo || '', row.sign || '', row.date || ''];
    for (let c = 0; c < values.length; c++) {
      titleValue(items, values[c], x + cols[c], y + headerH + r * rowH, cols[c + 1] - cols[c], rowH, c === 3 ? 1.8 : 2.0);
    }
  }

  // Material designation and mass cell.
  items.push({ t: 'line', x1: x, y1: changeBottom, x2: split, y2: changeBottom, w: 0.5 });
  items.push({ t: 'line', x1: x + changeW, y1: y, x2: x + changeW, y2: bottom, w: 0.3 });
  titleLabel(items, tr("MATERIAL MARK"), x + changeW, y, 1.9);
  titleValue(items, info.material, x + changeW, y + 5, 40, 23, 3.0);

  // Lower left: signatures for design, check, process, standardisation and approval.
  const sigTop = changeBottom;
  const sigW = 80;
  const roles: [string, string, string][] = [
    [tr("DESIGN"), d.drawnBy || '', info.date],
    [tr("CHECK"), d.checkedBy || '', d.checkedBy ? info.date : ''],
    [tr("PROCESS"), d.processedBy || '', d.processedBy ? info.date : ''],
    [tr("STANDARD"), d.standardizedBy || '', d.standardizedBy ? info.date : ''],
    [tr("APPROVE"), d.approvedBy || '', d.approvedBy ? info.date : ''],
  ];
  const sigRow = (bottom - sigTop) / roles.length;
  const sigCols = [18, 56];
  for (const col of sigCols) items.push({ t: 'line', x1: x + col, y1: sigTop, x2: x + col, y2: bottom, w: 0.2 });
  roles.forEach(([role, name, date], i) => {
    const sy = sigTop + i * sigRow;
    if (i) items.push({ t: 'line', x1: x, y1: sy, x2: x + sigW, y2: sy, w: 0.2 });
    items.push({ t: 'text', s: role, x: x + 1.2, y: sy + 3.8, size: 1.65 });
    if (name) items.push({ t: 'text', s: name, x: x + 19, y: sy + 3.9, size: 2.0 });
    if (date) items.push({ t: 'text', s: date, x: x + 57, y: sy + 3.9, size: 1.55 });
  });

  // Middle lower: stage, mass, scale and sheet-count cells.
  const mid = x + 100;
  items.push({ t: 'line', x1: mid, y1: changeBottom, x2: mid, y2: bottom, w: 0.2 });
  items.push({ t: 'line', x1: x + changeW, y1: y + 42, x2: split, y2: y + 42, w: 0.2 });
  titleLabel(items, tr("STAGE"), x + changeW, changeBottom, 1.7);
  titleLabel(items, tr("WEIGHT (kg)"), mid, changeBottom, 1.6);
  titleValue(items, d.stage || '', x + changeW, y + 33, 39, 8, 2.2);
  titleValue(items, d.weight || '', mid, y + 33, 19, 8, 2.2);
  titleLabel(items, tr("SCALE"), x + changeW, y + 42, 1.7);
  titleValue(items, scaleLabel(d.scale), x + changeW, y + 42, 20, 14, 2.8);
  titleLabel(items, tr("SHEET"), mid, y + 42, 1.7);
  const total = info.sheetCount ?? 1;
  const index = info.sheetIndex ?? 1;
  titleValue(items, `${index}/${total}`, mid, y + 42, 20, 14, 2.6);
}

/** A change table that stands apart from the title block, as Inventor and SolidCraft insert it. */
function revisionTable(items: Item[], frame: SheetFrame, d: DrawingDoc, info: SheetInfo, bottom: number) {
  const first = { mark: d.revision || '', count: '', zone: '', fileNo: '', sign: '', date: info.date };
  const rows = [first, ...(d.changeRows ?? [])].filter((r) => r.mark || r.count || r.zone || r.fileNo || r.sign || r.date).slice(0, 4);
  const rowH = 4.4, headerH = 5;
  const tableW = Math.min(108, frame.x1 - frame.x0 - 6);
  const cols = [12, 10, 12, 34, 16, tableW - 84];
  const x0 = frame.x1 - tableW;
  const top = bottom - headerH - rows.length * rowH;
  items.push({ t: 'line', x1: x0, y1: top, x2: x0 + tableW, y2: top, w: 0.25 });
  for (let i = 0; i <= rows.length; i++) {
    const y = top + headerH + i * rowH;
    items.push({ t: 'line', x1: x0, y1: y, x2: x0 + tableW, y2: y, w: 0.2 });
  }
  items.push({ t: 'line', x1: x0, y1: top + headerH, x2: x0 + tableW, y2: top + headerH, w: 0.25 });
  let x = x0;
  for (const c of cols) {
    items.push({ t: 'line', x1: x, y1: top, x2: x, y2: bottom, w: 0.2 });
    x += c;
  }
  items.push({ t: 'line', x1: x, y1: top, x2: x, y2: bottom, w: 0.2 });
  const cell = (text: string, col: number, row: number, bold = false) => {
    if (!text) return;
    let size = bold ? 1.6 : 1.8;
    const room = cols[col] - 2;
    const w = textWidth(text, size, bold);
    if (w > room) size = Math.max(1.1, size * room / w);
    let cx = x0;
    for (let i = 0; i < col; i++) cx += cols[i];
    items.push({ t: 'text', s: text, x: cx + 1, y: row === 0 ? top + 3.5 : top + headerH + (row - 1) * rowH + rowH - 1.1, size, bold });
  };
  [tr("MARK"), tr("COUNT"), tr("ZONE"), tr("CHANGE NO"), tr("SIGN"), tr("DATE")].forEach((key, i) => cell(key, i, 0, true));
  rows.forEach((r, i) => {
    [r.mark || '', r.count || '', r.zone || '', r.fileNo || '', r.sign || '', r.date || ''].forEach((v, c) => cell(v, c, i + 1));
  });
}

/** Compact assembly bill of materials immediately above the title block. */
function bomTable(items: Item[], frame: SheetFrame, rows: NonNullable<SheetInfo['bom']>, bottom = frame.y1 - TITLE_H - 4): number {
  if (!rows.length) return 0;
  const rowH = 4;
  const innerW = frame.x1 - frame.x0;
  const innerH = frame.y1 - frame.y0;
  // The layout reserves space for at most ten rows (bomReserve), so never draw
  // more than that or the table climbs into the views above it.
  const room = Math.max(1, Math.floor((innerH - TITLE_H - 35) / rowH));
  const shown = rows.slice(0, Math.min(10, room));
  const top = bottom - (shown.length + 1) * rowH;
  const tableW = Math.min(165, innerW - 6);
  const descW = 42;
  const cols = [12, tableW - 12 - 15 - 42 - descW, 15, 42, descW];
  const xs = [frame.x0];
  for (const c of cols) xs.push(xs[xs.length - 1] + c);
  for (let i = 0; i <= shown.length + 1; i++) {
    const y = top + i * rowH;
    items.push({ t: 'line', x1: xs[0], y1: y, x2: xs[5], y2: y, w: 0.22 });
  }
  for (const x of xs) items.push({ t: 'line', x1: x, y1: top, x2: x, y2: bottom, w: 0.22 });
  const cell = (text: string, col: number, row: number, bold = false) => {
    const x = xs[col] + 1.2;
    let size = 2.2;
    const roomW = cols[col] - 2.4;
    const textW = textWidth(text, size, bold);
    if (textW > roomW) size = Math.max(1.6, size * roomW / textW);
    items.push({ t: 'text', s: text, x, y: top + row * rowH + rowH - 1.2, size, bold });
  };
  cell(tr("ITEM"), 0, 0, true);
  cell(tr("PART"), 1, 0, true);
  cell(tr("DESCRIPTION"), 2, 0, true);
  cell(tr("QTY"), 3, 0, true);
  cell(tr("MATERIAL"), 4, 0, true);
  for (const [i, row] of shown.entries()) {
    cell(String(row.item), 0, i + 1);
    cell(row.part, 1, i + 1);
    cell(row.description ?? '', 2, i + 1);
    cell(String(row.quantity), 3, i + 1);
    cell(row.material, 4, i + 1);
  }
  return (shown.length + 1) * rowH;
}

// ---------- renderers ----------

/**
 * Text for XML: markup characters escaped, and characters XML 1.0 forbids
 * (control characters, lone surrogates, U+FFFE/U+FFFF) dropped, since one of
 * them in a title or note makes the whole SVG fail to open.
 */
const esc = (s: string) =>
  s
    .replace(/[\ud800-\udbff][\udc00-\udfff]|[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/g, (c) => (c.length === 2 ? c : ''))
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** SVG document (millimetre units). */
export function toSvg(items: Item[], w: number, h: number, opts: { background?: string; ink?: string; font?: string } = {}): string {
  const ink = opts.ink ?? '#000';
  const font = opts.font ?? 'Helvetica, Arial, sans-serif';
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" font-family="${esc(font)}">`);
  parts.push(`<rect x="0" y="0" width="${w}" height="${h}" fill="${opts.background ?? '#fff'}"/>`);
  let view: string | undefined;
  for (const it of items) {
    const v = (it as { view?: string }).view;
    if (v !== view) {
      if (view) parts.push('</g>');
      if (v) parts.push(`<g data-view="${esc(v)}">`);
      view = v;
    }
    const start = parts.length;
    switch (it.t) {
      case 'path':
        parts.push(`<path d="${it.d}" transform="translate(${it.tx.toFixed(4)} ${it.ty.toFixed(4)}) scale(${it.s})" fill="${it.fill ?? 'none'}"${it.fill ? ' fill-rule="evenodd" stroke="none"' : ` stroke="${ink}" stroke-width="${(it.w / it.s).toFixed(5)}" stroke-linecap="round" stroke-linejoin="round"${it.dash ? ` stroke-dasharray="${it.dash.map((x) => (x / it.s).toFixed(4)).join(' ')}"` : ''}`}/>`);
        break;
      case 'line':
        parts.push(`<line x1="${it.x1}" y1="${it.y1}" x2="${it.x2}" y2="${it.y2}" stroke="${ink}" stroke-width="${it.w}"${it.dash ? ` stroke-dasharray="${it.dash.join(' ')}"` : ''}/>`);
        break;
      case 'rect':
        parts.push(`<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" fill="${it.fill ? '#fff' : 'none'}" stroke="${ink}" stroke-width="${it.sw}"/>`);
        break;
      case 'tri':
        parts.push(`<path d="M${it.a[0]} ${it.a[1]}L${it.b[0]} ${it.b[1]}L${it.c[0]} ${it.c[1]}Z" fill="${ink}"/>`);
        break;
      case 'circle':
        parts.push(`<circle cx="${it.x}" cy="${it.y}" r="${it.r}" fill="none" stroke="${ink}" stroke-width="${it.sw}"/>`);
        break;
      case 'image':
        parts.push(`<image x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" href="${esc(it.href)}" preserveAspectRatio="none"/>`);
        break;
      case 'text': {
        const anchor = it.anchor === 'middle' ? 'middle' : it.anchor === 'end' ? 'end' : 'start';
        const rot = it.rotate ? ` transform="rotate(${it.rotate} ${it.x} ${it.y})"` : '';
        parts.push(`<text x="${it.x}" y="${it.y}" font-size="${it.size}" text-anchor="${anchor}"${it.bold ? ' font-weight="bold"' : ''} fill="${ink}"${rot}>${esc(it.s)}</text>`);
        break;
      }
    }
    if (it.xf) {
      parts.splice(start, 0, `<g transform="rotate(${it.xf.angle} ${it.xf.cx} ${it.xf.cy})">`);
      parts.push('</g>');
    }
  }
  if (view) parts.push('</g>');
  parts.push('</svg>');
  return parts.join('');
}

function drawItems(pdf: PdfPage, items: Item[]) {
  for (const it of items) {
    const xf = it.xf;
    switch (it.t) {
      case 'path': pdf.path(it.d, it.tx, it.ty, it.s, { width: it.w, dash: it.dash, fillGray: it.fill ? (it.fillGray ?? 0.86) : undefined }, xf); break;
      case 'line': {
        const a = rotateItemPoint(it.x1, it.y1, xf), b = rotateItemPoint(it.x2, it.y2, xf);
        pdf.line(a[0], a[1], b[0], b[1], { width: it.w, dash: it.dash });
        break;
      }
      case 'rect': {
        const pts = [[it.x, it.y], [it.x + it.w, it.y], [it.x + it.w, it.y + it.h], [it.x, it.y + it.h]]
          .map(([x, y]) => rotateItemPoint(x, y, xf));
        const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        pdf.rect(Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), { width: it.sw, fill: it.fill });
        break;
      }
      case 'tri': {
        const a = rotateItemPoint(it.a[0], it.a[1], xf), b = rotateItemPoint(it.b[0], it.b[1], xf), c = rotateItemPoint(it.c[0], it.c[1], xf);
        pdf.triangle(a, b, c);
        break;
      }
      case 'circle': {
        const c = rotateItemPoint(it.x, it.y, xf);
        pdf.circle(c[0], c[1], it.r, { width: it.sw });
        break;
      }
      case 'image': {
        pdf.image(it.href, it.x, it.y, it.w, it.h, it.pxW, it.pxH);
        break;
      }
      case 'text': {
        const p = rotateItemPoint(it.x, it.y, xf);
        pdf.text(it.s, p[0], p[1], it.size, { bold: it.bold, anchor: it.anchor, rotate: it.rotate || xf ? -(it.rotate ?? 0) - (xf?.angle ?? 0) : undefined });
        break;
      }
    }
  }
}

export function toPdf(items: Item[], w: number, h: number, title: string): Uint8Array {
  const pdf = new PdfPage(w, h);
  drawItems(pdf, items);
  return pdf.build(title);
}

/** One PDF with every sheet, in sheet order. */
export function toPdfPages(sheets: { items: Item[]; w: number; h: number }[], title: string): Uint8Array {
  return buildPdf(sheets.map((s) => ({ widthMm: s.w, heightMm: s.h, draw: (page: PdfPage) => drawItems(page, s.items) })), title);
}
