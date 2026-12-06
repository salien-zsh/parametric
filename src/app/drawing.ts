// Drawing workspace: a paper sheet with projected views of the part (hidden
// lines dashed), overall dimensions and a title block. Views can be dragged,
// added and removed; the sheet exports to PDF and SVG.

import type { ProjectionResult } from '../kernel/protocol';
import type { DrawingAngleLine, DrawingAnchor, DrawingChangeRow, DrawingDatumModifier, DrawingDimension, DrawingDimensionFormat, DrawingDoc, DrawingFeatureRow, DrawingFont, DrawingGdtModifier, DrawingGdtSymbol, DrawingRoughnessSymbol, DrawingSketch, DrawingView, DrawingViewBreak, DrawingViewDisplayStyle, DrawingViewKind, DrawingWeld, EdgeRef, FaceRef, SectionAxis, SheetSize } from '../model/types';
import type { Vec3 } from '../math/vec';
import { UNIT_SYSTEMS, formatNumber } from '../model/units';
import { SHEET_LABELS, SHEETS, STANDARD_SCALES, VIEW_DIRS, VIEW_LABELS, angularPreviewItems, buildSheet, calloutPreviewItems, datumPreviewItems, dimensionAngleDegrees, dimensionPreviewItems, dimensionValueLabel, drawingFontFamily, framePreviewItems, noteWidth, parseScaleLabel, projectedSize, resolveDrawingStyle, roughnessPreviewItems, scaleLabel, sheetDims, standardLayout, textPreviewItems, toPdfPages, toSvg, toleranceSuffix, viewDisplayStyle, viewHasLabel, weldPreviewItems, type Item, type ViewAnnotations, type ViewFrame } from '../drawing/sheet';
import { cross, dot, normalize, toWorld } from '../math/vec';
import { THREAD_PRESETS } from '../model/features';
import { componentInstanceCount } from '../model/assembly';
import { toDxf } from '../drawing/dxf';
import { download, safeName } from '../platform/files';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { openMenu, type MenuItem } from '../ui/menu';
import { toast, showDialog } from '../ui/overlay';
import type { App } from './app';
import { PropertyPanel, checkbox, numberField, section, selectField } from './pm';
import { tr } from '../i18n';

/**
 * Where a drawing view looks from, and for a section view the plane it cuts at.
 * `center` is the middle of the model, so the section offset reads from there.
 */
/** Closest point on the projected polylines, so a dimension can snap to an edge, not just a vertex. */
function projectionNearest(proj: ProjectionResult, p: [number, number]): [number, number] | null {
  let best: [number, number] | null = null;
  let bestD = Infinity;
  const consider = (a: [number, number], b: [number, number]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
    const hit: [number, number] = [a[0] + dx * t, a[1] + dy * t];
    const d = Math.hypot(hit[0] - p[0], hit[1] - p[1]);
    if (d < bestD) { bestD = d; best = hit; }
  };
  for (const path of [...proj.visible, ...proj.hidden]) {
    // Walk the path commands rather than every number: arc radius and flags are not points.
    const parts = [...path.matchAll(/([MLAZ])|(-?\d+(?:\.\d+)?)/g)];
    let i = 0, prev: [number, number] | null = null, first: [number, number] | null = null;
    const num = (at: number): [number, number] => [Number(parts[at][2]), Number(parts[at + 1][2])];
    while (i < parts.length) {
      const cmd = parts[i][1];
      if (!cmd) { i++; continue; }
      i++;
      if (cmd === 'Z') {
        if (first && prev) consider(prev, first);
        continue;
      }
      while (i < parts.length && !parts[i][1]) {
        const end = cmd === 'A' ? num(i + 5) : num(i);
        if (Number.isNaN(end[0]) || Number.isNaN(end[1])) break;
        if (prev) consider(prev, end);
        else first = end;
        prev = end;
        i += cmd === 'A' ? 7 : 2;
      }
      if (!first) first = prev;
    }
  }
  return best;
}

/** Every real segment start and end, so endpoint snaps do not land on arc flags. */
function projectionEndpoints(proj: ProjectionResult): [number, number][] {
  const out: [number, number][] = [];
  for (const path of [...proj.visible, ...proj.hidden]) {
    const parts = [...path.matchAll(/([MLAZ])|(-?\d+(?:\.\d+)?)/g)];
    let i = 0;
    while (i < parts.length) {
      const cmd = parts[i][1];
      if (!cmd) { i++; continue; }
      i++;
      if (cmd === 'Z') continue;
      while (i < parts.length && !parts[i][1]) {
        const end: [number, number] = [Number(parts[i][2]), Number(parts[i + 1][2])];
        if (!Number.isNaN(end[0]) && !Number.isNaN(end[1])) out.push(end);
        i += cmd === 'A' ? 7 : 2;
      }
    }
  }
  return out;
}

/** Nearest whole edge, with both ends, for Fusion-style edge highlighting. */
function projectionEdgeNearest(proj: ProjectionResult, p: [number, number]): { a: [number, number]; b: [number, number]; hit: [number, number]; d: number } | null {
  let best: { a: [number, number]; b: [number, number]; hit: [number, number]; d: number } | null = null;
  const consider = (a: [number, number], b: [number, number]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
    const hit: [number, number] = [a[0] + dx * t, a[1] + dy * t];
    const d = Math.hypot(hit[0] - p[0], hit[1] - p[1]);
    if (!best || d < best.d) best = { a, b, hit, d };
  };
  for (const path of [...proj.visible, ...proj.hidden]) {
    const parts = [...path.matchAll(/([MLAZ])|(-?\d+(?:\.\d+)?)/g)];
    let i = 0, prev: [number, number] | null = null, first: [number, number] | null = null;
    const num = (at: number): [number, number] => [Number(parts[at]?.[2]), Number(parts[at + 1]?.[2])];
    while (i < parts.length) {
      const cmd = parts[i][1];
      if (!cmd) { i++; continue; }
      i++;
      if (cmd === 'Z') {
        if (first && prev) consider(prev, first);
        continue;
      }
      while (i < parts.length && !parts[i][1]) {
        const end = cmd === 'A' ? num(i + 5) : num(i);
        if (Number.isNaN(end[0]) || Number.isNaN(end[1])) break;
        if (prev) consider(prev, end);
        else first = end;
        prev = end;
        i += cmd === 'A' ? 7 : 2;
      }
      if (!first) first = prev;
    }
  }
  return best;
}

/** Intersection of two view-local lines, or null when they are parallel. */
function intersectLocal(
  a1: [number, number], b1: [number, number], a2: [number, number], b2: [number, number],
): [number, number] | null {
  const d1x = b1[0] - a1[0], d1y = b1[1] - a1[1];
  const d2x = b2[0] - a2[0], d2y = b2[1] - a2[1];
  const den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((a2[0] - a1[0]) * d2y - (a2[1] - a1[1]) * d2x) / den;
  return [a1[0] + d1x * t, a1[1] + d1y * t];
}

type DimensionMode = 'aligned' | 'horizontal' | 'vertical' | 'diameter' | 'radius' | 'angular' | 'ordinate' | 'jogged' | 'arclength';

/** The paper axes of a view: world points project to [dot(p,u), -dot(p,up)]. */
function viewBasis(v: DrawingView, center: Vec3, face?: { type: string; normal?: Vec3; frame?: { x: Vec3 } } | null) {
  const { dir, x } = viewRequest(v, center, face);
  const u = normalize(x);
  return { dir, u, up: cross(dir, u) };
}

function projectWorld(p: Vec3, basis: { u: Vec3; up: Vec3 }): [number, number] {
  return [dot(p, basis.u), -dot(p, basis.up)];
}

/** Endpoints where an infinite line through (cx, cy) crosses a rectangle. */
function clipLineToRect(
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
  unique.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  return [unique[0], unique[unique.length - 1]];
}

/** Path parameter of the closest point on a straight projected edge. */
function segmentT(a: [number, number], b: [number, number], p: [number, number]): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  return len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
}

function viewRequest(
  v: DrawingView,
  center: Vec3,
  face?: { type: string; normal?: Vec3; frame?: { x: Vec3 } } | null,
): { dir: Vec3; x: Vec3; cut?: { p: Vec3; n: Vec3; depthMode?: 'full' | 'cutOnly' | 'distance'; depth?: number }; breaks?: DrawingViewBreak[]; breakOrigin?: number } {
  let request: { dir: Vec3; x: Vec3; cut?: { p: Vec3; n: Vec3; depthMode?: 'full' | 'cutOnly' | 'distance'; depth?: number } };
  // An auxiliary view looks square on at a planar face.
  if (v.kind === 'auxiliary' && face?.normal) {
    const dir = face.normal;
    const fx = face.frame?.x;
    // A paper x axis in the face plane: the face frame unless it is parallel to the normal.
    const perp = fx && Math.abs(dot(fx, dir)) < 0.999 ? fx : (Math.abs(dir[0]) > 0.9 ? [0, 1, 0] as Vec3 : [1, 0, 0] as Vec3);
    const x = normalize(cross(perp, dir));
    request = { dir, x };
  } else if (v.kind !== 'section') {
    request = VIEW_DIRS[v.kind];
  } else {
    const s = v.section ?? { axis: 'x' as SectionAxis, offset: 0, flip: false };
    if (s.normal && s.line) {
      // An arbitrary cutting line keeps its plane and in-plane direction in model space.
      const sign = s.flip ? -1 : 1;
      const dir: Vec3 = [s.normal[0] * sign, s.normal[1] * sign, s.normal[2] * sign];
      const p: Vec3 = [
        center[0] + s.normal[0] * s.offset,
        center[1] + s.normal[1] * s.offset,
        center[2] + s.normal[2] * s.offset,
      ];
      request = { dir, x: normalize(s.line), cut: { p, n: dir, depthMode: s.depthMode, depth: s.depth } };
    } else {
      const axis: Vec3 = s.axis === 'x' ? [1, 0, 0] : s.axis === 'y' ? [0, 1, 0] : [0, 0, 1];
      const sign = s.flip ? -1 : 1;
      const dir: Vec3 = [axis[0] * sign, axis[1] * sign, axis[2] * sign];
      const x: Vec3 = s.axis === 'x' ? [0, 1, 0] : [1, 0, 0];
      const p: Vec3 = [center[0] + axis[0] * s.offset, center[1] + axis[1] * s.offset, center[2] + axis[2] * s.offset];
      request = { dir, x, cut: { p, n: dir, depthMode: s.depthMode, depth: s.depth } };
    }
  }
  if (!v.breaks?.length) return request;
  const u = normalize(request.x);
  const up = normalize(cross(request.dir, u));
  const breakAxis = v.breaks[0].orientation === 'vertical' ? up : u;
  return { ...request, breaks: v.breaks, breakOrigin: dot(center, breakAxis) };
}

/** What a view's projection depends on, besides the model version. */
const viewSig = (v: DrawingView) => JSON.stringify([
  v.kind === 'section' ? v.section ?? { axis: 'x', offset: 0, flip: false } : null,
  v.kind === 'auxiliary' ? v.auxiliary ?? null : null,
  v.breaks ?? null,
]);

/** YYYY-MM-DD in the user's time zone (toISOString gives the UTC day, a day off in the evening or morning). */
function localDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export class DrawingWorkspace {
  readonly el: HTMLElement;
  private host: HTMLElement;
  private paper: HTMLElement;
  private selBox: HTMLElement;
  /** Two grips on a selected centreline, dragged to stretch its ends. */
  private clHandles: HTMLElement[] = [];
  active = false;
  selected: string | null = null;
  private zoom = 1;
  private pan = { x: 0, y: 0 };
  private cache = new Map<string, { kind: DrawingViewKind; version: number; sig: string; result: ProjectionResult }>();
  private frames: ViewFrame[] = [];
  /** Inline value editor opened by double-clicking a dimension. */
  private dimEditor: HTMLElement | null = null;
  /** Last click, so a dimension can be edited without relying on dblclick after pointer capture. */
  private lastDown: { t: number; x: number; y: number } | null = null;
  /** Manual dimension tool: picks projected geometry, then places the dimension. */
  private dimTool = false;
  private dimMode: DimensionMode = 'aligned';
  /** Dimension command palette defaults, applied to dimensions placed next. */
  dimPrefix = '';
  dimTolUpper: number | null = null;
  dimTolLower: number | null = null;
  private dimSeries: 'chain' | 'baseline' | null = null;
  private seriesFirst: { view: string; p: [number, number] } | null = null;
  private seriesPrev: { view: string; p: [number, number] } | null = null;
  private seriesRow = 0;
  private dimFirst: { view: string; p: [number, number]; anchor: DrawingAnchor | null } | null = null;
  /** Diameter/radius tool: the circle picked by the first click. */
  private dimCircle: { view: string; center: [number, number]; radius: number; scale: number; ref: EdgeRef } | null = null;
  /** Angle tool: the first edge, then the second edge, then the arc position. */
  private angleFirst: { view: string; line: DrawingAngleLine } | null = null;
  private anglePending: { view: string; lines: [DrawingAngleLine, DrawingAngleLine] } | null = null;
  /** Linear dimension waiting for its third click: the dimension-line position. */
  private dimPending: { view: string; a: [number, number]; b: [number, number]; anchors?: [DrawingAnchor, DrawingAnchor] } | null = null;
  /** Ordinate tool: the datum point, then each feature point. */
  private ordinateFirst: { view: string; p: [number, number] } | null = null;
  private ordinateRow = 0;
  /** A view command waiting for the user to click where it should sit. */
  private pendingView: DrawingViewKind | null = null;
  /** Create View palette: add centre marks to the placed view. */
  placementCenters = false;
  /** Text palette: height in sheet millimetres for the next note. */
  textHeightDefault: number | null = null;
  textBoldDefault = false;
  /** Surface roughness palette defaults for the next symbol. */
  roughSymbol: DrawingRoughnessSymbol = 'material';
  roughParameter: 'Ra' | 'Rz' = 'Ra';
  roughValue = 3.2;
  /** Break View command: pick the view, then the band start and end. */
  private breakCreate: { step: 'source' | 'start' | 'end'; source?: string; orientation?: 'horizontal' | 'vertical'; start?: number } | null = null;
  /** Create Sketch: active paper-space tool and the sketch it draws into. */
  sketchTool: 'line' | 'rectangle' | 'circle' | null = null;
  private sketchId: string | null = null;
  private sketchFirst: [number, number] | null = null;
  /** Centreline tools: line/symmetry pick two or three points, mark/circular pick a circle. */
  private centerTool: 'line' | 'mark' | 'symmetry' | 'circular' | null = null;
  private centerFirst: { view: string; p: [number, number] } | null = null;
  /** Edge Extension: the edge end picked, and the direction it should continue. */
  private extensionTool = false;
  private extensionFirst: { view: string; p: [number, number]; dir: [number, number] } | null = null;
  /** Insert Image: a JPEG data URL waiting for its placement click. */
  private imagePending: { href: string; pxW: number; pxH: number } | null = null;
  /** Curve Min Max: the first picked curve or circle. */
  private curveFirst: { view: string; a: [number, number]; b: [number, number]; c?: [number, number]; r?: number } | null = null;
  private curveTool = false;
  private centerSecond: { view: string; p: [number, number] } | null = null;
  /** Text tool: a plain note, or a leader note that first picks a projected point. */
  private textTool: 'text' | 'leader' | null = null;
  private textLeader: { view: string; p: [number, number] } | null = null;
  /** Revision-cloud tool: drag a rectangle around the changed region. */
  private revisionTool = false;
  private revisionStart: [number, number] | null = null;
  private revisionCurrent: [number, number] | null = null;
  /** Breakout View: drag a closed region on a base view. */
  private breakoutTool = false;
  private breakoutView: string | null = null;
  private breakoutStart: [number, number] | null = null;
  private breakoutCurrent: [number, number] | null = null;
  /** Weld-symbol tool. */
  private weldTool = false;
  /** A manually placed detail view waiting for its window centre and rim on the source view. */
  private detailPick: { id: string; step: 'centre' | 'radius'; source?: string; centre?: [number, number] } | null = null;
  /** Dimension whose tolerance editor is open in the PropertyManager. */
  selectedDimension: string | null = null;
  /** Match Dimension: copy this dimension's format onto the ones clicked next. */
  private matchTool = false;
  private matchSource: DrawingDimension | null = null;
  /** Standard overall dimension of a view selected on the sheet. */
  selectedStandardDim: { view: string; axis: 'width' | 'height' } | null = null;
  /** Roughness symbol whose editor is open in the PropertyManager. */
  selectedRoughness: string | null = null;
  /** Datum symbol whose editor is open in the PropertyManager. */
  selectedDatum: string | null = null;
  /** Feature-control frame whose editor is open in the PropertyManager. */
  selectedFrame: string | null = null;
  /** Centreline or centre mark selected in the browser. */
  selectedCenterline: string | null = null;
  /** Text note, revision cloud or weld symbol selected on the sheet. */
  selectedText: string | null = null;
  selectedRevision: string | null = null;
  selectedWeld: string | null = null;
  /** Node picked in the drawing browser; survives panel rebuilds. */
  browserFocus = 'sheet';
  /** Folders folded in the Fusion browser; survives panel rebuilds. */
  collapsedFolders = new Set<string>();
  /** Tolerance callout tool: one click adds a framed note with a leader. */
  private calloutTool = false;
  /** Surface-roughness tool: one click adds a GB/T 131 symbol. */
  private roughnessTool = false;
  /** Datum feature-symbol tool. */
  private datumTool = false;
  /** Feature-control-frame tool. */
  private frameTool = false;
  /** A symbol whose feature point is chosen and is waiting for the click that places its leader end. */
  private annotationPending: {
    kind: 'callout' | 'roughness' | 'datum' | 'frame' | 'weld';
    view: string;
    p: [number, number];
    end: [number, number];
    label?: string;
    text?: string;
  } | null = null;
  /** Base view waiting for a click that creates its projected view. */
  private projectedParent: string | null = null;
  /** Scale and display style chosen in the Fusion-style Create View panel. */
  placementScale: number | null = null;
  placementStyle: DrawingViewDisplayStyle | null = null;
  /** Fusion's Create View panel is confirmed with OK before the click that places the view. */
  private placementConfirmedFor: string | null = null;
  /** Detail command: draw the window on the source view, then place the detail. */
  private detailCreate: { source: string; step: 'centre' | 'radius' | 'place'; centre?: [number, number]; radius?: number } | null = null;
  /** Section command: put the cutting line on the base view, then place the section. */
  private sectionCreate: {
    source: string;
    step: 'source' | 'start' | 'end' | 'place';
    start?: [number, number];
    angle?: number;
    at?: [number, number];
    arrow?: [number, number];
    axis?: SectionAxis;
    offset?: number;
    normal?: Vec3;
    line?: Vec3;
  } | null = null;
  /** Offset picked on the base view, consumed by the next section addView call. */
  private sectionSeed: {
    source: string; axis: SectionAxis; offset: number;
    angle?: number; at?: [number, number]; arrow?: [number, number]; normal?: Vec3; line?: Vec3;
  } | null = null;
  /** Planar face chosen for the next auxiliary view. */
  auxiliaryFace = '';
  private pending = false;
  /** A refresh was asked for while views were being projected. */
  private refreshAgain = false;
  /** What the drawing PropertyManager shows, to rebuild it only when that changes. */
  private panelKey = '';
  /** 0 is the first sheet (the drawing document itself); 1.. are the extra sheets. */
  private activeSheet = 0;
  private panelChanging = false;
  private layoutPending = false;
  private sheetW = 297;
  private sheetH = 210;
  /** Live snap/preview overlay drawn above the sheet while a dimension is placed. */
  private hintLayer!: HTMLElement;
  /** Fusion's sheet tabs sit along the bottom edge of the graphics area. */
  private sheetbar!: HTMLElement;
  /** Fusion floats the Create View settings above the sheet instead of the left pane. */
  private createFloat!: HTMLElement;
  /** Fusion Add Sheet card: format and orientation before the tab is added. */
  private sheetFloat!: HTMLElement;
  /** The live command's floating palette, right of the sheet, as Fusion shows it. */
  private commandFloat!: HTMLElement;
  private commandFloatOpen = false;
  private createKey = '';
  /** Fusion's Modify commands keep a floating dialog open until OK or Cancel. */
  private transformFloat: HTMLDivElement;
  private transformMode: 'rotate' | 'move' | null = null;
  private transformKey = '';
  private transformOrigin: { id: string; rotation: 0 | 90 | 180 | 270; x: number; y: number } | null = null;
  private hoverHit: { kind: 'endpoint' | 'edge' | 'circle'; view: string; p?: [number, number]; a?: [number, number]; b?: [number, number]; center?: [number, number]; radius?: number } | null = null;
  private hoverAt: [number, number] | null = null;
  /** A placed dimension under the pointer, ready to drag its line. */
  private hoverDim: string | null = null;

  constructor(private app: App) {
    this.paper = h('div', { class: 'paper', role: 'img', 'aria-label': tr("Drawing sheet") });
    this.selBox = h('div', { class: 'view-sel', hidden: true });
    this.clHandles = [
      h('div', { class: 'centerline-handle', hidden: true }),
      h('div', { class: 'centerline-handle', hidden: true }),
    ];
    this.hintLayer = h('div', { class: 'drawing-hints' });
    this.createFloat = h('div', { class: 'drawing-create-float', hidden: true, role: 'dialog', 'aria-label': tr("Drawing View") });
    this.transformFloat = h('div', { class: 'drawing-transform-float', hidden: true, role: 'dialog', 'aria-label': tr("Move or Rotate") });
    this.sheetFloat = h('div', { class: 'drawing-sheet-float', hidden: true, role: 'dialog', 'aria-label': tr("Add Sheet") });
    this.commandFloat = h('div', { class: 'drawing-command-float', hidden: true, role: 'dialog', 'aria-label': tr("Drawing command") });
    this.host = h('div', { class: 'sheet-host' }, this.paper, this.selBox, ...this.clHandles, this.hintLayer);
    this.sheetbar = h('div', { class: 'drawing-sheetbar', role: 'tablist', 'aria-label': tr("Sheets") });
    this.el = h('div', { class: 'drawing-ws', hidden: true, tabindex: '0', 'aria-label': tr("Drawing. Drag views to move them, use the wheel to zoom. Arrow keys move the selected view and Delete removes it.") }, this.host, this.createFloat, this.transformFloat, this.sheetFloat, this.commandFloat,
      h('div', { class: 'drawing-empty', hidden: true }, tr("There is no solid to draw yet. Build the part in the Model tab first.")), this.sheetbar);
    this.createFloat.addEventListener('pointerdown', (event) => event.stopPropagation());
    this.createFloat.addEventListener('wheel', (event) => event.stopPropagation());
    this.sheetFloat.addEventListener('pointerdown', (event) => event.stopPropagation());
    this.sheetFloat.addEventListener('wheel', (event) => event.stopPropagation());
    this.transformFloat.addEventListener('pointerdown', (event) => event.stopPropagation());
    this.transformFloat.addEventListener('wheel', (event) => event.stopPropagation());
    this.commandFloat.addEventListener('pointerdown', (event) => event.stopPropagation());
    this.commandFloat.addEventListener('wheel', (event) => event.stopPropagation());
    this.sheetbar.addEventListener('pointerdown', (event) => event.stopPropagation());
    this.sheetbar.addEventListener('wheel', (event) => event.stopPropagation());
    app.shell.viewport.append(this.el);
    this.bind();
    // A drawing made before the part had a solid is laid out when the solid exists, even
    // if the drawing was left meanwhile; not once another document replaced that part.
    app.store.on((reason) => { if (reason === 'load') this.layoutPending = false; });
  }

  /** The whole drawing document (all sheets). */
  rootDoc(): DrawingDoc | null {
    return this.app.store.doc.drawing ?? null;
  }

  get sheetCount(): number {
    return 1 + (this.rootDoc()?.sheets?.length ?? 0);
  }

  get activeSheetIndex(): number {
    return this.activeSheet;
  }

  /** The sheet being shown and edited. */
  get doc(): DrawingDoc | null {
    const root = this.rootDoc();
    if (!root) return null;
    if (this.activeSheet <= 0) return root;
    return root.sheets?.[this.activeSheet - 1] ?? root;
  }

  // ---------- lifecycle ----------

  open() {
    if (!this.doc) this.create();
    this.activeSheet = 0;
    this.active = true;
    this.el.hidden = false;
    void this.refresh();
    requestAnimationFrame(() => this.fit());
  }

  close() {
    this.refreshAgain = false;
    this.panelKey = '';
    this.active = false;
    this.el.hidden = true;
    if (this.commandFloatOpen) {
      this.commandFloatOpen = false;
      this.commandFloat.hidden = true;
      this.commandFloat.replaceChildren();
      this.app.resumeDrawingTaskPane();
    }
  }

  /** Creates a sheet from the Create Drawing dialog, or a default A3 sheet. */
  create(opts?: { sheet?: SheetSize; landscape?: boolean; customSheet?: { w: number; h: number }; frame?: 'gb' | 'none'; count?: number; standardViews?: boolean }) {
    const b = this.app.bbox;
    const size: SheetSize = opts?.sheet ?? (this.app.store.doc.units === 'IPS' ? 'Letter' : 'A3');
    const landscape = opts?.landscape ?? true;
    const customSheet = opts?.customSheet;
    const frame = opts?.frame ?? (this.app.store.doc.units === 'IPS' ? 'none' as const : 'gb' as const);
    const count = Math.max(1, Math.min(10, opts?.count ?? 1));
    // A blank sheet still gets the scale a standard layout would have chosen,
    // so views added later start at a sensible size.
    const dims = sheetDims({ sheet: size, landscape, customSheet });
    const layout = b ? standardLayout(dims, b.min, b.max) : { scale: 1, views: [] };
    this.layoutPending = !!opts?.standardViews;
    this.app.store.change(tr("Create drawing"), (d) => {
      const base = {
        sheet: size, landscape, ...(customSheet ? { customSheet } : {}), scale: layout.scale, frame, company: '',
        views: [], title: '', drawnBy: '', notes: '',
      };
      d.drawing = base;
      d.drawing.sheets = count > 1
        ? Array.from({ length: count - 1 }, () => ({ ...base, views: [], dimensions: [], centerlines: [], callouts: [], roughness: [], datums: [], featureFrames: [], texts: [], revisions: [], welds: [], sketches: [], images: [] }))
        : undefined;
    });
  }

  /** First entry into the drawing workspace: ask for the sheet before showing it. */
  async promptCreate(): Promise<boolean> {
    if (this.doc) return true;
    const choice = await this.createDialog();
    if (!choice) return false;
    this.create(choice);
    return true;
  }

  private async createDialog() {
    const units = this.app.store.doc.units === 'IPS' ? tr("in") : tr("mm");
    let type: 'auto' | 'manual' = 'auto';
    let standard: 'ISO' | 'GB' = 'ISO';
    let sheet: SheetSize | 'Custom' = this.app.store.doc.units === 'IPS' ? 'Letter' : 'A3';
    let landscape = true;
    let count = 1;
    const sizeOf = (s: SheetSize | 'Custom') => s === 'Custom' ? null : SHEETS[s];
    const initial = sizeOf(sheet) ?? [297, 420];
    let w = landscape ? initial[1] : initial[0];
    let hgt = landscape ? initial[0] : initial[1];

    const auto = h('button', { class: 'btn small primary', type: 'button' }, tr("Automatic"));
    const manual = h('button', { class: 'btn small', type: 'button' }, tr("Manual"));
    const contentHint = h('span', { class: 'hint' }, tr("A new drawing with standard views"));
    const setType = (v: 'auto' | 'manual') => {
      type = v;
      auto.classList.toggle('primary', v === 'auto');
      manual.classList.toggle('primary', v === 'manual');
      contentHint.textContent = v === 'auto' ? tr("A new drawing with standard views") : tr("A new drawing with a blank sheet");
    };
    auto.addEventListener('click', () => setType('auto'));
    manual.addEventListener('click', () => setType('manual'));

    const sheetSelect = h('select', { class: 'input', 'aria-label': tr("Sheet size") }) as HTMLSelectElement;
    for (const key of Object.keys(SHEETS) as SheetSize[]) sheetSelect.append(h('option', { value: key }, `${key} (${SHEETS[key][0]} × ${SHEETS[key][1]} mm)`));
    sheetSelect.append(h('option', { value: 'Custom' }, tr("Custom size")));
    sheetSelect.value = sheet;
    const width = h('input', { class: 'input', type: 'number', min: '50', max: '2000', step: '1', value: String(w), 'aria-label': tr("Sheet width") }) as HTMLInputElement;
    const height = h('input', { class: 'input', type: 'number', min: '50', max: '2000', step: '1', value: String(hgt), 'aria-label': tr("Sheet height") }) as HTMLInputElement;
    const landscapeBtn = h('button', { class: 'btn small primary', type: 'button' }, icon('drawingBaseView', 14), tr("Landscape"));
    const portraitBtn = h('button', { class: 'btn small', type: 'button' }, icon('drawingBaseView', 14), tr("Portrait"));
    const setLandscape = (v: boolean) => {
      landscape = v;
      landscapeBtn.classList.toggle('primary', v);
      portraitBtn.classList.toggle('primary', !v);
      if (sheet !== 'Custom') {
        const dims = SHEETS[sheet];
        w = v ? dims[1] : dims[0];
        hgt = v ? dims[0] : dims[1];
        width.value = String(w);
        height.value = String(hgt);
      }
    };
    landscapeBtn.addEventListener('click', () => setLandscape(true));
    portraitBtn.addEventListener('click', () => setLandscape(false));
    sheetSelect.addEventListener('change', () => {
      sheet = sheetSelect.value as SheetSize | 'Custom';
      if (sheet !== 'Custom') {
        const dims = SHEETS[sheet];
        w = landscape ? dims[1] : dims[0];
        hgt = landscape ? dims[0] : dims[1];
        width.value = String(w);
        height.value = String(hgt);
      }
    });
    const standardSelect = h('select', { class: 'input', 'aria-label': tr("Standard") },
      h('option', { value: 'ISO' }, tr("ISO")), h('option', { value: 'GB' }, tr("GB"))) as HTMLSelectElement;
    standardSelect.addEventListener('change', () => { standard = standardSelect.value as 'ISO' | 'GB'; });
    const countInput = h('input', { class: 'input', type: 'number', min: '1', max: '10', step: '1', value: '1', 'aria-label': tr("Sheet count") }) as HTMLInputElement;
    const row = (label: string, ...control: HTMLElement[]) => h('div', { class: 'row create-row' }, h('span', { class: 'field-label' }, label), ...control);
    const body = [
      h('div', { class: 'drawing-create-head' }, h('span', { class: 'field-label' }, tr("Drawing type")), auto, manual),
      row(tr("Content"), contentHint),
      row(tr("Design file"), h('span', { class: 'input' }, this.app.store.doc.name)),
      row(tr("Standard"), standardSelect),
      row(tr("Units"), h('span', { class: 'input' }, units)),
      row(tr("Sheet size"), sheetSelect),
      row(tr("Width"), width, h('span', { class: 'field-label' }, 'mm')),
      row(tr("Height"), height, h('span', { class: 'field-label' }, 'mm')),
      row(tr("Orientation"), landscapeBtn, portraitBtn),
      row(tr("Sheet count"), countInput),
    ];
    const result = await showDialog({
      title: tr("Create Drawing"),
      className: 'create-drawing-dialog',
      body,
      buttons: [{ label: tr("Cancel"), value: 'cancel' }, { label: tr("OK"), primary: true, value: 'ok' }],
      onAction: (value) => {
        if (value !== 'ok') return true;
        w = Math.max(50, Math.min(2000, Number(width.value) || 0));
        hgt = Math.max(50, Math.min(2000, Number(height.value) || 0));
        count = Math.max(1, Math.min(10, Number(countInput.value) || 1));
        return w >= 50 && hgt >= 50;
      },
      onReady: (_close) => { setType(type); setLandscape(landscape); sheetSelect.focus(); },
    });
    if (result !== 'ok') return null;
    const chosenSheet = sheet as SheetSize | 'Custom';
    const chosenStandard = standard as 'ISO' | 'GB';
    const chosenType = type as 'auto' | 'manual';
    const custom = chosenSheet === 'Custom'
      || (sizeOf(chosenSheet) && (Math.round(w) !== (landscape ? SHEETS[chosenSheet as SheetSize][1] : SHEETS[chosenSheet as SheetSize][0]) || Math.round(hgt) !== (landscape ? SHEETS[chosenSheet as SheetSize][0] : SHEETS[chosenSheet as SheetSize][1])))
      ? { w: Math.round(w), h: Math.round(hgt) }
      : undefined;
    return {
      sheet: chosenSheet === 'Custom' ? 'A3' as SheetSize : chosenSheet,
      landscape,
      customSheet: custom,
      frame: chosenStandard === 'GB' ? 'gb' as const : 'none' as const,
      count,
      standardViews: chosenType === 'auto',
    };
  }

  /** Re-lays out the standard views (keeps sheet settings). */
  relayout() {
    const b = this.app.bbox;
    const d = this.doc;
    if (!d) return;
    if (!b) {
      this.layoutPending = true;
      this.app.setStatus(tr("Waiting for the model to finish building, then standard views are placed."));
      return;
    }
    const layout = standardLayout(sheetDims(d), b.min, b.max, d.showBom === false ? 0 : bomReserve(this.bomRows().length), d.projectionAngle ?? 'third');
    const ids = this.freshViewIds(layout.views.length);
    this.update((doc) => {
      doc.scale = layout.scale;
      doc.views = layout.views.map((v, i) => ({ ...v, id: ids[i] }));
    }, tr("Arrange views"));
  }

  update(fn: (d: DrawingDoc) => void, label = tr("Edit drawing")) {
    this.app.store.change(label, (doc) => {
      const root = doc.drawing;
      if (!root) return;
      const target = this.activeSheet <= 0 ? root : root.sheets?.[this.activeSheet - 1];
      if (target) fn(target);
    });
  }

  /** Picks ids not used by any sheet of the drawing. */
  private freshViewIds(count: number): string[] {
    const used = new Set<string>();
    const root = this.rootDoc();
    for (const sheet of root ? [root, ...(root.sheets ?? [])] : []) for (const v of sheet.views) used.add(v.id);
    const out: string[] = [];
    let n = 1;
    while (out.length < count) {
      const id = `v${n++}`;
      if (!used.has(id)) { used.add(id); out.push(id); }
    }
    return out;
  }

  private nextViewId(): string {
    return this.freshViewIds(1)[0];
  }

  /** Picks an id not used by any sketch on any sheet. */
  private nextSketchId(): string {
    const used = new Set<string>();
    const root = this.rootDoc();
    for (const sheet of root ? [root, ...(root.sheets ?? [])] : []) for (const s of sheet.sketches ?? []) used.add(s.id);
    let n = 1;
    while (used.has(`s${n}`)) n++;
    return `s${n}`;
  }

  /** Starts a paper-space sketch and makes the chosen tool active. */
  startSketch(tool: 'line' | 'rectangle' | 'circle' = 'line') {
    if (!this.doc) return;
    this.stopNoteTools();
    this.pendingView = null;
    this.projectedParent = null;
    this.breakCreate = null;
    this.detailPick = null;
    this.sketchTool = tool;
    this.sketchId = null;
    this.sketchFirst = null;
    this.el.style.cursor = 'crosshair';
    this.el.focus({ preventScroll: true });
    this.app.setStatus(this.sketchPrompt(tool));
    this.drawHints();
  }

  /** Switches the active sketch tool without starting another sketch. */
  setSketchTool(tool: 'line' | 'rectangle' | 'circle') {
    if (!this.doc) return;
    this.sketchTool = tool;
    this.sketchFirst = null;
    this.el.style.cursor = 'crosshair';
    this.el.focus({ preventScroll: true });
    this.app.setStatus(this.sketchPrompt(tool));
    this.drawHints();
  }

  /** Ends the sketch command; Esc in the sketch does the same. */
  finishSketch() {
    this.sketchTool = null;
    this.sketchId = null;
    this.sketchFirst = null;
    this.el.style.cursor = '';
    this.hintLayer.innerHTML = '';
    this.app.setStatus(this.defaultDrawingStatus());
  }

  /** Removes one paper-space sketch and stops drawing it if it was active. */
  deleteSketch(id: string) {
    if (this.sketchId === id) this.finishSketch();
    this.update((doc) => { doc.sketches = (doc.sketches ?? []).filter((s) => s.id !== id); }, tr("Delete sketch"));
  }

  private sketchPrompt(tool: 'line' | 'rectangle' | 'circle') {
    if (tool === 'line') return this.sketchFirst ? tr("Click the line end (Esc to finish the sketch).") : tr("Click the line start (Esc to finish the sketch).");
    if (tool === 'rectangle') return this.sketchFirst ? tr("Click the opposite corner (Esc to finish the sketch).") : tr("Click the first corner (Esc to finish the sketch).");
    return this.sketchFirst ? tr("Click a point on the circle (Esc to finish the sketch).") : tr("Click the circle centre (Esc to finish the sketch).");
  }

  /** Live preview of the line, rectangle or circle the next click will add. */
  private drawSketchHint() {
    const d = this.doc;
    const p = this.hoverAt;
    if (!d || !p || !this.hintLayer) return;
    const style = resolveDrawingStyle(d.style);
    const px = this.px();
    const items: Item[] = [{ t: 'circle', x: p[0], y: p[1], r: 2.2 * px, sw: 1.4 * px }];
    const first = this.sketchFirst;
    if (first) {
      if (this.sketchTool === 'line') {
        items.push({ t: 'line', x1: first[0], y1: first[1], x2: p[0], y2: p[1], w: 1.4 * px, dash: [5 * px, 2 * px] });
      } else if (this.sketchTool === 'rectangle') {
        items.push({ t: 'rect', x: Math.min(first[0], p[0]), y: Math.min(first[1], p[1]), w: Math.abs(p[0] - first[0]), h: Math.abs(p[1] - first[1]), sw: 1.2 * px });
      } else {
        items.push({ t: 'circle', x: first[0], y: first[1], r: Math.hypot(p[0] - first[0], p[1] - first[1]), sw: 1.2 * px });
      }
      items.push({ t: 'circle', x: first[0], y: first[1], r: 2.2 * px, sw: 1.4 * px });
    }
    this.paintHints(items, style);
  }

  /** Text or Leader Text: the next click places the note, after picking a point for a leader. */
  startText(leader = false) {
    this.finishSketch();
    this.calloutTool = false;
    this.roughnessTool = false;
    this.datumTool = false;
    this.frameTool = false;
    this.weldTool = false;
    this.dimTool = false;
    this.centerTool = null;
    this.revisionTool = false;
    this.annotationPending = null;
    this.projectedParent = null;
    this.textTool = leader ? 'leader' : 'text';
    this.textLeader = null;
    this.el.style.cursor = 'crosshair';
    this.app.setStatus(leader
      ? tr("Leader Text: click a point on the projected geometry, then where the text should sit.")
      : tr("Text: click where the note should sit."));
    this.syncPanel();
  }

  private finishText() {
    this.textTool = null;
    this.textLeader = null;
    this.hoverHit = null;
    this.hoverAt = null;
    this.el.style.cursor = '';
    this.drawHints();
    this.syncPanel();
  }

  /** Other commands end the note, weld and revision-cloud tools so only one is live. */
  private stopNoteTools() {    this.textTool = null;
    this.textLeader = null;
    this.weldTool = false;
    this.revisionTool = false;
    this.revisionStart = null;
    this.revisionCurrent = null;
    this.breakoutTool = false;
    this.breakoutView = null;
    this.breakoutStart = null;
    this.breakoutCurrent = null;
  }

  /** Ends a live drawing command from its palette, equivalent to Esc. */
  cancelCommand() {
    this.dimTool = false;
    this.dimSeries = null;
    this.dimFirst = null;
    this.centerTool = null;
    this.curveTool = false;
    this.curveFirst = null;
    this.roughnessTool = false;
    this.textTool = null;
    this.textLeader = null;
    this.pendingView = null;
    this.projectedParent = null;
    this.breakCreate = null;
    this.detailCreate = null;
    this.sectionCreate = null;
    this.detailPick = null;
    this.annotationPending = null;
    this.el.style.cursor = '';
    this.app.setStatus(tr("Command ended."));
    this.drawHints();
    this.syncPanel();
  }

  private pickTextPoint(x: number, y: number) {
    const d = this.doc;
    if (!d || !this.textTool) return;
    if (this.textTool === 'leader' && !this.textLeader) {
      const hit = this.annotationHitAt(x, y);
      if (!hit?.p) { this.app.setStatus(tr("Pick a point on the projected geometry.")); return; }
      this.textLeader = { view: hit.view, p: [...hit.p] as [number, number] };
      this.hoverHit = hit;
      this.hoverAt = [x, y];
      this.app.setStatus(tr("Point picked. Click where the leader text should sit."));
      this.drawHints();
      return;
    }
    const used = new Set((d.texts ?? []).map((t) => t.id));
    let n = used.size + 1;
    while (used.has(`text${n}`)) n++;
    const note = {
      id: `text${n}`,
      x: Math.round(x * 1000) / 1000,
      y: Math.round(y * 1000) / 1000,
      text: tr("Text"),
      ...(this.textHeightDefault ? { height: this.textHeightDefault } : {}),
      ...(this.textBoldDefault ? { bold: true } : {}),
      ...(this.textLeader ? { leader: this.textLeader } : {}),
    };
    this.update((doc) => { doc.texts = [...(doc.texts ?? []), note]; }, tr("Add text"));
    this.browserFocus = 'texts';
    this.finishText();
    this.syncPanel();
    this.app.setStatus(tr("Text placed. Edit its wording in the Text panel."));
  }

  /** Revision Cloud: down-drag defines the rectangle the cloud wraps. */
  toggleRevisionCloud() {
    this.revisionTool = !this.revisionTool;
    this.calloutTool = false;
    this.roughnessTool = false;
    this.datumTool = false;
    this.frameTool = false;
    this.weldTool = false;
    this.textTool = null;
    this.textLeader = null;
    this.dimTool = false;
    this.centerTool = null;
    this.annotationPending = null;
    this.projectedParent = null;
    this.revisionStart = null;
    this.revisionCurrent = null;
    this.el.style.cursor = this.revisionTool ? 'crosshair' : '';
    this.drawHints();
    this.app.setStatus(this.revisionTool ? tr("Revision Cloud: drag a rectangle around the changed region.") : this.defaultDrawingStatus());
  }

  private finishRevisionAt(start: [number, number], end: [number, number]) {
    const d = this.doc;
    if (!d) return;
    const x = Math.round(Math.min(start[0], end[0]) * 1000) / 1000;
    const y = Math.round(Math.min(start[1], end[1]) * 1000) / 1000;
    const w = Math.round(Math.abs(end[0] - start[0]) * 1000) / 1000;
    const h = Math.round(Math.abs(end[1] - start[1]) * 1000) / 1000;
    if (w < 5 || h < 3) {
      this.app.setStatus(tr("Drag a larger area for the revision cloud."));
      return;
    }
    const used = new Set((d.revisions ?? []).map((r) => r.id));
    let n = used.size + 1;
    while (used.has(`rev${n}`)) n++;
    this.update((doc) => {
      doc.revisions = [...(doc.revisions ?? []), { id: `rev${n}`, x, y, w, h, label: doc.revision || undefined }];
    }, tr("Add revision cloud"));
    this.revisionTool = false;
    this.browserFocus = 'revisions';
    this.el.style.cursor = '';
    this.drawHints();
    this.syncPanel();
    this.app.setStatus(tr("Revision cloud added. Edit its label in the panel."));
  }

  /** Fusion Breakout View: cut a closed region into the selected view. */
  toggleBreakoutTool() {
    if (!this.selected) {
      this.app.setStatus(tr("Select a view before creating a breakout."));
      return;
    }
    this.stopNoteTools();
    this.breakoutTool = true;
    this.breakoutView = this.selected;
    this.el.style.cursor = 'crosshair';
    this.drawHints();
    this.app.setStatus(tr("Breakout View: drag a closed region on the view to expose what is behind its front face."));
  }

  private finishBreakoutAt(start: [number, number], end: [number, number]) {
    const d = this.doc;
    if (!d) return;
    const id = this.breakoutView ?? this.viewAt(start[0], start[1]) ?? this.viewAt(end[0], end[1]);
    const view = id ? d.views.find((q) => q.id === id) : undefined;
    const pr = id ? this.cache.get(id)?.result : undefined;
    if (!view || !pr?.bounds) {
      this.app.setStatus(tr("Pick a region inside a projected view."));
      return;
    }
    const s = this.effectiveScale(view);
    const local = (p: [number, number]): [number, number] => this.localAt(view, p[0], p[1])!;
    const a = local(start), b = local(end);
    const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
    const w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1]);
    if (w * s < 5 || h * s < 3) {
      this.app.setStatus(tr("Drag a larger region for the breakout."));
      return;
    }
    this.update((doc) => {
      const q = doc.views.find((r) => r.id === view.id);
      if (!q) return;
      q.breakouts = [...(q.breakouts ?? []), { x, y, w, h }];
    }, tr("Breakout view"));
    this.breakoutTool = false;
    this.breakoutView = null;
    this.el.style.cursor = '';
    this.drawHints();
    this.refreshPanel();
    this.app.setStatus(tr("Breakout added. Remove it from the view panel when it is no longer needed."));
  }

  /** Draws the region the breakout will cut, while the pointer drags. */
  private drawBreakoutHint() {
    const p = this.breakoutCurrent;
    if (!p || !this.breakoutStart || !this.hintLayer) return;
    const d = this.doc;
    if (!d) return;
    const style = resolveDrawingStyle(d.style);
    const s = this.breakoutStart;
    const x = Math.min(s[0], p[0]), y = Math.min(s[1], p[1]);
    const w = Math.abs(p[0] - s[0]), h = Math.abs(p[1] - s[1]);
    this.paintHints([
      { t: 'rect', x, y, w, h, sw: Math.max(style.lineWidth, 0.35) },
      { t: 'text', s: `${w.toFixed(1)} × ${h.toFixed(1)}`, x: x + w / 2, y: y - 1.5, size: style.textHeight * 0.8, anchor: 'middle' },
    ], style);
  }

  /** Draws the rectangle the revision cloud will wrap, while the pointer drags. */
  private drawRevisionHint() {
    const p = this.revisionCurrent;
    if (!p || !this.revisionStart || !this.hintLayer) return;
    const d = this.doc;
    if (!d) return;
    const style = resolveDrawingStyle(d.style);
    const s = this.revisionStart;
    const x = Math.min(s[0], p[0]), y = Math.min(s[1], p[1]);
    const w = Math.abs(p[0] - s[0]), h = Math.abs(p[1] - s[1]);
    this.paintHints([
      { t: 'rect', x, y, w, h, sw: Math.max(style.lineWidth, 0.3) },
      { t: 'text', s: `${w.toFixed(1)} × ${h.toFixed(1)}`, x: x + w / 2, y: y - 1.5, size: style.textHeight * 0.8, anchor: 'middle' },
    ], style);
  }

  /** Crosshair, and the leader when a Leader Text point is already picked. */
  private drawTextHint() {
    const d = this.doc;
    const p = this.hoverAt;
    if (!d || !this.hintLayer) return;
    if (!p) { this.hintLayer.innerHTML = ''; return; }
    const style = resolveDrawingStyle(d.style);
    const px = this.px();
    const items: Item[] = [...textPreviewItems(p, style)];
    if (this.textLeader) {
      const view = d.views.find((v) => v.id === this.textLeader!.view);
      const at = view ? this.sheetPoint(view, this.textLeader.p) : null;
      if (at) {
        items.push({ t: 'line', x1: at[0], y1: at[1], x2: p[0], y2: p[1], w: style.lineWidth });
        items.push({ t: 'rect', x: at[0] - 2.4 * px, y: at[1] - 2.4 * px, w: 4.8 * px, h: 4.8 * px, sw: 1.4 * px });
      }
    }
    this.paintHints(items, style);
  }

  /** Adds one sketch entity to the active sheet, creating its sketch on first use. */
  private addSketchEntity(entity: DrawingSketch['entities'][number]) {
    const id = this.sketchId ?? this.nextSketchId();
    this.sketchId = id;
    this.update((doc) => {
      const sketches = doc.sketches ?? [];
      let sketch = sketches.find((s) => s.id === id);
      if (!sketch) {
        sketch = { id, entities: [] };
        doc.sketches = [...sketches, sketch];
      }
      sketch.entities = [...sketch.entities, entity];
    }, tr("Sketch"));
  }

  /** One click of the active Create Sketch tool. */
  private pickSketchPoint(x: number, y: number) {
    const tool = this.sketchTool;
    if (!tool) return;
    x = Math.round(x * 1000) / 1000;
    y = Math.round(y * 1000) / 1000;
    if (tool === 'line') {
      if (!this.sketchFirst) {
        this.sketchFirst = [x, y];
      } else {
        this.addSketchEntity({ kind: 'line', a: this.sketchFirst, b: [x, y] });
        this.sketchFirst = [x, y];
      }
    } else if (tool === 'rectangle') {
      if (!this.sketchFirst) {
        this.sketchFirst = [x, y];
      } else {
        this.addSketchEntity({ kind: 'rectangle', a: this.sketchFirst, b: [x, y] });
        this.sketchFirst = null;
      }
    } else {
      if (!this.sketchFirst) {
        this.sketchFirst = [x, y];
      } else {
        const r = Math.hypot(x - this.sketchFirst[0], y - this.sketchFirst[1]);
        if (r > 0.05) this.addSketchEntity({ kind: 'circle', c: this.sketchFirst, r });
        this.sketchFirst = null;
      }
    }
    this.app.setStatus(this.sketchPrompt(tool));
    this.drawHints();
  }

  /** Switches to another sheet of the drawing. */
  selectSheet(index: number) {
    const count = this.sheetCount;
    this.activeSheet = Math.max(0, Math.min(count - 1, Math.round(index)));
    this.selected = null;
    this.sketchTool = null;
    this.sketchId = null;
    this.sketchFirst = null;
    this.stopNoteTools();
    this.el.style.cursor = '';
    void this.refresh();
    this.syncPanel();
    this.syncSheetbar();
  }

  /** Adds an empty sheet after the active one and shows it. */
  addSheet(size: SheetSize = this.app.store.doc.units === 'IPS' ? 'Letter' : 'A3', landscape = true, custom?: { w: number; h: number }) {
    const root = this.app.store.doc.drawing;
    if (!root) return;
    this.app.store.change(tr("Add sheet"), (doc) => {
      const root2 = doc.drawing;
      if (!root2) return;
      root2.sheets = [...(root2.sheets ?? []), {
        sheet: size, landscape, ...(custom ? { customSheet: custom } : {}), scale: root.scale, views: [], title: '', drawnBy: '', notes: '',
        frame: root.frame, company: root.company,
      }];
    });
    this.activeSheet = this.sheetCount - 1;
    void this.refresh();
    this.syncPanel();
    this.syncSheetbar();
  }

  /** Opens the Add Sheet card instead of silently adding an A3 sheet. */
  openAddSheet() {
    const d = this.doc;
    if (!d) return;
    const size = selectField<SheetSize | 'Custom'>(tr("Sheet size"), d.customSheet ? 'Custom' : (d.sheet ?? 'A3'), [
      ...(Object.keys(SHEETS) as SheetSize[]).map((s) => ({ value: s, label: `${s} (${SHEETS[s][0]} × ${SHEETS[s][1]} mm)` })),
      { value: 'Custom', label: tr("Custom size") },
    ], () => undefined);
    const customW = h('input', { class: 'input', type: 'number', min: '50', max: '2000', step: '1', 'aria-label': tr("Sheet width") }) as HTMLInputElement;
    const customH = h('input', { class: 'input', type: 'number', min: '50', max: '2000', step: '1', 'aria-label': tr("Sheet height") }) as HTMLInputElement;
    customW.value = customH.value = '';
    if (d.customSheet) { customW.value = String(d.customSheet.w); customH.value = String(d.customSheet.h); }
    const customRow = h('div', { class: 'row', hidden: !d.customSheet }, h('span', { class: 'field-label' }, tr("Width × height (mm)")), customW, customH);
    const sizeSelect = size.querySelector('select') as HTMLSelectElement;
    const landscape = h('input', { type: 'checkbox', 'aria-label': tr("Landscape") }) as HTMLInputElement;
    landscape.checked = d.landscape !== false;
    const syncCustom = () => { customRow.hidden = sizeSelect.value !== 'Custom'; landscape.disabled = sizeSelect.value === 'Custom'; };
    sizeSelect.addEventListener('change', syncCustom);
    syncCustom();
    const cancel = h('button', { class: 'btn small', type: 'button' }, tr("Cancel"));
    cancel.addEventListener('click', () => { this.sheetFloat.hidden = true; this.sheetFloat.replaceChildren(); });
    const ok = h('button', { class: 'btn small primary', type: 'button' }, tr("OK"));
    ok.addEventListener('click', () => {
      const chosen = sizeSelect.value as SheetSize | 'Custom';
      if (chosen === 'Custom') {
        const w = Math.max(50, Math.min(2000, Number(customW.value) || 0));
        const hgt = Math.max(50, Math.min(2000, Number(customH.value) || 0));
        if (w < 50 || hgt < 50) return;
        this.sheetFloat.hidden = true;
        this.sheetFloat.replaceChildren();
        this.addSheet(d.sheet ?? 'A3', true, { w, h: hgt });
        return;
      }
      this.sheetFloat.hidden = true;
      this.sheetFloat.replaceChildren();
      this.addSheet(chosen, landscape.checked);
    });
    this.sheetFloat.replaceChildren(section(tr("Add Sheet"), [
      size,
      h('label', { class: 'check-row' }, landscape, h('span', {}, tr("Landscape"))),
      customRow,
      h('div', { class: 'hint' }, tr("The new sheet uses the current drawing scale.")),
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, cancel, ok),
    ], { icon: 'plus' }));
    this.sheetFloat.hidden = false;
  }

  /** Removes an extra sheet; the first sheet cannot be removed. */
  deleteSheet(index: number) {
    if (index <= 0 || index >= this.sheetCount) return;
    this.app.store.change(tr("Delete sheet"), (doc) => {
      const root = doc.drawing;
      if (root?.sheets) root.sheets = root.sheets.filter((_, i) => i !== index - 1);
    });
    this.activeSheet = Math.max(0, Math.min(this.activeSheet, this.sheetCount - 1));
    this.selected = null;
    void this.refresh();
    this.syncPanel();
    this.syncSheetbar();
  }

  /**
   * A change made with a control of the drawing PropertyManager, which already
   * shows it: the panel is not rebuilt, so focus stays (Tab moves on normally).
   */
  updateFromPanel(fn: (d: DrawingDoc) => void, label: string) {
    this.panelChanging = true;
    try {
      this.update(fn, label);
    } finally {
      this.panelChanging = false;
    }
  }

  /** Focus in a dimension field: later input edits join one undo step. */
  beginPanelEdit(label: string) {
    this.app.store.beginBatch(label);
  }

  /** Leaving the field commits the live edit as a single step. */
  endPanelEdit() {
    this.app.store.endBatch();
  }

  /** Rebuilds the PropertyManager if what it shows changed (not when a view only moved). */
  /** Fusion's command palette: one small floating card for the live command only. */
  private syncCommandFloat() {
    const panel = this.app.drawingPanel;
    const command = this.commandFocus();
    if (!command || !panel || !this.doc) {
      if (this.commandFloatOpen) {
        this.commandFloatOpen = false;
        this.commandFloat.hidden = true;
        this.commandFloat.replaceChildren();
        this.app.resumeDrawingTaskPane();
      }
      return;
    }
    const close = h('button', { class: 'icon-btn', type: 'button', 'aria-label': tr("Close") }, icon('close', 14));
    close.addEventListener('click', () => this.cancelCommand());
    const iconName = command === 'dimension' ? 'smartDimension'
      : command === 'centerline' ? 'centerline'
        : command === 'text' ? 'text'
          : command === 'roughness' ? 'drawingSurfaceFinish'
            : command === 'view' ? 'drawingBaseView' : 'drawingRadius';
    this.commandFloat.replaceChildren(
      h('div', { class: 'drawing-command-head' }, icon(iconName, 14), h('span', { class: 'grow' }, panel.propertiesTitle()), close),
      h('div', { class: 'drawing-command-body' }, ...panel.renderProperties()),
    );
    this.commandFloat.hidden = false;
    if (!this.commandFloatOpen) this.commandFloatOpen = true;
    // Idempotent: a command that started while another pane was open still gets
    // the docked drawing pane out of the way once it comes back.
    this.app.suspendDrawingTaskPane();
  }

  private syncPanel() {
    const d = this.doc;
    this.syncCreateFloat();
    this.syncTransformFloat();
    this.syncCommandFloat();
    const key = d ? JSON.stringify([this.browserFocus, this.dimTool, this.dimMode, this.centerTool, this.curveTool, this.textTool, this.roughnessTool, this.placementCenters, this.selected, this.selectedDimension, this.selectedStandardDim, this.selectedRoughness, this.selectedDatum, this.selectedFrame, this.selectedCenterline, this.selectedText, this.selectedRevision, this.selectedWeld, this.activeSheet, this.sheetCount, this.app.store.doc.name, this.pendingView, this.projectedParent, this.placementScale, this.placementStyle, this.detailCreate?.step, this.sectionCreate?.step, this.breakCreate?.step, this.breakCreate?.source, d.sheet, d.landscape, d.customSheet, d.scale, d.projectionAngle, d.frame, d.company, d.title, d.drawnBy, d.checkedBy, d.processedBy, d.standardizedBy, d.approvedBy, d.stage, d.weight, d.changeRows, d.style, d.notes, d.number, d.revision, d.autoPlaceViews, d.autoPlaceDimensions, d.alignViews, d.showBom, d.showTitleBlock, d.showRevisionTable, d.dimensions, d.centerlines, d.callouts, d.roughness, d.datums, d.featureFrames, d.texts, d.revisions, d.welds, d.views.map((v) => [v.id, v.kind, v.parent, v.projection, v.breakAlignment, v.breaks, v.hidden, v.displayStyle, v.label, v.showLabel, v.showWindow, v.visible, v.dims, v.dimFormats, v.scale, v.section, v.detail, v.auxiliary, v.centers, v.holes, v.balloons, v.rotation, v.breakouts])]) : '';
    if (key === this.panelKey) return;
    this.panelKey = key;
    if (this.panelChanging) return;
    // Keyboard focus in the panel stays on the same control in the rebuilt one; from a
    // deleted view's row it moves to the row that took its place, else the one above, else Add view.
    const body = this.app.shell.lpBody;
    const was = document.activeElement instanceof HTMLElement && body.contains(document.activeElement) ? document.activeElement : null;
    const name = (el: Element) => el.getAttribute('aria-label') ?? el.textContent;
    const row = was ? [...body.querySelectorAll('.relations-list > *')].findIndex((r) => r.contains(was)) : -1;
    this.app.refreshPanel();
    if (!was || was.isConnected) return;
    const rows = body.querySelectorAll('.relations-list > *');
    const controls = [...body.querySelectorAll<HTMLElement>('button, input, select')];
    const same = controls.find((el) => name(el) === name(was));
    const near = row >= 0 ? rows[Math.min(row, rows.length - 1)]?.querySelector<HTMLElement>('button[aria-label^="Delete"]') ?? controls.find((el) => name(el) === 'Add view') : null;
    (same ?? near ?? body.querySelector<HTMLElement>('.pm-head .title'))?.focus();
  }

  // ---------- projections and rendering ----------

  /** Projects missing or outdated views, then renders. */
  async refresh() {
    if (!this.active) return;
    if (this.pending) { this.refreshAgain = true; return; }
    const d = this.doc;
    if (!d) return;
    if (this.layoutPending && this.app.bbox) {
      this.layoutPending = false;
      if (!d.views.length) { this.relayout(); return; }
    }
    this.syncAssociativeDimensions();
    const version = this.app.buildVersion;
    // Detail views reuse their source view's projection: nothing to project.
    const need = d.views.filter((v) => {
      if (v.kind === 'detail') return false;
      const c = this.cache.get(v.id);
      return !c || c.kind !== v.kind || c.version !== version || c.sig !== viewSig(v);
    });
    if (need.length && this.app.bbox) {
      this.pending = true;
      try {
        const b = this.app.bbox;
        const center: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
        const res = await this.app.kernel.project(need.map((v) => {
          const face = v.kind === 'auxiliary' && v.auxiliary
            ? this.app.faces.find((f) => f.name === v.auxiliary!.face.name) ?? null : null;
          return { id: v.id, ...viewRequest(v, center, face) };
        }));
        for (const r of res) {
          const v = need.find((x) => x.id === r.id)!;
          this.cache.set(r.id, { kind: v.kind, version, sig: viewSig(v), result: r });
        }
      } catch (e) {
        toast({ kind: 'error', title: tr("Could not project the views"), message: (e as Error).message });
      } finally {
        this.pending = false;
      }
      // The model or the views may have changed while projecting.
      if (version !== this.app.buildVersion || this.refreshAgain) { this.refreshAgain = false; void this.refresh(); return; }
    }
    this.render();
  }

  private info() {
    const doc = this.app.store.doc;
    const u = UNIT_SYSTEMS[doc.units];
    return {
      partName: doc.name,
      material: doc.material?.name ?? tr("Not specified"),
      units: u.length,
      date: localDate(doc.modified || Date.now()),
      formatLength: (mm: number) => formatNumber(mm / u.scale, doc.decimals),
      bom: this.bomRows(),
      exploded: !!doc.explode && doc.explode > 0,
      sheetCount: this.sheetCount,
      sheetIndex: this.activeSheet + 1,
    };
  }

  /** Visible components grouped for the bill of materials, with their ids. */
  private bomGroups(): { part: string; material: string; components: string[]; quantity: number; description?: string }[] {
    const doc = this.app.store.doc;
    if (doc.kind !== 'assembly') return [];
    const groups = new Map<string, { part: string; material: string; components: string[]; quantity: number; description?: string }>();
    for (const component of doc.components ?? []) {
      if (!component.visible || component.suppressed) continue;
      const material = component.part.material?.name ?? tr("Not specified");
      const configuration = component.configuration ? component.part.configurations?.find((c) => c.id === component.configuration) : null;
      const partName = configuration ? `${component.part.name} (${configuration.name})` : component.part.name;
      const key = JSON.stringify([partName, material]);
      // Pattern copies count towards the quantity, like separate instances.
      const copies = componentInstanceCount(doc.componentPatterns, component.id);
      const row = groups.get(key);
      if (row) { row.components.push(component.id); row.quantity += copies; }
      else groups.set(key, { part: partName, material, components: [component.id], quantity: copies, description: component.part.drawing?.title ?? '' });
    }
    return [...groups.values()];
  }

  /** Aggregated assembly components for the drawing's bill of materials. */
  private bomRows() {
    return this.bomGroups().map((group, i) => ({ item: i + 1, part: group.part, description: group.description ?? '', quantity: group.quantity, material: group.material }));
  }

  /** Centre marks and balloons for each view, in that view's model space. */
  private annotations(d: DrawingDoc, projections: Map<string, ProjectionResult>): Map<string, ViewAnnotations> {
    const out = new Map<string, ViewAnnotations>();
    const b = this.app.bbox;
    if (!b) return out;
    const center: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    const groups = this.bomGroups();
    for (const v of d.views) {
      if (v.kind === 'detail' || v.kind === 'auxiliary') continue;
      const pr = projections.get(v.id);
      if (!pr?.bounds) continue;
      const { dir, x } = viewRequest(v, center);
      const u = normalize(x);
      const up = cross(dir, u);
      const bounds = pr.bounds;
      const near = (p: [number, number]) => p[0] >= bounds[0] - 8 && p[0] <= bounds[2] + 8 && p[1] >= bounds[1] - 8 && p[1] <= bounds[3] + 8;
      const circles: ViewAnnotations['circles'] = [];
      const holes: NonNullable<ViewAnnotations['holes']> = [];
      // Tapped hole sketches give their circles a thread label (M6 × 1.0).
      const threadLabels = new Map<string, string>();
      const tappedRadii: { r: number; label: string }[] = [];
      if (v.holes) {
        for (const feature of this.app.store.doc.features) {
          if (feature.type !== 'hole' || feature.kind !== 'tapped' || !feature.sketch) continue;
          const label = THREAD_PRESETS.find((x) => x.id === feature.threadSize)?.label ?? feature.threadSize;
          if (!label) continue;
          const drill = typeof feature.tapDrillDiameter === 'number' ? feature.tapDrillDiameter : feature.diameter;
          if (typeof drill === 'number') tappedRadii.push({ r: drill / 2, label });
          const sk = this.app.store.feature(feature.sketch);
          if (sk?.type !== 'sketch') continue;
          const skFrame = this.app.frames[sk.id] ?? sk.frame;
          if (!skFrame) continue;
          for (const e of sk.entities) {
            if (e.t !== 'point') continue;
            const w = toWorld(skFrame, [e.x, e.y]);
            const x = dot(w, u), y = -dot(w, up);
            threadLabels.set(`${x.toFixed(3)},${y.toFixed(3)}`, label);
          }
        }
      }
      // Existing drawings without the flag still get centre marks (the checkbox shows them on).
      if (v.centers !== false) {
        for (const e of this.app.edges) {
          if (e.type !== 'circle' || !e.center || !e.axis || !e.radius) continue;
          if (Math.abs(dot(e.axis, dir)) < 0.999) continue;
          const p: [number, number] = [dot(e.center, u), -dot(e.center, up)];
          if (near(p)) circles.push({ x: p[0], y: p[1], r: e.radius });
        }
      }
      // Hole callouts do not depend on centre marks being on.
      if (v.holes) {
        for (const e of this.app.edges) {
          if (e.type !== 'circle' || !e.center || !e.axis || !e.radius) continue;
          if (Math.abs(dot(e.axis, dir)) < 0.999) continue;
          const p: [number, number] = [dot(e.center, u), -dot(e.center, up)];
          const radius: number = e.radius;
          if (near(p)) holes.push({ x: p[0], y: p[1], r: radius, label: threadLabels.get(`${p[0].toFixed(3)},${p[1].toFixed(3)}`) ?? tappedRadii.find((t) => Math.abs(t.r - radius) < 0.2)?.label });
        }
      }
      const balloons: ViewAnnotations['balloons'] = [];
      if (v.balloons && groups.length) {
        groups.forEach((group, index) => {
          // The first visible component of the group stands for the whole group.
          const componentId = group.components[0];
          let sum: Vec3 = [0, 0, 0];
          let count = 0;
          for (const f of this.app.faces) {
            const owner = f.component?.split('/')[0];
            if (owner !== componentId) continue;
            sum = [sum[0] + f.center[0], sum[1] + f.center[1], sum[2] + f.center[2]];
            count++;
          }
          if (!count) return;
          const world: Vec3 = [sum[0] / count, sum[1] / count, sum[2] / count];
          const p: [number, number] = [dot(world, u), -dot(world, up)];
          if (!near(p)) return;
          balloons.push({ x: p[0], y: p[1], item: index + 1 });
        });
      }
      if (circles.length || balloons.length || holes.length) out.set(v.id, { circles, balloons, holes });
    }
    return out;
  }

  /**
   * Flat shading for Shaded views: project the display mesh triangles, keep the
   * ones facing the view and paint them back to front with a fixed light.
   */
  private shadedViews(d: DrawingDoc): Map<string, { d: string; gray: number }[]> {
    const out = new Map<string, { d: string; gray: number }[]>();
    const mesh = this.app.renderer.meshData();
    const b = this.app.bbox;
    if (!mesh || !b) return out;
    const center: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    const light: Vec3 = normalize([-0.35, 0.55, 0.75]);
    for (const v of d.views) {
      if (v.visible === false) continue;
      const display = viewDisplayStyle(v);
      if (display !== 'shaded' && display !== 'shadedEdges') continue;
      if (v.kind === 'detail' || v.kind === 'auxiliary') continue;
      const { dir, x } = viewRequest(v, center);
      const u = normalize(x);
      const up = cross(dir, u);
      const pos = mesh.positions;
      const nor = mesh.normals;
      const idx = mesh.indices;
      if (!nor.length || idx.length > 300_000) continue;
      type Tri = { z: number; d: string; gray: number };
      const tris: Tri[] = [];
      for (let i = 0; i + 2 < idx.length; i += 3) {
        const a = idx[i] * 3, c = idx[i + 1] * 3, e = idx[i + 2] * 3;
        const n: Vec3 = [nor[a] + nor[c] + nor[e], nor[a + 1] + nor[c + 1] + nor[e + 1], nor[a + 2] + nor[c + 2] + nor[e + 2]];
        if (dot(n, dir) <= 0) continue;
        const nn = normalize(n);
        const shade = 0.55 + 0.38 * Math.max(0, dot(nn, light));
        const p = (k: number): [number, number] => [dot([pos[k], pos[k + 1], pos[k + 2]], u), -dot([pos[k], pos[k + 1], pos[k + 2]], up)];
        const p0 = p(a), p1 = p(c), p2 = p(e);
        const z = dot([(pos[a] + pos[c] + pos[e]) / 3, (pos[a + 1] + pos[c + 1] + pos[e + 1]) / 3, (pos[a + 2] + pos[c + 2] + pos[e + 2]) / 3], dir);
        tris.push({ z, d: `M ${p0[0].toFixed(2)} ${p0[1].toFixed(2)} L ${p1[0].toFixed(2)} ${p1[1].toFixed(2)} L ${p2[0].toFixed(2)} ${p2[1].toFixed(2)} Z`, gray: shade });
      }
      tris.sort((p, q) => p.z - q.z);
      out.set(v.id, tris);
    }
    return out;
  }

  private sheet() {
    const d = this.doc!;
    const projections = new Map<string, ProjectionResult>();
    for (const v of d.views) {
      const c = this.cache.get(v.id);
      if (this.app.bbox && c?.version === this.app.buildVersion && c.kind === v.kind) projections.set(v.id, c.result);
    }
    return buildSheet(d, projections, { ...this.info(), annotations: this.annotations(d, projections), shaded: this.shadedViews(d) });
  }

  render() {
    const d = this.doc;
    if (!d || !this.active) return;
    const s = this.sheet();
    this.frames = s.frames;
    const font = drawingFontFamily(resolveDrawingStyle(d.style).font);
    // A new sheet size or orientation is refitted, or only part of it shows.
    const resized = s.w !== this.sheetW || s.h !== this.sheetH;
    this.sheetW = s.w;
    this.sheetH = s.h;
    this.paper.innerHTML = toSvg(s.items, s.w, s.h, { font });
    const svg = this.paper.firstElementChild as SVGSVGElement | null;
    if (svg) {
      svg.setAttribute('width', `${s.w}`);
      svg.setAttribute('height', `${s.h}`);
    }
    this.paper.style.width = `${s.w}px`;
    this.paper.style.height = `${s.h}px`;
    (this.el.querySelector('.drawing-empty') as HTMLElement).hidden = !!this.app.bbox;
    if (resized) this.fit();
    else this.applyTransform();
    this.drawSelection();
    this.syncPanel();
    this.syncSheetbar();
  }

  /** Fusion's bottom sheet tabs: one chip per sheet, plus an add button. */
  private syncSheetbar() {
    const buttons = Array.from({ length: this.sheetCount }, (_, i) => {
      const current = i === this.activeSheetIndex;
      const b = h('button', {
        class: 'sheet-tab', type: 'button', role: 'tab', 'aria-selected': String(current), 'aria-pressed': String(current),
        title: tr("Show this sheet"),
      }, tr("Sheet {0}", [String(i + 1)]));
      b.addEventListener('click', () => this.selectSheet(i));
      b.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.selectSheet(i);
        const items: MenuItem[] = [
          { label: tr("Delete sheet"), disabled: i === 0, run: () => this.deleteSheet(i) },
        ];
        openMenu(items, e.clientX, e.clientY, { label: tr("Sheet menu") });
      });
      return b;
    });
    const add = h('button', { class: 'icon-btn sheet-add', type: 'button', 'aria-label': tr("Add sheet"), title: tr("Add sheet") }, icon('plus', 14));
    add.addEventListener('click', () => this.openAddSheet());
    this.sheetbar.replaceChildren(...buttons, add);
  }

  private applyTransform() {
    this.host.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px) scale(${this.zoom})`;
    this.drawHints();
  }

  private drawSelection() {
    const note = this.selectedText
      ? this.noteBox('text', this.selectedText)
      : this.selectedRevision
        ? this.noteBox('revision', this.selectedRevision)
        : this.selectedWeld
          ? this.noteBox('weld', this.selectedWeld)
          : null;
    const f = this.frames.find((x) => x.id === this.selected);
    const standard = this.selectedStandardDim
      ? this.frames.find((x) => x.id === this.selectedStandardDim!.view)
      : undefined;
    let standardBox: [number, number, number, number] | null = null;
    if (standard && this.selectedStandardDim) {
      standardBox = this.selectedStandardDim.axis === 'width'
        ? [standard.x0 - 4, standard.y1 + 2, standard.x1 + 4, standard.y1 + 14]
        : [standard.x0 - 14, standard.y0 - 4, standard.x0 - 2, standard.y1 + 4];
    }
    const box = note ?? standardBox ?? (f ? [f.x0 - 3, f.y0 - 3, f.x1 + 3, f.y1 + 3] as [number, number, number, number] : null);
    const doc = this.doc;
    const cl = doc && this.selectedCenterline ? (doc.centerlines ?? []).find((q) => q.id === this.selectedCenterline) : null;
    const clView = cl && doc ? doc.views.find((q) => q.id === cl.view) : null;
    const ends = cl && clView && cl.kind !== 'mark'
      ? [this.sheetPoint(clView, cl.a), this.sheetPoint(clView, cl.b)] as ([number, number] | null)[]
      : null;
    this.clHandles.forEach((handle, i) => {
      const end = ends?.[i];
      handle.hidden = !end;
      if (end) Object.assign(handle.style, { left: `${end[0]}px`, top: `${end[1]}px` });
    });
    this.selBox.hidden = !box;
    if (!box) return;
    Object.assign(this.selBox.style, { left: `${box[0]}px`, top: `${box[1]}px`, width: `${box[2] - box[0]}px`, height: `${box[3] - box[1]}px` });
  }

  /** Rotates a sheet point around the view centre, matching buildSheet's view transform. */
  private turnedPoint(view: DrawingView, p: [number, number], inverse = false): [number, number] {
    const angle = (((view.rotation ?? 0) % 360) + 360) % 360;
    if (!angle) return p;
    const r = ((inverse ? -angle : angle) * Math.PI) / 180;
    const dx = p[0] - view.x, dy = p[1] - view.y;
    return [view.x + dx * Math.cos(r) - dy * Math.sin(r), view.y + dx * Math.sin(r) + dy * Math.cos(r)];
  }

  /** Projects a point from a view's local coordinates onto the sheet in millimetres. */
  private sheetPoint(view: DrawingView, p: [number, number]): [number, number] | null {
    const pr = this.cache.get(view.id)?.result;
    if (!pr?.bounds) return null;
    const [bx0, by0, bx1, by1] = pr.bounds;
    const s = this.effectiveScale(view);
    return this.turnedPoint(view, [view.x + (p[0] - (bx0 + bx1) / 2) * s, view.y + (p[1] - (by0 + by1) / 2) * s]);
  }

  /** Sheet point back into the projected coordinates of a view. */
  private localAt(view: DrawingView, x: number, y: number): [number, number] | null {
    const pr = this.cache.get(view.id)?.result;
    if (!pr?.bounds) return null;
    const [bx0, by0, bx1, by1] = pr.bounds;
    const s = this.effectiveScale(view);
    const p = this.turnedPoint(view, [x, y], true);
    return [(p[0] - view.x) / s + (bx0 + bx1) / 2, (p[1] - view.y) / s + (by0 + by1) / 2];
  }

  /** The dimension line of a placed dimension, in sheet millimetres. */
  private dimensionLine(dim: DrawingDimension): { p1: [number, number]; p2: [number, number]; q1: [number, number]; q2: [number, number]; kind: string } | null {
    const d = this.doc;
    const view = d?.views.find((v) => v.id === dim.view);
    if (!view || dim.kind === 'diameter' || dim.kind === 'radius' || dim.kind === 'angular' || dim.lines) return null;
    const p1 = this.sheetPoint(view, dim.a);
    const p2 = this.sheetPoint(view, dim.b);
    if (!p1 || !p2) return null;
    const kind = dim.kind ?? 'aligned';
    if (kind === 'horizontal') {
      const y = Math.max(p1[1], p2[1]) + dim.offset;
      return { p1, p2, q1: [p1[0], y], q2: [p2[0], y], kind };
    }
    if (kind === 'vertical') {
      const x = Math.min(p1[0], p2[0]) - dim.offset;
      return { p1, p2, q1: [x, p1[1]], q2: [x, p2[1]], kind };
    }
    const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return null;
    const nx = -dy / len, ny = dx / len;
    return {
      p1, p2,
      q1: [p1[0] + nx * dim.offset, p1[1] + ny * dim.offset],
      q2: [p2[0] + nx * dim.offset, p2[1] + ny * dim.offset],
      kind: 'aligned',
    };
  }

  /** Arc geometry of an angular dimension, in sheet millimetres. */
  private angularArc(dim: DrawingDimension): { at: [number, number]; start: number; sweep: number; r: number } | null {
    const d = this.doc;
    const view = d?.views.find((v) => v.id === dim.view);
    if (!view || !dim.lines) return null;
    const p1 = this.sheetPoint(view, dim.lines[0].a);
    const p2 = this.sheetPoint(view, dim.lines[0].b);
    const p3 = this.sheetPoint(view, dim.lines[1].a);
    const p4 = this.sheetPoint(view, dim.lines[1].b);
    if (!p1 || !p2 || !p3 || !p4) return null;
    const at = intersectLocal(p1, p2, p3, p4);
    if (!at) return null;
    const far = (a: [number, number], b: [number, number]): [number, number] => {
      const q = Math.hypot(a[0] - at[0], a[1] - at[1]) > Math.hypot(b[0] - at[0], b[1] - at[1]) ? a : b;
      const dx = q[0] - at[0], dy = q[1] - at[1];
      const len = Math.hypot(dx, dy) || 1;
      return [dx / len, dy / len];
    };
    const u1 = far(p1, p2), u2 = far(p3, p4);
    const t1 = Math.atan2(u1[1], u1[0]);
    let delta = Math.atan2(u2[1], u2[0]) - t1;
    while (delta <= 0) delta += Math.PI * 2;
    const start = (dim.sector ?? 0) === 0 ? t1 : t1 + delta;
    const sweep = (dim.sector ?? 0) === 0 ? delta : Math.PI * 2 - delta;
    return { at, start, sweep, r: Math.max(4, Math.abs(dim.offset)) };
  }

  /** The selected centreline's end grip under the pointer, in sheet millimetres. */
  private centerlineEndpointAt(x: number, y: number): { id: string; end: 'a' | 'b' } | null {
    const d = this.doc;
    const id = this.selectedCenterline;
    if (!d || !id) return null;
    const cl = (d.centerlines ?? []).find((q) => q.id === id);
    const view = cl ? d.views.find((v) => v.id === cl.view) : null;
    if (!cl || !view || cl.kind === 'mark') return null;
    const tol = 8 / this.zoom;
    for (const end of ['a', 'b'] as const) {
      const p = this.sheetPoint(view, cl[end]);
      if (p && Math.hypot(p[0] - x, p[1] - y) <= tol) return { id, end };
    }
    return null;
  }

  /** A centreline or centre mark under the pointer, so it can be selected on the sheet. */
  private centerlineAt(x: number, y: number, slack = 6): { id: string } | null {
    const d = this.doc;
    if (!d) return null;
    const tol = slack / this.zoom;
    let best: string | null = null;
    let bestD = Infinity;
    for (const cl of d.centerlines ?? []) {
      const view = d.views.find((v) => v.id === cl.view);
      if (!view) continue;
      const a = this.sheetPoint(view, cl.a);
      const b = this.sheetPoint(view, cl.b);
      if (!a || !b) continue;
      let dist = 0;
      if (cl.kind === 'mark') dist = Math.hypot(a[0] - x, a[1] - y);
      else {
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const len2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2));
        dist = Math.hypot(x - (a[0] + dx * t), y - (a[1] + dy * t));
      }
      if (dist <= tol && dist < bestD) { bestD = dist; best = cl.id; }
    }
    return best ? { id: best } : null;
  }

  /** The placed dimension whose line is under the pointer. */
  private dimensionAt(x: number, y: number, slack = 8): DrawingDimension | null {
    const d = this.doc;
    if (!d) return null;
    let best: DrawingDimension | null = null;
    let bestD = Infinity;
    for (const dim of d.dimensions ?? []) {
      if (dim.lines) {
        const arc = this.angularArc(dim);
        if (!arc) continue;
        const ang = Math.atan2(y - arc.at[1], x - arc.at[0]);
        let off = ang - arc.start;
        while (off < 0) off += Math.PI * 2;
        if (off > arc.sweep + 0.02) continue;
        const dist = Math.abs(Math.hypot(x - arc.at[0], y - arc.at[1]) - arc.r) * this.zoom;
        if (dist < bestD) { bestD = dist; best = dim; }
        continue;
      }
      const line = this.dimensionLine(dim);
      if (!line) continue;
      const dx = line.q2[0] - line.q1[0], dy = line.q2[1] - line.q1[1];
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - line.q1[0]) * dx + (y - line.q1[1]) * dy) / len2)) : 0;
      const hx = line.q1[0] + dx * t, hy = line.q1[1] + dy * t;
      const dist = Math.hypot(hx - x, hy - y) * this.zoom;
      if (dist < bestD) { bestD = dist; best = dim; }
    }
    return best && bestD <= slack ? best : null;
  }

  /** The standard overall dimension line under the pointer, if the view shows dims. */
  private standardDimensionAt(x: number, y: number, slack = 8): { view: string; axis: 'width' | 'height' } | null {
    const d = this.doc;
    if (!d) return null;
    let best: { view: string; axis: 'width' | 'height' } | null = null;
    let bestD = Infinity;
    for (const v of d.views) {
      if (!v.dims || v.kind === 'isometric') continue;
      const f = this.frames.find((q) => q.id === v.id);
      if (!f) continue;
      const widthY = f.y1 + 8;
      const heightX = f.x0 - 8;
      if (x >= f.x0 - 6 && x <= f.x1 + 6) {
        const dist = Math.abs(y - widthY) * this.zoom;
        if (dist < bestD) { bestD = dist; best = { view: v.id, axis: 'width' }; }
      }
      if (y >= f.y0 - 6 && y <= f.y1 + 6) {
        const dist = Math.abs(x - heightX) * this.zoom;
        if (dist < bestD) { bestD = dist; best = { view: v.id, axis: 'height' }; }
      }
    }
    return best && bestD <= slack ? best : null;
  }

  /** Dims the placed dimension line and switches the pointer to a drag cursor. */
  private updateDimensionLineHover(clientX: number, clientY: number) {
    const d = this.doc;
    if (!d) return;
    const [x, y] = this.toSheet(clientX, clientY);
    this.hoverAt = [x, y];
    const hit = this.dimensionAt(x, y);
    const id = hit?.id ?? null;
    if (id !== this.hoverDim) {
      this.hoverDim = id;
      this.el.style.cursor = id ? 'move' : '';
      this.drawHints();
    }
  }

  /** What the dimension currently reads, without its Ø/R prefix or tolerance. */
  private dimensionEditValue(dim: DrawingDimension): string {
    if (dim.text?.trim()) return dim.text.trim();
    const kind = dim.kind ?? 'aligned';
    const angular = kind === 'angular' && dim.lines
      ? dimensionAngleDegrees(dim.lines[0].a, dim.lines[0].b, dim.lines[1].a, dim.lines[1].b, dim.sector ?? 0)
      : NaN;
    if (Number.isFinite(angular)) return formatNumber(angular, 1);
    const span = kind === 'horizontal'
      ? Math.abs(dim.b[0] - dim.a[0])
      : kind === 'vertical'
        ? Math.abs(dim.b[1] - dim.a[1])
        : Math.hypot(dim.b[0] - dim.a[0], dim.b[1] - dim.a[1]);
    const u = UNIT_SYSTEMS[this.app.store.doc.units];
    const measured = (kind === 'diameter' ? span * 2 : span) / u.scale;
    return formatNumber(measured, this.app.store.doc.decimals);
  }

  /** Fusion edits a dimension in place: a small field opens on the double-clicked text. */
  private openDimensionEditor(clientX: number, clientY: number, shown: string, commit: (value: string) => void) {
    this.dimEditor?.remove();
    const box = this.el.getBoundingClientRect();
    const input = h('input', {
      class: 'dim-inline', type: 'text', value: shown, 'aria-label': tr("Dimension value"),
    }) as HTMLInputElement;
    input.style.left = `${Math.max(4, Math.min(box.width - 104, clientX - box.left + 6))}px`;
    input.style.top = `${Math.max(4, Math.min(box.height - 32, clientY - box.top - 13))}px`;
    let done = false;
    const finish = (apply: boolean) => {
      if (done) return;
      done = true;
      const value = input.value.trim();
      input.remove();
      this.dimEditor = null;
      if (apply && value !== shown) commit(value);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.append(input);
    this.dimEditor = input;
    input.focus();
    input.select();
  }

  private editPlacedDimension(dim: DrawingDimension, clientX: number, clientY: number) {
    const shown = this.dimensionEditValue(dim);
    this.openDimensionEditor(clientX, clientY, shown, (value) => {
      this.update((d) => {
        const q = d.dimensions?.find((x) => x.id === dim.id);
        if (!q) return;
        if (value) q.text = value; else delete q.text;
      }, tr("Edit dimension"));
    });
  }

  private editStandardDimension(viewId: string, axis: 'width' | 'height', clientX: number, clientY: number) {
    const v = this.doc?.views.find((q) => q.id === viewId);
    if (!v) return;
    const shown = v.dimFormats?.[axis]?.text?.trim() || this.standardDimensionValue(viewId, axis) || '';
    this.openDimensionEditor(clientX, clientY, shown, (value) => {
      this.update((d) => {
        const q = d.views.find((x) => x.id === viewId);
        if (!q) return;
        q.dimFormats = q.dimFormats ?? {};
        q.dimFormats[axis] = { ...(q.dimFormats[axis] ?? {}), text: value || undefined };
      }, tr("Edit dimension"));
    });
  }

  private dimensionHitAt(x: number, y: number): {
    kind: 'endpoint' | 'edge' | 'circle'; view: string; p?: [number, number]; a?: [number, number]; b?: [number, number]; center?: [number, number]; radius?: number;
  } | null {
    const d = this.doc;
    if (!d) return null;
    const id = this.viewAt(x, y);
    if (!id) return null;
    const view = d.views.find((q) => q.id === id);
    const pr = this.cache.get(id)?.result;
    if (!view || !pr?.bounds) return null;
    const s = this.effectiveScale(view);
    const local: [number, number] = this.localAt(view, x, y)!;
    const screenGap = (localPoint: [number, number]) => Math.hypot((localPoint[0] - local[0]) * s, (localPoint[1] - local[1]) * s) * this.zoom;
    if (this.dimMode === 'angular') {
      const edge = projectionEdgeNearest(pr, local);
      return edge && edge.d * s * this.zoom <= 7 ? { kind: 'edge', view: id, a: edge.a, b: edge.b, p: edge.hit } : null;
    }
    if (this.dimMode === 'diameter' || this.dimMode === 'radius') {
      let best: { center: [number, number]; radius: number; d: number } | null = null;
      for (const c of this.projectedCircles(view)) {
        const d2 = Math.abs(Math.hypot(local[0] - c.x, local[1] - c.y) - c.r) * s * this.zoom;
        if (!best || d2 < best.d) best = { center: [c.x, c.y], radius: c.r, d: d2 };
      }
      return best && best.d <= 8 ? { kind: 'circle', view: id, center: best.center, radius: best.radius } : null;
    }
    // Endpoints win over the edge itself, as in Inventor and Fusion.
    let endpoint: [number, number] | null = null;
    let endpointD = Infinity;
    for (const p of projectionEndpoints(pr)) {
      const d2 = screenGap(p);
      if (d2 < endpointD) { endpointD = d2; endpoint = p; }
    }
    if (endpoint && endpointD <= 8) return { kind: 'endpoint', view: id, p: endpoint };
    const edge = projectionEdgeNearest(pr, local);
    if (edge && edge.d * s * this.zoom <= 6) return { kind: 'edge', view: id, a: edge.a, b: edge.b, p: edge.hit };
    return null;
  }

  /** What an annotation tool would snap to under the pointer. */
  private annotationHitAt(x: number, y: number): typeof this.hoverHit {
    const d = this.doc;
    if (!d) return null;
    const id = this.viewAt(x, y);
    if (!id) return null;
    const view = d.views.find((q) => q.id === id);
    const pr = this.cache.get(id)?.result;
    if (!view || !pr?.bounds) return null;
    const s = this.effectiveScale(view);
    const local: [number, number] = this.localAt(view, x, y)!;
    const zoom = this.zoom;
    if (this.centerTool === 'mark' || this.centerTool === 'circular') {
      let best: { x: number; y: number; r: number } | null = null;
      let bestD = Infinity;
      for (const c of this.projectedCircles(view)) {
        const dd = Math.abs(Math.hypot(local[0] - c.x, local[1] - c.y) - c.r) * s * zoom;
        if (dd < bestD) { bestD = dd; best = c; }
      }
      return best && bestD <= 8 ? { kind: 'circle', view: id, center: [best.x, best.y], radius: best.r } : null;
    }
    let endpoint: [number, number] | null = null;
    let endpointD = Infinity;
    for (const p of projectionEndpoints(pr)) {
      const d2 = Math.hypot((p[0] - local[0]) * s, (p[1] - local[1]) * s) * zoom;
      if (d2 < endpointD) { endpointD = d2; endpoint = p; }
    }
    if (endpoint && endpointD <= 8) return { kind: 'endpoint', view: id, p: endpoint };
    // A symbol led to a hole meets the circular edge, not its centre.
    let circle: { x: number; y: number; r: number } | null = null;
    let circleD = Infinity;
    for (const c of this.projectedCircles(view)) {
      const dd = Math.abs(Math.hypot(local[0] - c.x, local[1] - c.y) - c.r) * s * zoom;
      if (dd < circleD) { circleD = dd; circle = c; }
    }
    if (circle && circleD <= 7) {
      const ux = (local[0] - circle.x) / (circle.r || 1);
      const uy = (local[1] - circle.y) / (circle.r || 1);
      const len = Math.hypot(ux, uy) || 1;
      return {
        kind: 'circle', view: id, center: [circle.x, circle.y], radius: circle.r,
        p: [circle.x + ux / len * circle.r, circle.y + uy / len * circle.r],
      };
    }
    const edge = projectionEdgeNearest(pr, local);
    return edge && edge.d * s * zoom <= 7 ? { kind: 'edge', view: id, a: edge.a, b: edge.b, p: edge.hit } : null;
  }

  private get annotationActive() {
    return this.calloutActive || this.roughnessActive || this.datumActive || this.frameActive || this.weldActive || this.centerActive;
  }

  /** Updates the snap marker and ghost annotation while a symbol tool is active. */
  private updateAnnotationHover(clientX: number, clientY: number) {
    const [x, y] = this.toSheet(clientX, clientY);
    this.hoverAt = [x, y];
    // Once the feature is picked, the pointer only moves the free end of the leader.
    if (!this.annotationPending) this.hoverHit = this.annotationHitAt(x, y);
    this.drawHints();
  }

  /** The leader end a first click would use, matching the placed symbol's default. */
  private defaultAnnotationEnd(kind: 'callout' | 'roughness' | 'datum' | 'frame' | 'weld', p: [number, number], viewId?: string): [number, number] {
    if (kind === 'callout') return [p[0] + 12, p[1] - 15];
    const dist = kind === 'roughness' ? 10 : kind === 'datum' ? 12 : kind === 'weld' ? 16 : 14;
    // Datum, frame and roughness symbols leave the part through the nearest
    // outside edge rather than always up-right, which used to drop their
    // frames inside the geometry when the picked edge was at the bottom or left.
    if (viewId && kind !== 'weld') {
      const pr = this.cache.get(viewId)?.result;
      const b = pr?.bounds;
      if (pr && b) {
        const edge = projectionEdgeNearest(pr, p);
        const edx = edge ? edge.b[0] - edge.a[0] : 0, edy = edge ? edge.b[1] - edge.a[1] : 0;
        const elen = Math.hypot(edx, edy);
        if (elen > 1e-6) {
          // The surface normal, flipped to the side that leaves the outline.
          let nx = -edy / elen, ny = edx / elen;
          const rx = p[0] - (b[0] + b[2]) / 2, ry = p[1] - (b[1] + b[3]) / 2;
          if (nx * rx + ny * ry < 0) { nx = -nx; ny = -ny; }
          return [p[0] + nx * dist, p[1] + ny * dist];
        }
        const dx = p[0] - (b[0] + b[2]) / 2, dy = p[1] - (b[1] + b[3]) / 2;
        const len = Math.hypot(dx, dy);
        if (len > 1e-6) return [p[0] + (dx / len) * dist, p[1] + (dy / len) * dist];
      }
    }
    return [p[0] + dist * 0.62, p[1] - dist * 0.78];
  }

  /** A pointer position in a view's projection coordinates, even outside its outline. */
  private viewLocal(view: DrawingDoc['views'][number], x: number, y: number): [number, number] | null {
    return this.localAt(view, x, y);
  }

  displayedLeaderOffset(p: [number, number], end: [number, number] | undefined, fallback: number): number {
    if (!end) return fallback;
    return Math.hypot(end[0] - p[0], end[1] - p[1]) * (end[1] <= p[1] ? 1 : -1);
  }

  leaderEndForOffset(p: [number, number], end: [number, number] | undefined, offset: number): [number, number] | undefined {
    if (!end) return undefined;
    const dx = end[0] - p[0], dy = end[1] - p[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return undefined;
    const dist = Math.abs(offset);
    const currentSign = end[1] <= p[1] ? 1 : -1;
    const wantedSign = offset < 0 ? -1 : 1;
    const flip = currentSign === wantedSign ? 1 : -1;
    return [p[0] + dx / len * dist * flip, p[1] + dy / len * dist * flip];
  }


  private updateDimensionHover(clientX: number, clientY: number) {
    const [x, y] = this.toSheet(clientX, clientY);
    this.hoverAt = [x, y];
    this.hoverHit = this.dimensionHitAt(x, y);
    this.drawHints();
  }

  /** Screen-constant marker size, converted into sheet millimetres. */
  private px(): number {
    return 1 / Math.max(this.zoom, 0.01);
  }

  /** Draws snap markers, the chosen point and the live dimension the click will place. */
  private drawHints() {
    const d = this.doc;
    if (!d || !this.hintLayer) return;
    if (this.sketchTool) {
      this.drawSketchHint();
      return;
    }
    if (this.textTool) {
      this.drawTextHint();
      return;
    }
    if (this.breakoutTool) {
      if (this.breakoutStart) this.drawBreakoutHint();
      else this.hintLayer.innerHTML = '';
      return;
    }
    if (this.revisionTool) {
      if (this.revisionStart) this.drawRevisionHint();
      else this.hintLayer.innerHTML = '';
      return;
    }
    if (!this.dimActive) {
      if (this.annotationActive) {
        this.drawAnnotationHints();
        return;
      }
      if (this.projectedParent) {
        this.drawProjectedHint();
        return;
      }
      if ((this.pendingView === 'detail' && this.detailCreate) || (this.pendingView === 'section' && this.sectionCreate)) {
        this.drawDerivedHint();
        return;
      }
      if (this.breakCreate) {
        this.drawBreakHint();
        return;
      }
      if (this.pendingView || this.detailPick) {
        if (this.pendingView) this.drawPlacementHint();
        else this.hintLayer.innerHTML = '';
        return;
      }
      const dim = this.hoverDim ? (d.dimensions ?? []).find((q) => q.id === this.hoverDim) : null;
      if (dim?.lines) {
        const arc = this.angularArc(dim);
        if (!arc) { this.hintLayer.innerHTML = ''; return; }
        const style = resolveDrawingStyle(d.style);
        const px = this.px();
        const items: Item[] = [];
        const steps = Math.max(12, Math.ceil(arc.sweep * 12));
        for (let i = 1; i <= steps; i++) {
          const a0 = arc.start + arc.sweep * ((i - 1) / steps), a1 = arc.start + arc.sweep * (i / steps);
          items.push({ t: 'line', x1: arc.at[0] + Math.cos(a0) * arc.r, y1: arc.at[1] + Math.sin(a0) * arc.r, x2: arc.at[0] + Math.cos(a1) * arc.r, y2: arc.at[1] + Math.sin(a1) * arc.r, w: 2.4 * px });
        }
        this.paintHints(items, style);
        return;
      }
      const line = dim ? this.dimensionLine(dim) : null;
      if (!line) { this.hintLayer.innerHTML = ''; return; }
      const style = resolveDrawingStyle(d.style);
      const px = this.px();
      this.paintHints([
        { t: 'line', x1: line.q1[0], y1: line.q1[1], x2: line.q2[0], y2: line.q2[1], w: 2.4 * px },
      ], style);
      return;
    }
    const items: Item[] = [];
    const px = this.px();
    const marker = (p: [number, number], square = false) => {
      if (square) items.push({ t: 'rect', x: p[0] - 2.4 * px, y: p[1] - 2.4 * px, w: 4.8 * px, h: 4.8 * px, sw: 1.4 * px });
      else items.push({ t: 'circle', x: p[0], y: p[1], r: 2.2 * px, sw: 1.4 * px });
      items.push({ t: 'line', x1: p[0] - 4 * px, y1: p[1], x2: p[0] + 4 * px, y2: p[1], w: 1 * px });
      items.push({ t: 'line', x1: p[0], y1: p[1] - 4 * px, x2: p[0], y2: p[1] + 4 * px, w: 1 * px });
    };
    const label = (p: [number, number], text: string) => {
      items.push({ t: 'text', s: text, x: p[0] + 9 * px, y: p[1] - 8 * px, size: 10 * px });
    };
    // The first picked point stays visible until the dimension is placed.
    if (this.dimFirst) {
      const view = d.views.find((v) => v.id === this.dimFirst!.view);
      const at = view && this.sheetPoint(view, this.dimFirst.p);
      if (at) marker(at, true);
    }
    if (this.angleFirst) {
      const view = d.views.find((v) => v.id === this.angleFirst!.view);
      const a = view && this.sheetPoint(view, this.angleFirst.line.a);
      const b = view && this.sheetPoint(view, this.angleFirst.line.b);
      if (a && b) items.push({ t: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1], w: 2.2 * px });
    }
    const hover = this.hoverHit;
    const hoverView = hover ? d.views.find((v) => v.id === hover.view) : null;
    if (hover && hoverView) {
      if (hover.kind === 'endpoint' && hover.p) {
        const at = this.sheetPoint(hoverView, hover.p);
        if (at) { marker(at, true); label(at, tr("Endpoint")); }
      } else if (hover.kind === 'edge' && hover.a && hover.b) {
        const a = this.sheetPoint(hoverView, hover.a);
        const b = this.sheetPoint(hoverView, hover.b);
        if (a && b) {
          items.push({ t: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1], w: 2.2 * px });
          label(a, tr("Edge"));
        }
      } else if (hover.kind === 'circle' && hover.center && hover.radius) {
        const c = this.sheetPoint(hoverView, hover.center);
        if (c) {
          items.push({ t: 'circle', x: c[0], y: c[1], r: hover.radius * this.effectiveScale(hoverView), sw: 2.2 * px });
          label(c, tr("Circular edge"));
        }
      }
      // Rubber band from the first point to the geometry under the pointer.
      if (this.dimFirst && this.dimFirst.view === hover.view && hover.p) {
        const a = this.sheetPoint(hoverView, this.dimFirst.p);
        const b = this.sheetPoint(hoverView, hover.p);
        if (a && b) items.push({ t: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1], w: 1 * px, dash: [4 * px, 2 * px] });
      }
    }

    const style = resolveDrawingStyle(d.style);
    const f = (n: number) => formatNumber(n / UNIT_SYSTEMS[this.app.store.doc.units].scale, this.app.store.doc.decimals);
    // After two points, the line follows the pointer so its offset is obvious before the click.
    if (this.dimPending) {
      const view = d.views.find((v) => v.id === this.dimPending!.view);
      if (view) {
        const p1 = this.sheetPoint(view, this.dimPending.a);
        const p2 = this.sheetPoint(view, this.dimPending.b);
        const at = this.hoverAt;
        if (p1 && p2) {
          let offset = 0;
          if (this.dimMode === 'horizontal' && at) offset = at[1] - Math.max(p1[1], p2[1]);
          else if (this.dimMode === 'vertical' && at) offset = Math.min(p1[0], p2[0]) - at[0];
          else if (at) {
            const ux = p2[0] - p1[0], uy = p2[1] - p1[1];
            const len = Math.hypot(ux, uy);
            if (len > 1e-6) offset = ((at[0] - (p1[0] + p2[0]) / 2) * -uy + (at[1] - (p1[1] + p2[1]) / 2) * ux) / len;
          }
          const len = this.dimMode === 'horizontal' ? Math.abs(this.dimPending.b[0] - this.dimPending.a[0])
            : this.dimMode === 'vertical' ? Math.abs(this.dimPending.b[1] - this.dimPending.a[1])
              : Math.hypot(this.dimPending.b[0] - this.dimPending.a[0], this.dimPending.b[1] - this.dimPending.a[1]);
          items.push(...dimensionPreviewItems(p1, p2, this.dimMode as Exclude<DimensionMode, 'angular' | 'ordinate'>, offset, f(len), style));
        }
      }
    } else if (this.anglePending) {
      const pending = this.anglePending;
      const view = d.views.find((v) => v.id === pending.view);
      const lines = pending.lines;
      const p1 = view && this.sheetPoint(view, lines[0].a);
      const p2 = view && this.sheetPoint(view, lines[0].b);
      const p3 = view && this.sheetPoint(view, lines[1].a);
      const p4 = view && this.sheetPoint(view, lines[1].b);
      if (p1 && p2 && p3 && p4) {
        // Both measured edges stay highlighted while the arc is being placed.
        items.push({ t: 'line', x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1], w: 2.2 * px });
        items.push({ t: 'line', x1: p3[0], y1: p3[1], x2: p4[0], y2: p4[1], w: 2.2 * px });
        const at = intersectLocal(p1, p2, p3, p4);
        const pointer = this.hoverAt ?? (at ? [at[0] + 1, at[1] - 1] as [number, number] : null);
        if (at && pointer) {
          const r = Math.max(6, Math.hypot(pointer[0] - at[0], pointer[1] - at[1]));
          const a1 = Math.atan2(p2[1] - at[1], p2[0] - at[0]);
          let delta = Math.atan2(p4[1] - at[1], p4[0] - at[0]) - a1;
          while (delta <= 0) delta += Math.PI * 2;
          let click = Math.atan2(pointer[1] - at[1], pointer[0] - at[0]) - a1;
          while (click < 0) click += Math.PI * 2;
          const sweep = click <= delta ? delta : Math.PI * 2 - delta;
          items.push(...angularPreviewItems(p1, p2, p3, p4, pointer, `${formatNumber(sweep * 180 / Math.PI, 1)}°`, style));
          marker([at[0] + Math.cos(a1) * r, at[1] + Math.sin(a1) * r], true);
        }
      }
    } else if (this.extensionFirst) {
      const view = d.views.find((v) => v.id === this.extensionFirst!.view);
      const start = view ? this.sheetPoint(view, this.extensionFirst.p) : null;
      if (start && this.hoverAt) {
        marker(start, true);
        const end = this.hoverAt;
        items.push({ t: 'line', x1: start[0], y1: start[1], x2: end[0], y2: end[1], w: 1 * px, dash: [4 * px, 2 * px] });
        marker(end, false);
      }
    } else if (this.dimCircle) {
      const c = this.dimCircle;
      const view = d.views.find((v) => v.id === c.view);
      const centre = view ? this.sheetPoint(view, c.center) : null;
      if (view && centre) {
        const at = this.hoverAt;
        const dx = at ? at[0] - centre[0] : 1, dy = at ? at[1] - centre[1] : -1;
        const len = Math.hypot(dx, dy);
        const ux = len > c.radius * c.scale ? dx / len : Math.SQRT1_2;
        const uy = len > c.radius * c.scale ? dy / len : -Math.SQRT1_2;
        const rim: [number, number] = [centre[0] + ux * c.radius * c.scale, centre[1] + uy * c.radius * c.scale];
        const gap = Math.max(6, Math.min(30, len - c.radius * c.scale));
        const value = this.dimMode === 'diameter'
          ? 2 * c.radius
          : this.dimMode === 'arclength' ? Math.PI * c.radius * 2 : c.radius;
        const prefix = this.dimMode === 'diameter' ? 'Ø' : this.dimMode === 'arclength' ? '⌒' : 'R';
        items.push(...dimensionPreviewItems(centre, rim, this.dimMode as Exclude<DimensionMode, 'aligned' | 'horizontal' | 'vertical' | 'angular' | 'ordinate'>, gap, `${prefix}${f(value)}`, style));
        marker(rim, true);
      }
    }
    this.paintHints(items, style);
  }

  /** Snap marker plus a ghost of the annotation the next click will add. */
  private drawAnnotationHints() {
    const d = this.doc;
    if (!d) return;
    const style = resolveDrawingStyle(d.style);
    const px = this.px();
    const items: Item[] = [];
    const marker = (p: [number, number], square = false) => {
      if (square) items.push({ t: 'rect', x: p[0] - 2.4 * px, y: p[1] - 2.4 * px, w: 4.8 * px, h: 4.8 * px, sw: 1.4 * px });
      else items.push({ t: 'circle', x: p[0], y: p[1], r: 2.2 * px, sw: 1.4 * px });
      items.push({ t: 'line', x1: p[0] - 4 * px, y1: p[1], x2: p[0] + 4 * px, y2: p[1], w: 1 * px });
      items.push({ t: 'line', x1: p[0], y1: p[1] - 4 * px, x2: p[0], y2: p[1] + 4 * px, w: 1 * px });
    };
    const label = (p: [number, number], text: string) => {
      items.push({ t: 'text', s: text, x: p[0] + 9 * px, y: p[1] - 8 * px, size: 10 * px });
    };
    const pending = this.annotationPending;
    const view = pending
      ? d.views.find((v) => v.id === pending.view) ?? null
      : this.hoverHit ? d.views.find((v) => v.id === this.hoverHit!.view) ?? null : null;
    const hover = this.hoverHit;
    let at: [number, number] | null = null;
    if (view && pending) {
      at = this.sheetPoint(view, pending.p);
      if (at) marker(at, true);
    } else if (view && hover) {
      if (hover.kind === 'endpoint' && hover.p) {
        at = this.sheetPoint(view, hover.p);
        if (at) { marker(at, true); label(at, tr("Endpoint")); }
      } else if (hover.kind === 'edge' && hover.a && hover.b) {
        const a = this.sheetPoint(view, hover.a);
        const b = this.sheetPoint(view, hover.b);
        if (a && b) {
          items.push({ t: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1], w: 2.2 * px });
          label(a, tr("Edge"));
        }
        at = hover.p ? this.sheetPoint(view, hover.p) : a;
      } else if (hover.kind === 'circle' && hover.center) {
        const c = this.sheetPoint(view, hover.center);
        if (c) {
          items.push({ t: 'circle', x: c[0], y: c[1], r: (hover.radius ?? 0) * this.effectiveScale(view), sw: 2.2 * px });
          label(c, tr("Circular edge"));
          at = this.centerActive ? c : hover.p ? this.sheetPoint(view, hover.p) : c;
        }
      }
    }
    // The two-point centrelines keep their first point and show the span.
    if (this.centerActive && this.centerFirst) {
      const firstView = d.views.find((v) => v.id === this.centerFirst!.view);
      const first = firstView ? this.sheetPoint(firstView, this.centerFirst.p) : null;
      if (first) marker(first, true);
      if (first && at && hover?.p) {
        items.push({ t: 'line', x1: first[0], y1: first[1], x2: at[0], y2: at[1], w: 1 * px, dash: [4 * px, 2 * px] });
      }
    }
    // A picked symbol's leader follows the pointer until the second click.
    let end: [number, number] | undefined;
    if (pending && view) {
      const local = this.hoverAt ? this.viewLocal(view, this.hoverAt[0], this.hoverAt[1]) : null;
      const near = local && Math.hypot(local[0] - pending.p[0], local[1] - pending.p[1]) >= 2 ? local : null;
      const localEnd = near ?? pending.end;
      end = this.sheetPoint(view, localEnd) ?? undefined;
      if (end) marker(end);
    }
    if (at) {
      if (this.calloutActive) items.push(...calloutPreviewItems(at, pending?.text ?? tr("Position 0.2 A"), style, end));
      else if (this.roughnessActive) items.push(...roughnessPreviewItems(at, 10, style, end));
      else if (this.datumActive) items.push(...datumPreviewItems(at, 12, pending?.label ?? this.nextDatumLabel(), style, end));
      else if (this.frameActive) items.push(...framePreviewItems(at, 14, style, end));
      else if (this.weldActive) items.push(...weldPreviewItems(at, 16, style, end));
      else if (this.centerActive && (this.centerTool === 'mark' || this.centerTool === 'circular') && hover?.radius) {
        const arm = this.centerTool === 'circular'
          ? hover.radius * this.effectiveScale(view!) * 1.2 + 4
          : Math.max(2.5, hover.radius * this.effectiveScale(view!) + 2);
        items.push({ t: 'line', x1: at[0] - arm, y1: at[1], x2: at[0] + arm, y2: at[1], w: Math.max(style.lineWidth, 0.18), dash: [5, 1.5, 1.5, 1.5] });
        items.push({ t: 'line', x1: at[0], y1: at[1] - arm, x2: at[0], y2: at[1] + arm, w: Math.max(style.lineWidth, 0.18), dash: [5, 1.5, 1.5, 1.5] });
      }
    }
    this.paintHints(items, style);
  }


  private paintHints(items: Item[], style: ReturnType<typeof resolveDrawingStyle>) {
    const ink = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#0a84ff';
    this.hintLayer.innerHTML = toSvg(items, this.sheetW, this.sheetH, { background: 'transparent', ink, font: drawingFontFamily(style.font) });
    this.hintLayer.style.width = `${this.sheetW}px`;
    this.hintLayer.style.height = `${this.sheetH}px`;
  }

  /** Fusion Match Dimension: click a source, then each dimension that should copy it. */
  toggleMatchDimension() {
    if (this.matchTool) {
      this.matchTool = false;
      this.matchSource = null;
      this.el.style.cursor = '';
      this.app.setStatus(this.defaultDrawingStatus());
      return;
    }
    this.matchTool = true;
    this.matchSource = null;
    this.stopNoteTools();
    this.dimTool = false;
    this.dimSeries = null;
    this.dimPending = null;
    this.dimFirst = null;
    this.dimCircle = null;
    this.angleFirst = null;
    this.anglePending = null;
    this.ordinateFirst = null;
    this.projectedParent = null;
    this.centerTool = null;
    this.centerFirst = null;
    this.pendingView = null;
    this.detailPick = null;
    this.el.style.cursor = 'crosshair';
    this.app.setStatus(tr("Match Dimension: click the dimension whose format should be copied."));
    this.el.focus({ preventScroll: true });
  }

  private pickMatchDimension(x: number, y: number) {
    const hit = this.dimensionAt(x, y, 14);
    if (!hit) { this.app.setStatus(tr("Click a dimension line to match its format.")); return; }
    if (!this.matchSource) {
      this.matchSource = hit;
      this.app.setStatus(tr("Match Dimension: click the dimensions that should take this format (Esc to finish)."));
      return;
    }
    if (hit.id === this.matchSource.id) { this.app.setStatus(tr("Pick a different dimension.")); return; }
    const src = this.matchSource;
    this.update((doc) => {
      const dim = doc.dimensions?.find((q) => q.id === hit.id);
      if (!dim) return;
      // Style only: an explicit value or note must not overwrite the target's measurement.
      if (src.prefix != null) dim.prefix = src.prefix; else delete dim.prefix;
      if (src.tolerance) dim.tolerance = { ...src.tolerance }; else delete dim.tolerance;
    }, tr("Match dimension"));
    this.app.setStatus(tr("Format matched. Click another dimension, or press Esc to finish."));
  }

  /** Fusion Dimension Break: put a break symbol in the selected dimension line. */
  toggleDimensionBreak() {
    const d = this.doc;
    const dim = d && this.selectedDimension ? (d.dimensions ?? []).find((q) => q.id === this.selectedDimension) : null;
    if (!dim) {
      this.app.setStatus(tr("Select a dimension before breaking its line."));
      return;
    }
    const on = !dim.breakLine;
    this.update((doc) => {
      const target = (doc.dimensions ?? []).find((q) => q.id === dim.id);
      if (target) target.breakLine = on;
    }, tr("Dimension break"));
    this.app.setStatus(on ? tr("Break added to the dimension line.") : tr("Break removed from the dimension line."));
  }

  /** Fusion Flip Arrows: point the selected dimension's arrowheads outward. */
  toggleDimensionArrows() {
    const d = this.doc;
    const dim = d && this.selectedDimension ? (d.dimensions ?? []).find((q) => q.id === this.selectedDimension) : null;
    if (!dim) {
      this.app.setStatus(tr("Select a dimension before flipping its arrows."));
      return;
    }
    const on = !dim.flipArrows;
    this.update((doc) => {
      const target = (doc.dimensions ?? []).find((q) => q.id === dim.id);
      if (target) target.flipArrows = on;
    }, tr("Flip arrows"));
    this.app.setStatus(on ? tr("Arrowheads flipped outward.") : tr("Arrowheads flipped inward."));
  }

  /** Opens or closes the tolerance editor for a manual dimension. */
  selectDimension(id: string | null) {
    this.selectedDimension = id;
    if (id) {
      this.selectedStandardDim = null;
      this.selectedRoughness = null;
      this.selectedDatum = null;
      this.selectedFrame = null;
      this.clearNoteSelection(false);
      this.selected = null;
      this.browserFocus = 'dimensions';
    }
    this.syncPanel();
  }

  /** Selects the standard overall width or height dimension of a view. */
  selectStandardDimension(view: string | null, axis: 'width' | 'height' = 'width') {
    this.selectedStandardDim = view ? { view, axis } : null;
    if (view) {
      this.selectedDimension = null;
      this.selected = null;
      this.selectedRoughness = null;
      this.selectedDatum = null;
      this.selectedFrame = null;
      this.clearNoteSelection(false);
      this.browserFocus = 'dimensions';
    }
    this.drawSelection();
    this.syncPanel();
  }

  /** Opens or closes the editor for a surface-roughness symbol. */
  selectRoughness(id: string | null) {
    this.selectedRoughness = id;
    if (id) {
      this.selectedCenterline = null;
      this.selectedStandardDim = null;
      this.selectedDimension = null;
      this.selectedDatum = null;
      this.selectedFrame = null;
      this.clearNoteSelection(false);
      this.selected = null;
      this.browserFocus = 'symbols';
    }
    this.syncPanel();
  }

  /** Opens or closes the editor for a datum symbol. */
  selectDatum(id: string | null) {
    this.selectedDatum = id;
    if (id) {
      this.selectedCenterline = null;
      this.selectedStandardDim = null;
      this.selectedDimension = null;
      this.selectedRoughness = null;
      this.selectedFrame = null;
      this.clearNoteSelection(false);
      this.selected = null;
      this.browserFocus = 'symbols';
    }
    this.syncPanel();
  }

  /** Opens or closes the editor for a feature-control frame. */
  selectFrame(id: string | null) {
    this.selectedFrame = id;
    if (id) {
      this.selectedCenterline = null;
      this.selectedStandardDim = null;
      this.selectedDimension = null;
      this.selectedRoughness = null;
      this.selectedDatum = null;
      this.clearNoteSelection(false);
      this.selected = null;
      this.browserFocus = 'symbols';
    }
    this.syncPanel();
  }

  /** Opens the centreline list for a picked centreline or centre mark. */
  selectCenterline(id: string | null) {
    this.selectedCenterline = id;
    if (id) {
      this.selectedStandardDim = null;
      this.selectedDimension = null;
      this.selectedRoughness = null;
      this.selectedDatum = null;
      this.selectedFrame = null;
      this.clearNoteSelection(false);
      this.selected = null;
      this.browserFocus = 'symbols';
    }
    this.drawSelection();
    this.syncPanel();
  }

  /** Picks a text note on the sheet, as Fusion does for a selected annotation. */
  selectText(id: string | null) {
    this.selectNote('text', id);
  }

  /** Picks a revision cloud on the sheet. */
  selectRevision(id: string | null) {
    this.selectNote('revision', id);
  }

  /** Picks a weld symbol on the sheet. */
  selectWeld(id: string | null) {
    this.selectNote('weld', id);
  }

  private selectNote(kind: 'text' | 'revision' | 'weld', id: string | null) {
    this.selectedText = kind === 'text' ? id : null;
    this.selectedRevision = kind === 'revision' ? id : null;
    this.selectedWeld = kind === 'weld' ? id : null;
    if (id) {
      this.selected = null;
      this.selectedDimension = null;
      this.selectedStandardDim = null;
      this.selectedRoughness = null;
      this.selectedDatum = null;
      this.selectedFrame = null;
      this.browserFocus = kind === 'text' ? 'texts' : kind === 'revision' ? 'revisions' : 'symbols';
    }
    this.drawSelection();
    this.syncPanel();
  }

  /** Clears every annotation selection, leaving the view selection alone. */
  private clearNoteSelection(redraw = true) {
    this.selectedText = null;
    this.selectedRevision = null;
    this.selectedWeld = null;
    if (redraw) this.drawSelection();
  }

  /** Bounds of a note on the sheet, including its leader end for a weld. */
  private noteBox(kind: 'text' | 'revision' | 'weld', id: string): [number, number, number, number] | null {
    const d = this.doc;
    if (!d) return null;
    if (kind === 'text') {
      const note = (d.texts ?? []).find((q) => q.id === id);
      if (!note) return null;
      const size = Math.max(1.5, Math.min(20, note.height ?? resolveDrawingStyle(d.style).textHeight));
      const lines = note.text.split(/\r?\n/).length;
      const width = noteWidth(note.text, size);
      const height = Math.max(size, (lines - 1) * size * 1.45 + size);
      const rad = ((note.angle ?? 0) * Math.PI) / 180;
      const corners: [number, number][] = [
        [0, -height * 0.25], [width, -height * 0.25], [width, height * 0.75], [0, height * 0.75],
      ].map(([u, v]) => [note.x + u * Math.sin(rad) + v * Math.cos(rad), note.y + u * Math.cos(rad) - v * Math.sin(rad)]);
      const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
      return [Math.min(...xs) - 1.5, Math.min(...ys) - 1.5, Math.max(...xs) + 1.5, Math.max(...ys) + 1.5];
    }
    if (kind === 'revision') {
      const cloud = (d.revisions ?? []).find((q) => q.id === id);
      return cloud ? [cloud.x - 2, cloud.y - 2, cloud.x + cloud.w + 2, cloud.y + cloud.h + 2] : null;
    }
    const weld = (d.welds ?? []).find((q) => q.id === id);
    const view = weld ? d.views.find((v) => v.id === weld.view) : null;
    if (!weld || !view) return null;
    const at = this.sheetPoint(view, weld.p);
    const target = weld.end ? this.sheetPoint(view, weld.end) : null;
    if (!at) return null;
    const dist = Math.max(8, Math.abs(weld.offset || 15));
    const sign = weld.offset < 0 ? -1 : 1;
    const end = target ?? [at[0] + sign * dist * 0.62, at[1] - sign * dist * 0.78] as [number, number];
    const side = end[0] >= at[0] ? 1 : -1;
    const refEnd: [number, number] = [end[0] + side * 18, end[1]];
    return [
      Math.min(at[0], end[0], refEnd[0]) - 4,
      Math.min(at[1], end[1]) - 8,
      Math.max(at[0], end[0], refEnd[0]) + 4,
      Math.max(at[1], end[1]) + 4,
    ];
  }

  private noteAt(x: number, y: number): { kind: 'text' | 'revision' | 'weld'; id: string } | null {
    const d = this.doc;
    if (!d) return null;
    const order = [
      ...(d.texts ?? []).map((q) => ({ kind: 'text' as const, id: q.id })),
      ...(d.revisions ?? []).map((q) => ({ kind: 'revision' as const, id: q.id })),
      ...(d.welds ?? []).map((q) => ({ kind: 'weld' as const, id: q.id })),
    ];
    for (const item of order.reverse()) {
      const box = this.noteBox(item.kind, item.id);
      if (!box || x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
      if (item.kind === 'revision') {
        // A cloud is an outline: picking inside it must not stop the view behind it from being selected.
        const cloud = (d.revisions ?? []).find((q) => q.id === item.id);
        if (cloud) {
          const edge = Math.min(Math.abs(x - cloud.x), Math.abs(x - (cloud.x + cloud.w)), Math.abs(y - cloud.y), Math.abs(y - (cloud.y + cloud.h)));
          if (edge > 3) continue;
        }
      }
      return item;
    }
    return null;
  }

  /** Rebuilds the PropertyManager even when its data key did not change. */
  refreshPanel() {
    this.panelKey = '';
    this.syncPanel();
  }

  /** Starts or ends a manual dimension tool. */
  toggleDimensionTool(mode: DimensionMode = 'aligned') {
    if (this.dimTool && this.dimMode === mode) {
      this.dimTool = false;
      this.dimSeries = null;
      this.seriesFirst = null;
      this.seriesPrev = null;
      this.dimFirst = null;
      this.dimCircle = null;
      this.angleFirst = null;
      this.anglePending = null;
      this.ordinateFirst = null;
      this.ordinateRow = 0;
      this.el.style.cursor = '';
      this.hoverHit = null;
      this.hoverAt = null;
      this.drawHints();
      this.app.setStatus(this.defaultDrawingStatus());
      this.syncPanel();
      return;
    }
    this.dimTool = true;
    this.dimMode = mode;
    this.stopNoteTools();
    this.dimSeries = null;
    this.seriesFirst = null;
    this.seriesPrev = null;
    this.calloutTool = false;
    this.roughnessTool = false;
    this.datumTool = false;
    this.frameTool = false;
    this.annotationPending = null;
    this.projectedParent = null;
    this.centerTool = null;
    this.centerFirst = null;
    this.pendingView = null;
    this.detailPick = null;
    this.dimFirst = null;
    this.dimCircle = null;
    this.dimPending = null;
    this.angleFirst = null;
    this.anglePending = null;
    this.ordinateFirst = null;
    this.ordinateRow = 0;
    this.hoverHit = null;
    this.hoverAt = null;
    this.el.style.cursor = 'crosshair';
    this.drawHints();
    const auto = this.doc?.autoPlaceDimensions === true;
    this.app.setStatus(mode === 'angular'
      ? tr("Dimension: click two edges, then click where the angle arc should go (Esc to finish).")
      : mode === 'ordinate'
      ? tr("Ordinate dimension: click the datum point, then each feature point (Esc to finish).")
      : mode === 'jogged'
      ? tr("Jogged radial dimension: click a circular edge, then click where the jogged leader should end (Esc to finish).")
      : mode === 'arclength'
      ? tr("Arc length dimension: click a circular edge, then click where the label should go (Esc to finish).")
      : mode === 'diameter' || mode === 'radius'
      ? (auto
        ? tr("Dimension: click a circular edge and the label is placed automatically (Esc to finish).")
        : tr("Dimension: click a circular edge, then click where the label should go (Esc to finish)."))
      : (auto
        ? tr("Dimension: click two points on the geometry and the dimension is placed automatically (Esc to finish).")
        : tr("Dimension: click two points, then click where the dimension line should go (Esc to finish).")));
    this.el.focus({ preventScroll: true });
    this.syncPanel();
  }

  private get dimActive() {
    return this.dimTool;
  }

  /** The live command's own palette: only these controls belong on the right. */
  commandFocus(): 'dimension' | 'centerline' | 'curve' | 'view' | 'text' | 'roughness' | null {
    if (this.dimTool) return 'dimension';
    if (this.centerTool) return 'centerline';
    if (this.curveTool) return 'curve';
    if (this.pendingView) return 'view';
    if (this.textTool) return 'text';
    if (this.roughnessTool) return 'roughness';
    return null;
  }

  currentDimensionMode(): DimensionMode {
    return this.dimMode;
  }

  currentCenterMode(): 'line' | 'mark' | 'symmetry' | 'circular' | null {
    return this.centerTool;
  }

  currentViewKind(): string | null {
    return this.pendingView;
  }

  /** True while the Section command is waiting for its source view. */
  sectionNeedsSource(): boolean {
    return this.pendingView === 'section' && this.sectionCreate?.step === 'source';
  }

  activeTextMode(): 'text' | 'leader' | null {
    return this.textTool;
  }

  currentPlacementScale(): number {
    return this.placementScale ?? this.doc?.scale ?? 1;
  }

  currentPlacementStyle(): string {
    return this.placementStyle ?? 'visible';
  }

  /** Chain or baseline dimensions: click a datum, then each feature point in turn. */
  toggleDimensionSeries(mode: 'chain' | 'baseline') {
    if (this.dimTool && this.dimSeries === mode) {
      this.dimTool = false;
      this.dimSeries = null;
      this.seriesFirst = null;
      this.seriesPrev = null;
      this.el.style.cursor = '';
      this.app.setStatus(this.defaultDrawingStatus());
      return;
    }
    this.dimTool = true;
    this.dimMode = 'aligned';
    this.dimSeries = mode;
    this.seriesFirst = null;
    this.seriesPrev = null;
    this.seriesRow = 0;
    this.dimFirst = null;
    this.dimCircle = null;
    this.dimPending = null;
    this.calloutTool = false;
    this.roughnessTool = false;
    this.datumTool = false;
    this.frameTool = false;
    this.annotationPending = null;
    this.projectedParent = null;
    this.centerTool = null;
    this.centerFirst = null;
    this.pendingView = null;
    this.detailPick = null;
    this.el.style.cursor = 'crosshair';
    this.app.setStatus(mode === 'chain'
      ? tr("Chain dimension: click the first point, then each segment end (Esc to finish).")
      : tr("Baseline dimension: click the datum, then each feature point (Esc to finish)."));
    this.el.focus({ preventScroll: true });
  }

  /** Resolves one click for the active chain or baseline run. */
  private pickSeriesPoint(x: number, y: number) {
    const d = this.doc;
    if (!d) return;
    const id = this.viewAt(x, y);
    if (!id) { this.app.setStatus(tr("Pick a point inside a view.")); return; }
    const view = d.views.find((q) => q.id === id)!;
    const pr = this.cache.get(id)?.result;
    if (!pr?.bounds) { this.app.setStatus(tr("This view has not been projected yet.")); return; }
    const s = this.effectiveScale(view);
    const local: [number, number] = this.localAt(view, x, y)!;
    const best = projectionNearest(pr, local);
    if (!best || Math.hypot((best[0] - local[0]) * s, (best[1] - local[1]) * s) > 7) {
      this.app.setStatus(tr("Pick a point on the projected geometry."));
      return;
    }
    if (!this.seriesFirst) {
      this.seriesFirst = { view: id, p: [...best] as [number, number] };
      this.seriesPrev = this.seriesFirst;
      this.app.setStatus(this.dimSeries === 'chain' ? tr("Chain dimension: click the next point.") : tr("Baseline dimension: click each feature point in turn."));
      return;
    }
    if (this.seriesFirst.view !== id) { this.app.setStatus(tr("Keep the points inside the same view.")); return; }
    const from = this.dimSeries === 'chain' ? this.seriesPrev! : this.seriesFirst;
    if (Math.hypot(best[0] - from.p[0], best[1] - from.p[1]) * s < 2) {
      this.app.setStatus(tr("Pick a different point."));
      return;
    }
    const offset = this.dimSeries === 'chain' ? 10 : 10 + this.seriesRow * 8;
    this.addDimension(id, [...from.p] as [number, number], [...best] as [number, number], offset);
    if (this.dimSeries === 'chain') this.seriesPrev = { view: id, p: [...best] as [number, number] };
    else this.seriesRow++;
    this.app.setStatus(this.dimSeries === 'chain'
      ? tr("Chain dimension: click the next point, or press Esc to finish.")
      : tr("Baseline dimension: click another feature point, or press Esc to finish."));
  }

  /** The measured width or height a view's standard dimension prints, in document units. */
  standardDimensionValue(viewId: string, axis: 'width' | 'height'): string | null {
    const v = this.doc?.views.find((q) => q.id === viewId);
    const bounds = this.cache.get(viewId)?.result?.bounds;
    if (!v || !bounds) return null;
    const u = UNIT_SYSTEMS[this.app.store.doc.units];
    const mm = axis === 'width' ? bounds[2] - bounds[0] : bounds[3] - bounds[1];
    return formatNumber(mm / u.scale, this.app.store.doc.decimals);
  }

  /** The view's paper scale, matching the sheet renderer's rule. */
  private effectiveScale(v: DrawingView): number {
    const d = this.doc!;
    if (v.kind === 'detail' && v.detail) {
      const source = d.views.find((q) => q.id === v.detail!.source);
      return (source ? (source.scale ?? d.scale) : d.scale) * Math.max(0.1, v.detail.scale || 1);
    }
    return v.scale ?? d.scale;
  }

  /** Circles of the model that face a view, in its projection coordinates. */
  private projectedCircles(v: DrawingView): { x: number; y: number; r: number; ref: EdgeRef }[] {
    const b = this.app.bbox;
    if (!b) return [];
    const center: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    const { dir, x } = viewRequest(v, center);
    const u = normalize(x);
    const up = cross(dir, u);
    const out: { x: number; y: number; r: number; ref: EdgeRef }[] = [];
    for (const e of this.app.edges) {
      if (e.type !== 'circle' || !e.center || !e.axis || !e.radius) continue;
      if (Math.abs(dot(e.axis, dir)) < 0.999) continue;
      out.push({ x: dot(e.center, u), y: -dot(e.center, up), r: e.radius, ref: { name: e.name, sig: { type: e.type, m: e.mid, len: e.length } } });
    }
    return out;
  }

  /**
   * A straight model edge under a picked projected point, with its position
   * along that edge. Keeping the reference makes the dimension follow edits.
   */
  private edgeAnchor(v: DrawingView, p: [number, number], scale: number): DrawingAnchor | null {
    const b = this.app.bbox;
    if (!b) return null;
    const center: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    const basis = viewBasis(v, center);
    let best: DrawingAnchor | null = null;
    let bestD = Infinity;
    for (const e of this.app.edges) {
      if (e.type !== 'line') continue;
      const a = projectWorld(e.a, basis);
      const c = projectWorld(e.b, basis);
      const t = segmentT(a, c, p);
      const hit: [number, number] = [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t];
      const d = Math.hypot(hit[0] - p[0], hit[1] - p[1]) * scale;
      if (d < bestD) {
        bestD = d;
        best = { edge: { name: e.name, sig: { type: e.type, m: e.mid, len: e.length } }, t };
      }
    }
    // Six screen pixels: this is the same edge the visible snap highlighted.
    return bestD <= 6 ? best : null;
  }

  /** Finds a model edge again after a rebuild, by name, then by its signature. */
  private findEdge(ref: EdgeRef) {
    const byName = this.app.edges.find((e) => e.name === ref.name);
    if (byName) return byName;
    const sig = ref.sig;
    const tol = 1e-4 * (1 + sig.len + Math.hypot(sig.m[0], sig.m[1], sig.m[2]));
    return this.app.edges.find((e) => e.type === sig.type
      && Math.abs(e.length - sig.len) <= tol
      && Math.hypot(e.mid[0] - sig.m[0], e.mid[1] - sig.m[1], e.mid[2] - sig.m[2]) <= tol) ?? null;
  }

  /**
   * Recomputes anchored dimension points from the rebuilt model. The result
   * changes with the model but never adds an undo step of its own.
   */
  private syncAssociativeDimensions() {
    const d = this.doc;
    if (!d?.dimensions?.length) return;
    const b = this.app.bbox;
    if (!b) return;
    const center: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    for (const dim of d.dimensions) {
      const view = d.views.find((v) => v.id === dim.view);
      if (!view) continue;
      if (dim.lines) {
        const basis = viewBasis(view, center);
        for (const line of dim.lines) {
          if (!line.edge) continue;
          const e = this.findEdge(line.edge);
          if (!e) continue;
          line.a = projectWorld(e.a, basis);
          line.b = projectWorld(e.b, basis);
        }
        continue;
      }
      if (dim.circle) {
        const e = this.findEdge(dim.circle);
        if (!e?.center || !e.radius) continue;
        const basis = viewBasis(view, center);
        const c = projectWorld(e.center, basis);
        const ox = dim.b[0] - dim.a[0], oy = dim.b[1] - dim.a[1];
        const len = Math.hypot(ox, oy) || 1;
        dim.a = c;
        dim.b = [c[0] + ox / len * e.radius, c[1] + oy / len * e.radius];
        continue;
      }
      if (!dim.anchors) continue;
      const basis = viewBasis(view, center);
      const points: [number, number][] = [];
      for (const anchor of dim.anchors) {
        const e = this.findEdge(anchor.edge);
        if (!e) { points.length = 0; break; }
        const p: Vec3 = [e.a[0] + (e.b[0] - e.a[0]) * anchor.t, e.a[1] + (e.b[1] - e.a[1]) * anchor.t, e.a[2] + (e.b[2] - e.a[2]) * anchor.t];
        points.push(projectWorld(p, basis));
      }
      if (points.length === 2) { dim.a = points[0]; dim.b = points[1]; }
    }
  }

  /** Picks geometry for a dimension; the last click places its line. */
  private pickDimensionPoint(x: number, y: number) {
    const d = this.doc;
    if (!d) return;
    if (this.dimSeries) { this.pickSeriesPoint(x, y); return; }
    if (this.dimMode === 'ordinate') { this.pickOrdinatePoint(x, y); return; }
    if (this.dimMode === 'angular') { this.pickAnglePoint(x, y); return; }
    if (this.dimPending) {
      this.placePendingDimension(x, y);
      return;
    }
    const id = this.viewAt(x, y);
    if (!id) { this.app.setStatus(tr("Pick a point inside a view.")); return; }
    const view = d.views.find((q) => q.id === id)!;
    const pr = this.cache.get(id)?.result;
    if (!pr?.bounds) { this.app.setStatus(tr("This view has not been projected yet.")); return; }
    const s = this.effectiveScale(view);
    const local: [number, number] = this.localAt(view, x, y)!;

    if (this.dimMode === 'diameter' || this.dimMode === 'radius' || this.dimMode === 'jogged' || this.dimMode === 'arclength') {
      if (!this.dimCircle) {
        let hit: { x: number; y: number; r: number; ref: EdgeRef } | null = null;
        let hitD = Infinity;
        for (const c of this.projectedCircles(view)) {
          const dd = Math.abs(Math.hypot(local[0] - c.x, local[1] - c.y) - c.r) * s;
          if (dd < hitD) { hitD = dd; hit = c; }
        }
        if (!hit || hitD > 8) { this.app.setStatus(tr("Pick a circular edge of the view.")); return; }
        this.dimCircle = { view: id, center: [hit.x, hit.y], radius: hit.r, scale: s, ref: hit.ref };
        if (this.doc.autoPlaceDimensions === true) {
          const ux = Math.SQRT1_2, uy = -Math.SQRT1_2;
          this.addDimension(id, [hit.x, hit.y], [hit.x + ux * hit.r, hit.y + uy * hit.r], 10, undefined, hit.ref);
          this.dimCircle = null;
          this.app.setStatus(tr("Dimension added. Pick another circle, or press Esc to finish."));
          return;
        }
        this.app.setStatus(tr("Click where the dimension should point."));
        return;
      }
      if (this.dimCircle.view !== id) { this.app.setStatus(tr("Click inside the same view.")); return; }
      const c = this.dimCircle;
      let dx = local[0] - c.center[0], dy = local[1] - c.center[1];
      const len = Math.hypot(dx, dy);
      if (len < c.radius * 0.5) { dx = 1; dy = -1; }
      const ux = dx / (Math.hypot(dx, dy) || 1), uy = dy / (Math.hypot(dx, dy) || 1);
      const rim: [number, number] = [c.center[0] + ux * c.radius, c.center[1] + uy * c.radius];
      const gap = Math.max(6, Math.min(30, (len - c.radius) * c.scale));
      this.dimCircle = null;
      this.addDimension(id, [...c.center] as [number, number], rim, gap, undefined, c.ref);
      this.app.setStatus(tr("Dimension added. Pick another circle, or press Esc to finish."));
      return;
    }

    const hit = this.dimensionHitAt(x, y);
    const best = hit?.p ?? projectionNearest(pr, local);
    if (!best || Math.hypot((best[0] - local[0]) * s, (best[1] - local[1]) * s) > 7) {
      this.app.setStatus(tr("Pick a point on the projected geometry."));
      return;
    }
    // Clicking an edge dimensions that edge as a whole, the way Fusion does;
    // clicking near a vertex starts a dimension between two picked points.
    if (!this.dimFirst && hit?.kind === 'edge' && hit.a && hit.b) {
      if (Math.hypot(hit.b[0] - hit.a[0], hit.b[1] - hit.a[1]) * s < 2) {
        this.app.setStatus(tr("Pick a longer edge."));
        return;
      }
      const start = this.edgeAnchor(view, hit.a, s);
      const end = this.edgeAnchor(view, hit.b, s);
      this.dimPending = {
        view: id,
        a: [...hit.a] as [number, number],
        b: [...hit.b] as [number, number],
        anchors: start && end ? [start, end] : undefined,
      };
      this.app.setStatus(tr("Move the pointer to place the dimension line, then click."));
      this.drawHints();
      return;
    }
    if (!this.dimFirst) {
      this.dimFirst = { view: id, p: best, anchor: this.edgeAnchor(view, best, s) };
      this.app.setStatus(tr("Second point: click a vertex or another edge (Esc to cancel)."));
      this.drawHints();
      return;
    }
    if (this.dimFirst.view !== id) {
      this.dimFirst = { view: id, p: best, anchor: this.edgeAnchor(view, best, s) };
      this.app.setStatus(tr("Pick the second point in the same view."));
      return;
    }
    const a = this.dimFirst.p;
    const anchorA = this.dimFirst.anchor;
    this.dimFirst = null;
    if (Math.hypot(best[0] - a[0], best[1] - a[1]) * s < 2) {
      this.app.setStatus(tr("Pick two different points."));
      return;
    }
    const anchorB = this.edgeAnchor(view, best, s);
    const anchors = anchorA && anchorB ? [anchorA, anchorB] as [DrawingAnchor, DrawingAnchor] : undefined;
    if (this.doc.autoPlaceDimensions === true) {
      this.addDimension(id, [...a] as [number, number], [...best] as [number, number], 9, anchors);
      this.app.setStatus(tr("Dimension added. Pick two more points, or press Esc to finish."));
      return;
    }
    this.dimPending = { view: id, a: [...a] as [number, number], b: [...best] as [number, number], anchors };
    this.app.setStatus(tr("Move the pointer to place the dimension line, then click."));
    this.drawHints();
  }

  /** Ordinate: the datum point, then each feature point; X or Y follows the larger delta. */
  private pickOrdinatePoint(x: number, y: number) {
    const d = this.doc;
    if (!d) return;
    const id = this.viewAt(x, y);
    if (!id) { this.app.setStatus(tr("Pick a point inside a view.")); return; }
    const view = d.views.find((q) => q.id === id)!;
    const pr = this.cache.get(id)?.result;
    if (!pr?.bounds) { this.app.setStatus(tr("This view has not been projected yet.")); return; }
    const s = this.effectiveScale(view);
    const local: [number, number] = this.localAt(view, x, y)!;
    const best = projectionNearest(pr, local);
    if (!best || Math.hypot((best[0] - local[0]) * s, (best[1] - local[1]) * s) > 7) {
      this.app.setStatus(tr("Pick a point on the projected geometry."));
      return;
    }
    if (!this.ordinateFirst) {
      this.ordinateFirst = { view: id, p: [...best] as [number, number] };
      this.ordinateRow = 0;
      this.app.setStatus(tr("Ordinate dimension: click each feature point (Esc to finish)."));
      this.drawHints();
      return;
    }
    if (this.ordinateFirst.view !== id) {
      this.ordinateFirst = { view: id, p: [...best] as [number, number] };
      this.ordinateRow = 0;
      this.app.setStatus(tr("Ordinate dimension: datum moved to this view. Click a feature point."));
      return;
    }
    const a = this.ordinateFirst.p;
    const dx = best[0] - a[0], dy = best[1] - a[1];
    if (Math.hypot(dx, dy) * s < 2) {
      this.app.setStatus(tr("Pick a different point from the datum."));
      return;
    }
    const axis: 'x' | 'y' = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    this.addOrdinate(id, [...a] as [number, number], [...best] as [number, number], axis, 10);
    this.ordinateRow++;
    this.app.setStatus(tr("Ordinate dimension added. Click another feature point, or press Esc."));
  }

  /** Palette settings carried into every dimension placed by the command. */
  private dimDefaults(): Pick<DrawingDimension, 'prefix' | 'tolerance'> {
    const scale = UNIT_SYSTEMS[this.app.store.doc.units].scale;
    const out: Pick<DrawingDimension, 'prefix' | 'tolerance'> = {};
    if (this.dimPrefix) out.prefix = this.dimPrefix;
    if (this.dimTolUpper != null || this.dimTolLower != null) {
      out.tolerance = {
        ...(this.dimTolUpper != null ? { upper: this.dimTolUpper * scale } : {}),
        ...(this.dimTolLower != null ? { lower: this.dimTolLower * scale } : {}),
      };
    }
    return out;
  }

  /** Adds an ordinate dimension without the usual third placement click. */
  private addOrdinate(view: string, datum: [number, number], target: [number, number], axis: 'x' | 'y', offset: number) {
    const existing = this.doc?.dimensions ?? [];
    let n = existing.length + 1;
    const used = new Set(existing.map((q) => q.id));
    while (used.has(`dim${n}`)) n++;
    this.browserFocus = 'symbols';
    this.update((doc) => {
      const dim: DrawingDimension = {
        ...this.dimDefaults(), id: `dim${n}`, view, a: datum, b: target, offset, kind: 'ordinate', ordinateAxis: axis,
      };
      doc.dimensions = [...(doc.dimensions ?? []), dim];
    }, tr("Add ordinate dimension"));
  }

  /** Angle dimension: pick two edges, then the arc radius and side. */
  private pickAnglePoint(x: number, y: number) {
    const d = this.doc;
    if (!d) return;
    if (this.anglePending) {
      this.placeAngleDimension(x, y);
      return;
    }
    const hit = this.dimensionHitAt(x, y);
    if (!hit || hit.kind !== 'edge' || !hit.a || !hit.b) {
      this.app.setStatus(tr("Pick an edge for the angle."));
      return;
    }
    const view = d.views.find((v) => v.id === hit.view);
    if (!view) return;
    const s = this.effectiveScale(view);
    const mid: [number, number] = [(hit.a[0] + hit.b[0]) / 2, (hit.a[1] + hit.b[1]) / 2];
    const edge = this.edgeAnchor(view, mid, s)?.edge;
    const line: DrawingAngleLine = { a: [...hit.a] as [number, number], b: [...hit.b] as [number, number], edge };
    if (!this.angleFirst) {
      this.angleFirst = { view: hit.view, line };
      this.app.setStatus(tr("Angle dimension: click the second edge."));
      this.drawHints();
      return;
    }
    if (this.angleFirst.view !== hit.view) {
      this.angleFirst = { view: hit.view, line };
      this.app.setStatus(tr("Pick the second edge in the same view."));
      return;
    }
    if (this.angleFirst.line.edge && edge && this.angleFirst.line.edge.name === edge.name) {
      this.app.setStatus(tr("Pick a different edge."));
      return;
    }
    if (!intersectLocal(this.angleFirst.line.a, this.angleFirst.line.b, line.a, line.b)) {
      this.app.setStatus(tr("Pick two edges that are not parallel."));
      return;
    }
    this.anglePending = { view: hit.view, lines: [this.angleFirst.line, line] };
    this.angleFirst = null;
    this.app.setStatus(tr("Move the pointer to size the angle arc, then click."));
    this.drawHints();
  }

  /** Wraps a local angle between two edges in degrees, matching the renderer. */
  private angleDegrees(lines: [DrawingAngleLine, DrawingAngleLine], sector: 0 | 1): number {
    return dimensionAngleDegrees(lines[0].a, lines[0].b, lines[1].a, lines[1].b, sector);
  }

  private placeAngleDimension(x: number, y: number) {
    const pending = this.anglePending;
    const d = this.doc;
    if (!pending || !d) return;
    const view = d.views.find((v) => v.id === pending.view);
    if (!view) { this.anglePending = null; return; }
    const s = this.effectiveScale(view);
    const p1 = this.sheetPoint(view, pending.lines[0].a);
    const p2 = this.sheetPoint(view, pending.lines[0].b);
    const p3 = this.sheetPoint(view, pending.lines[1].a);
    const p4 = this.sheetPoint(view, pending.lines[1].b);
    if (!p1 || !p2 || !p3 || !p4) { this.anglePending = null; return; }
    const at = intersectLocal(p1, p2, p3, p4);
    if (!at) { this.app.setStatus(tr("Pick two edges that are not parallel.")); return; }
    const radius = Math.max(6, Math.hypot(x - at[0], y - at[1]));
    const a1 = Math.atan2(p2[1] - at[1], p2[0] - at[0]);
    let delta = Math.atan2(p4[1] - at[1], p4[0] - at[0]) - a1;
    while (delta <= 0) delta += Math.PI * 2;
    let click = Math.atan2(y - at[1], x - at[0]) - a1;
    while (click < 0) click += Math.PI * 2;
    const sector: 0 | 1 = click <= delta ? 0 : 1;
    const sweep = sector === 0 ? delta : Math.PI * 2 - delta;
    const midAngle = (sector === 0 ? a1 : a1 + delta) + sweep / 2;
    const localAt = intersectLocal(pending.lines[0].a, pending.lines[0].b, pending.lines[1].a, pending.lines[1].b)!;
    const a: [number, number] = localAt;
    const b: [number, number] = [localAt[0] + Math.cos(midAngle) * radius / s, localAt[1] + Math.sin(midAngle) * radius / s];
    const existing = d.dimensions ?? [];
    let n = existing.length + 1;
    const used = new Set(existing.map((q) => q.id));
    while (used.has(`dim${n}`)) n++;
    this.anglePending = null;
    this.browserFocus = 'symbols';
    this.update((doc) => {
      const dim: DrawingDimension = {
        ...this.dimDefaults(), id: `dim${n}`, view: pending.view, a, b, offset: radius, kind: 'angular', lines: pending.lines, sector,
      };
      doc.dimensions = [...(doc.dimensions ?? []), dim];
    }, tr("Add angular dimension"));
    const shown = this.angleDegrees(pending.lines, sector);
    this.app.setStatus(tr("Angle dimension added: {v}°.").replace('{v}', formatNumber(shown, 1)));
  }

  /** Writes a dimension with a fresh id. */
  private addDimension(view: string, a: [number, number], b: [number, number], offset: number, anchors?: [DrawingAnchor, DrawingAnchor], circle?: EdgeRef) {
    const existing = this.doc?.dimensions ?? [];
    let n = existing.length + 1;
    const used = new Set(existing.map((q) => q.id));
    while (used.has(`dim${n}`)) n++;
    const kind = this.dimMode;
    this.browserFocus = 'symbols';
    this.update((doc) => {
      const dim: DrawingDimension = { ...this.dimDefaults(), id: `dim${n}`, view, a, b, offset, kind };
      if (anchors) dim.anchors = anchors;
      if (circle) dim.circle = circle;
      doc.dimensions = [...(doc.dimensions ?? []), dim];
    }, tr("Add dimension"));
  }

  /** Fusion's Auto Dimension: dimensions every orthographic view at once. */
  autoDimension() {
    const d = this.doc;
    if (!d?.views.length) {
      this.app.setStatus(tr("Add a drawing view before auto dimensioning."));
      return;
    }
    this.update((doc) => {
      for (const v of doc.views) if (v.kind !== 'isometric') v.dims = true;
    }, tr("Auto dimension"));
    this.app.setStatus(tr("Overall dimensions added to every orthographic view. Drag a line to arrange it."));
  }

  /** A centre mark for every circular edge in the selected view. */
  centerMarkPattern() {
    const d = this.doc;
    const id = this.selected;
    const view = id ? d?.views.find((v) => v.id === id) : null;
    if (!d || !view) {
      this.app.setStatus(tr("Select a view before adding a centre mark pattern."));
      return;
    }
    const circles = this.projectedCircles(view);
    if (!circles.length) {
      this.app.setStatus(tr("This view has no circular edges to mark."));
      return;
    }
    const existing = d.centerlines ?? [];
    let n = existing.length;
    const used = new Set(existing.map((q) => q.id));
    const nextId = () => {
      do n++; while (used.has(`cl${n}`));
      used.add(`cl${n}`);
      return `cl${n}`;
    };
    const known = new Set(existing.filter((q) => q.kind === 'mark').map((q) => `${q.view}:${q.a[0].toFixed(3)},${q.a[1].toFixed(3)}`));
    const added: NonNullable<typeof d.centerlines> = [];
    for (const c of circles) {
      const key = `${view.id}:${c.x.toFixed(3)},${c.y.toFixed(3)}`;
      if (known.has(key)) continue;
      known.add(key);
      added.push({ id: nextId(), view: view.id, a: [c.x, c.y], b: [c.x + c.r, c.y], kind: 'mark' });
    }
    if (!added.length) {
      this.app.setStatus(tr("Every circular edge in this view already has a centre mark."));
      return;
    }
    this.browserFocus = 'symbols';
    this.update((doc) => {
      doc.centerlines = [...(doc.centerlines ?? []), ...added];
    }, tr("Centre mark pattern"));
    this.app.setStatus(tr("Centre marks added to {0} circular edges.", [String(added.length)]));
  }

  /** Fusion Hole Table: tabulate every circular edge of the active view. */
  insertHoleTable() {
    const d = this.doc;
    if (!d) return;
    const view = (this.selected ? d.views.find((v) => v.id === this.selected) : null) ?? d.views.find((v) => v.visible !== false && v.kind !== 'detail');
    if (!view) {
      this.app.setStatus(tr("Add a view before inserting a hole table."));
      return;
    }
    const circles = this.projectedCircles(view);
    const seen = new Map<string, { x: number; y: number; r: number }>();
    for (const c of circles) {
      const key = `${c.x.toFixed(2)},${c.y.toFixed(2)},${c.r.toFixed(2)}`;
      if (!seen.has(key)) seen.set(key, c);
    }
    const list = [...seen.values()].sort((a, b) => (b.y - a.y) || (a.x - b.x));
    const info = this.info();
    const rows = list.slice(0, 40).map((c, i) => ({
      tag: `A${i + 1}`,
      size: `Ø${info.formatLength(c.r * 2)}`,
      x: info.formatLength(c.x),
      y: info.formatLength(-c.y),
    }));
    const { h } = sheetDims(d);
    const tableH = 12 + Math.max(1, rows.length) * 5.2;
    const tables = d.holeTables ?? [];
    let n = tables.length + 1;
    const used = new Set(tables.map((q) => q.id));
    while (used.has(`ht${n}`)) n++;
    this.update((doc) => {
      doc.holeTables = [...(doc.holeTables ?? []), { id: `ht${n}`, x: 18, y: Math.max(18, h - tableH - 18), rows }];
    }, tr("Insert hole table"));
    this.app.setStatus(rows.length
      ? tr("Hole table inserted with {0} holes from {1}.", [String(rows.length), view.id])
      : tr("No circular edges were found in this view; an empty table was inserted."));
  }

  /** Exports the sheet's annotation data as a CSV table. */
  async exportCsv() {
    if (!(await this.projected())) return;
    const d = this.doc;
    if (!d) return;
    const cell = (value: unknown) => {
      const text = String(value ?? '');
      return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const rows: (string | number)[][] = [
      ['Sheet', d.sheet, 'Scale', d.scale, 'Title', d.title],
      ['Type', 'View', 'Id', 'Value / Text', 'X', 'Y', 'Offset'],
      ...(d.views ?? []).map((v) => ['View', v.kind, v.id, v.label ?? '', v.x, v.y, v.scale ?? '']),
      ...(d.dimensions ?? []).map((x) => ['Dimension', x.view, x.id, x.text ?? x.kind ?? 'aligned', x.a[0], x.a[1], x.offset]),
      ...(d.centerlines ?? []).map((x) => ['Centreline', x.view, x.id, x.kind ?? 'line', x.a[0], x.a[1], '']),
      ...(d.roughness ?? []).map((x) => ['Surface finish', x.view, x.id, `${x.parameter} ${x.value}`, x.p[0], x.p[1], x.offset]),
      ...(d.datums ?? []).map((x) => ['Datum', x.view, x.id, x.label, x.p[0], x.p[1], x.offset]),
      ...(d.featureFrames ?? []).map((x) => ['Feature control frame', x.view, x.id, String(x.tolerance), x.p[0], x.p[1], x.offset]),
      ...(d.callouts ?? []).map((x) => ['Callout', x.view, x.id, x.text, x.p[0], x.p[1], '']),
    ];
    const csv = rows.map((row) => row.map(cell).join(',')).join('\r\n');
    download(csv, `${safeName(this.app.store.doc.name)}-annotations.csv`, 'text/csv');
  }

  /** Spreads each view's dimensions outward in even rows so their values stop overlapping. */
  tidyDimensions() {
    const d = this.doc;
    if (!d?.dimensions?.length) {
      this.app.setStatus(tr("Add dimensions before tidying them."));
      return;
    }
    const rows = new Map<string, number>();
    this.update((doc) => {
      for (const dim of doc.dimensions ?? []) {
        const kind = dim.kind ?? 'aligned';
        const key = `${dim.view}:${kind}`;
        const row = rows.get(key) ?? 0;
        rows.set(key, row + 1);
        if (kind === 'angular') { dim.offset = 10 + row * 6; continue; }
        const sign = dim.offset < 0 ? -1 : 1;
        // Linear dimensions step outwards by one text row; radial leaders by a shorter pitch.
        dim.offset = sign * (kind === 'diameter' || kind === 'radius' ? 9 + row * 6 : 9 + row * 8);
      }
    }, tr("Tidy dimensions"));
    this.app.setStatus(tr("Dimensions tidied. Drag the line again to fine-tune it."));
  }

  /** Shows or hides the assembly parts list without dropping its rows. */
  toggleBom() {
    const d = this.doc;
    if (!d) return;
    const shown = d.showBom !== false;
    this.update((doc) => { doc.showBom = !shown; }, tr("Parts list"));
    this.app.setStatus(shown ? tr("Parts list hidden.") : tr("Parts list shown."));
  }

  /** Shows or hides the title block without dropping its fields. */
  toggleTitleBlock() {
    const d = this.doc;
    if (!d) return;
    const shown = d.showTitleBlock !== false;
    this.update((doc) => { doc.showTitleBlock = !shown; }, tr("Title block"));
    this.app.setStatus(shown ? tr("Title block hidden.") : tr("Title block shown."));
  }

  /** Inserts or removes the change table that stands apart from the title block. */
  toggleRevisionTable() {
    const d = this.doc;
    if (!d) return;
    const shown = d.showRevisionTable === true;
    this.update((doc) => { doc.showRevisionTable = !shown; }, tr("Change table"));
    this.app.setStatus(shown ? tr("Change table removed.") : tr("Change table inserted."));
  }

  /** Third click of a linear dimension: converts the click to the line offset. */
  private placePendingDimension(x: number, y: number) {
    const pending = this.dimPending;
    const d = this.doc;
    if (!pending || !d) return;
    const view = d.views.find((q) => q.id === pending.view);
    const pr = view ? this.cache.get(view.id)?.result : null;
    if (!view || !pr?.bounds) { this.dimPending = null; this.app.setStatus(tr("This view has not been projected yet.")); return; }
    const s = this.effectiveScale(view);
    const [bx0, by0, bx1, by1] = pr.bounds;
    const p1: [number, number] = [view.x + (pending.a[0] - (bx0 + bx1) / 2) * s, view.y + (pending.a[1] - (by0 + by1) / 2) * s];
    const p2: [number, number] = [view.x + (pending.b[0] - (bx0 + bx1) / 2) * s, view.y + (pending.b[1] - (by0 + by1) / 2) * s];
    // `x`/`y` are sheet millimetres; the click is already the desired line.
    let offset = 0;
    if (this.dimMode === 'horizontal') offset = y - Math.max(p1[1], p2[1]);
    else if (this.dimMode === 'vertical') offset = Math.min(p1[0], p2[0]) - x;
    else {
      const ux = p2[0] - p1[0], uy = p2[1] - p1[1];
      const len = Math.hypot(ux, uy);
      if (len > 1e-6) offset = ((x - (p1[0] + p2[0]) / 2) * -uy + (y - (p1[1] + p2[1]) / 2) * ux) / len;
    }
    this.dimPending = null;
    this.addDimension(pending.view, pending.a, pending.b, offset, pending.anchors);
    this.app.setStatus(tr("Dimension added. Pick two more points, or press Esc to finish."));
  }

  /** Starts or ends the tolerance callout tool. */
  toggleCalloutTool() {
    this.calloutTool = !this.calloutTool;
    this.stopNoteTools();
    this.dimTool = false;
    this.roughnessTool = false;
    this.datumTool = false;
    this.frameTool = false;
    this.annotationPending = null;
    this.projectedParent = null;
    this.dimFirst = null;
    this.dimCircle = null;
    this.dimPending = null;
    this.centerTool = null;
    this.centerFirst = null;
    this.pendingView = null;
    this.detailPick = null;
    this.el.style.cursor = this.calloutTool ? 'crosshair' : '';
    this.app.setStatus(this.calloutTool
      ? tr("Callout: click the feature, then click to place the frame (Esc to finish).")
      : this.defaultDrawingStatus());
    this.hoverHit = null;
    this.drawHints();
    this.el.focus({ preventScroll: true });
  }

  private get calloutActive() {
    return this.calloutTool;
  }

  /** Snap the feature point, then let the next click set the leader end. */
  private startAnnotation(kind: 'callout' | 'roughness' | 'datum' | 'frame' | 'weld', x: number, y: number): boolean {
    const d = this.doc;
    if (!d) return false;
    const hit = this.annotationHitAt(x, y);
    if (!hit?.p) {
      this.app.setStatus(tr("Pick a point on the projected geometry."));
      return false;
    }
    const p: [number, number] = [...hit.p] as [number, number];
    this.hoverHit = hit;
    this.hoverAt = [x, y];
    this.annotationPending = {
      kind, view: hit.view, p,
      end: this.defaultAnnotationEnd(kind, p, hit.view),
      label: kind === 'datum' ? this.nextDatumLabel() : undefined,
      text: kind === 'callout' ? tr("Position 0.2 A") : undefined,
    };
    this.app.setStatus(tr("Feature picked. Move the pointer and click again to place the annotation."));
    this.drawHints();
    return true;
  }

  /** Second click: saves the symbol at the picked leader end. */
  private finishAnnotation(x: number, y: number) {
    const pending = this.annotationPending;
    const d = this.doc;
    if (!pending || !d) return;
    const view = d.views.find((v) => v.id === pending.view);
    if (!view) { this.annotationPending = null; return; }
    const local = this.viewLocal(view, x, y) ?? pending.end;
    let end = local;
    if (Math.hypot(local[0] - pending.p[0], local[1] - pending.p[1]) < 3) end = pending.end;
    const offset = Math.hypot(end[0] - pending.p[0], end[1] - pending.p[1]) * (end[1] <= pending.p[1] ? 1 : -1);
    this.browserFocus = 'symbols';
    this.annotationPending = null;
    // A newly placed symbol starts unselected: the Symbols panel lists it with
    // its own Edit button, and any earlier datum or note stops owning the panel.
    this.selectedStandardDim = null;
    this.selectedDimension = null;
    this.selectedRoughness = null;
    this.selectedDatum = null;
    this.selectedFrame = null;
    this.clearNoteSelection(false);
    if (pending.kind === 'callout') {
      const existing = d.callouts ?? [];
      let n = existing.length + 1;
      const used = new Set(existing.map((q) => q.id));
      while (used.has(`note${n}`)) n++;
      this.update((doc) => {
        doc.callouts = [...(doc.callouts ?? []), {
          id: `note${n}`, view: pending.view, p: pending.p, end, text: pending.text ?? tr("Position 0.2 A"),
        }];
      }, tr("Add callout"));
      this.app.setStatus(tr("Callout added. Edit its text in the panel."));
    } else if (pending.kind === 'roughness') {
      const existing = d.roughness ?? [];
      let n = existing.length + 1;
      const used = new Set(existing.map((q) => q.id));
      while (used.has(`rough${n}`)) n++;
      this.update((doc) => {
        doc.roughness = [...(doc.roughness ?? []), {
          id: `rough${n}`, view: pending.view, p: pending.p, end, offset,
          symbol: this.roughSymbol, parameter: this.roughParameter, value: this.roughValue,
        }];
      }, tr("Add surface roughness"));
      this.app.setStatus(tr("Surface roughness added. Edit its value in the panel."));
    } else if (pending.kind === 'datum') {
      const existing = d.datums ?? [];
      let n = existing.length + 1;
      const used = new Set(existing.map((q) => q.id));
      while (used.has(`datum${n}`)) n++;
      const label = pending.label ?? this.nextDatumLabel();
      this.update((doc) => {
        doc.datums = [...(doc.datums ?? []), {
          id: `datum${n}`, view: pending.view, p: pending.p, end, offset, label,
        }];
      }, tr("Add datum"));
      this.app.setStatus(tr("Datum added. Edit its letter in the panel."));
    } else if (pending.kind === 'weld') {
      const existing = d.welds ?? [];
      let n = existing.length + 1;
      const used = new Set(existing.map((q) => q.id));
      while (used.has(`weld${n}`)) n++;
      this.update((doc) => {
        doc.welds = [...(doc.welds ?? []), {
          id: `weld${n}`, view: pending.view, p: pending.p, end, offset,
          type: 'fillet', size: 5,
        }];
      }, tr("Add weld symbol"));
      this.app.setStatus(tr("Weld symbol added. Edit its size in the panel."));
    } else {
      const existing = d.featureFrames ?? [];
      let n = existing.length + 1;
      const used = new Set(existing.map((q) => q.id));
      while (used.has(`frame${n}`)) n++;
      this.update((doc) => {
        doc.featureFrames = [...(doc.featureFrames ?? []), {
          id: `frame${n}`, view: pending.view, p: pending.p, end, offset,
          symbol: 'position', tolerance: 0.2, diameter: true, datum: 'A',
        }];
      }, tr("Add feature control frame"));
      this.app.setStatus(tr("Feature control frame added. Edit it in the panel."));
    }
    this.hoverAt = null;
    this.hoverHit = null;
    this.drawHints();
  }

  /** Adds a tolerance frame whose leader points at the picked projected vertex. */
  private pickCalloutPoint(x: number, y: number) {
    this.startAnnotation('callout', x, y);
  }

  /** Starts or ends the surface-roughness symbol tool. */
  toggleRoughnessTool() {
    this.roughnessTool = !this.roughnessTool;
    this.stopNoteTools();
    this.dimTool = false;
    this.calloutTool = false;
    this.datumTool = false;
    this.frameTool = false;
    this.annotationPending = null;
    this.projectedParent = null;
    this.dimFirst = null;
    this.dimCircle = null;
    this.dimPending = null;
    this.centerTool = null;
    this.centerFirst = null;
    this.pendingView = null;
    this.detailPick = null;
    this.el.style.cursor = this.roughnessTool ? 'crosshair' : '';
    this.app.setStatus(this.roughnessTool
      ? tr("Surface roughness: click the feature, then click to place the symbol (Esc to finish).")
      : this.defaultDrawingStatus());
    this.hoverHit = null;
    this.drawHints();
    this.el.focus({ preventScroll: true });
    this.syncPanel();
  }

  private get roughnessActive() {
    return this.roughnessTool;
  }

  /** Adds a GB/T 131 symbol whose leader points at the picked projected edge. */
  private pickRoughnessPoint(x: number, y: number) {
    this.startAnnotation('roughness', x, y);
  }

  /** Starts or ends the datum feature-symbol tool. */
  toggleDatumTool() {
    this.datumTool = !this.datumTool;
    this.stopNoteTools();
    this.dimTool = false;
    this.calloutTool = false;
    this.roughnessTool = false;
    this.frameTool = false;
    this.annotationPending = null;
    this.projectedParent = null;
    this.dimFirst = null;
    this.dimCircle = null;
    this.dimPending = null;
    this.centerTool = null;
    this.centerFirst = null;
    this.pendingView = null;
    this.detailPick = null;
    this.el.style.cursor = this.datumTool ? 'crosshair' : '';
    this.app.setStatus(this.datumTool
      ? tr("Datum: click the feature, then click to place the symbol (Esc to finish).")
      : this.defaultDrawingStatus());
    this.hoverHit = null;
    this.drawHints();
    this.el.focus({ preventScroll: true });
  }

  private get datumActive() {
    return this.datumTool;
  }

  /** The first unused datum letter, used by both the preview and the placed symbol. */
  private nextDatumLabel(): string {
    const letters = new Set((this.doc?.datums ?? []).map((q) => q.label));
    for (let code = 65; code <= 90; code++) {
      const label = String.fromCharCode(code);
      if (!letters.has(label)) return label;
    }
    let i = 1;
    while (letters.has(`A${i}`)) i++;
    return `A${i}`;
  }

  /** Adds a datum triangle and lettered box led from the picked edge. */
  private pickDatumPoint(x: number, y: number) {
    this.startAnnotation('datum', x, y);
  }

  /** Starts or ends the feature-control-frame tool. */
  toggleFrameTool() {
    this.frameTool = !this.frameTool;
    this.stopNoteTools();
    this.dimTool = false;
    this.calloutTool = false;
    this.roughnessTool = false;
    this.datumTool = false;
    this.annotationPending = null;
    this.dimFirst = null;
    this.dimCircle = null;
    this.dimPending = null;
    this.centerTool = null;
    this.centerFirst = null;
    this.pendingView = null;
    this.detailPick = null;
    this.el.style.cursor = this.frameTool ? 'crosshair' : '';
    this.app.setStatus(this.frameTool
      ? tr("Feature control frame: click the feature, then click to place the frame (Esc to finish).")
      : this.defaultDrawingStatus());
    this.hoverHit = null;
    this.drawHints();
    this.el.focus({ preventScroll: true });
  }

  private get frameActive() {
    return this.frameTool;
  }

  /** Adds a geometric-tolerance frame led from the picked edge. */
  private pickFramePoint(x: number, y: number) {
    this.startAnnotation('frame', x, y);
  }

  /** Starts or ends the weld-symbol tool. */
  toggleWeldTool() {
    this.weldTool = !this.weldTool;
    this.dimTool = false;
    this.calloutTool = false;
    this.roughnessTool = false;
    this.datumTool = false;
    this.frameTool = false;
    this.textTool = null;
    this.revisionTool = false;
    this.annotationPending = null;
    this.dimFirst = null;
    this.dimCircle = null;
    this.dimPending = null;
    this.centerTool = null;
    this.centerFirst = null;
    this.pendingView = null;
    this.detailPick = null;
    this.el.style.cursor = this.weldTool ? 'crosshair' : '';
    this.app.setStatus(this.weldTool
      ? tr("Weld symbol: click the welded edge, then click to place the symbol (Esc to finish).")
      : this.defaultDrawingStatus());
    this.hoverHit = null;
    this.drawHints();
    this.el.focus({ preventScroll: true });
  }

  private get weldActive() {
    return this.weldTool;
  }

  /** Adds a weld symbol led from the picked edge. */
  private pickWeldPoint(x: number, y: number) {
    this.startAnnotation('weld', x, y);
  }

  /** Starts or ends a centreline tool. */
  toggleCenterTool(kind: 'line' | 'mark' | 'symmetry' | 'circular') {
    this.stopNoteTools();
    if (this.centerTool === kind) {
      this.centerTool = null;
      this.centerFirst = null;
      this.centerSecond = null;
      this.annotationPending = null;
      this.projectedParent = null;
      this.el.style.cursor = '';
      this.hoverHit = null;
      this.drawHints();
      this.app.setStatus(this.defaultDrawingStatus());
      this.syncPanel();
      return;
    }
    this.centerTool = kind;
    this.centerFirst = null;
    this.centerSecond = null;
    this.annotationPending = null;
    this.projectedParent = null;
    this.dimTool = false;
    this.calloutTool = false;
    this.roughnessTool = false;
    this.datumTool = false;
    this.frameTool = false;
    this.dimFirst = null;
    this.dimCircle = null;
    this.dimPending = null;
    this.pendingView = null;
    this.detailPick = null;
    this.el.style.cursor = 'crosshair';
    this.app.setStatus(kind === 'mark'
      ? tr("Centre mark: click a circular edge (Esc to finish).")
      : kind === 'circular'
        ? tr("Circular centreline: click a circular edge (Esc to finish).")
        : kind === 'symmetry'
          ? tr("Symmetry centreline: click two points on one edge, then a point on the parallel edge.")
          : tr("Centreline: click two points on the geometry (Esc to finish)."));
    this.hoverHit = null;
    this.drawHints();
    this.el.focus({ preventScroll: true });
    this.syncPanel();
  }

  private get centerActive() {
    return this.centerTool != null;
  }

  /** Picks a circle for a centre mark, or two points for a centreline. */
  /** Fusion Edge Extension: pick an edge end, then click where the extension stops. */
  toggleEdgeExtension() {
    if (this.extensionTool) {
      this.extensionTool = false;
      this.extensionFirst = null;
      this.el.style.cursor = '';
      this.app.setStatus(this.defaultDrawingStatus());
      return;
    }
    this.extensionTool = true;
    this.extensionFirst = null;
    this.stopNoteTools();
    this.dimTool = false;
    this.centerTool = null;
    this.centerFirst = null;
    this.matchTool = false;
    this.matchSource = null;
    this.projectedParent = null;
    this.pendingView = null;
    this.detailPick = null;
    this.el.style.cursor = 'crosshair';
    this.app.setStatus(tr("Edge Extension: click the edge whose end should continue."));
    this.el.focus({ preventScroll: true });
  }

  /** Fusion Curve Min Max: measure the nearest (or farthest, with Shift) gap between two curves. */
  toggleCurveMinMax() {
    if (this.curveTool) {
      this.curveTool = false;
      this.curveFirst = null;
      this.el.style.cursor = '';
      this.app.setStatus(this.defaultDrawingStatus());
      this.syncPanel();
      return;
    }
    this.curveTool = true;
    this.curveFirst = null;
    this.dimTool = false;
    this.matchTool = false;
    this.matchSource = null;
    this.imagePending = null;
    this.el.style.cursor = 'crosshair';
    this.app.setStatus(tr("Curve Min Max: click the first curve or hole (Shift for the farthest gap)."));
    this.el.focus({ preventScroll: true });
    this.syncPanel();
  }

  private pickCurvePoint(x: number, y: number, farthest: boolean) {
    const d = this.doc;
    if (!d) return;
    const view = this.viewAt(x, y) ? d.views.find((q) => q.id === this.viewAt(x, y)) : null;
    if (!view) { this.app.setStatus(tr("Pick a curve inside a view.")); return; }
    const pr = this.cache.get(view.id)?.result;
    if (!pr?.bounds) { this.app.setStatus(tr("This view has not been projected yet.")); return; }
    const local = this.localAt(view, x, y)!;
    const s = this.effectiveScale(view);
    const circles = this.projectedCircles(view);
    const circle = circles
      .map((c) => ({ c, d: Math.abs(Math.hypot(local[0] - c.x, local[1] - c.y) - c.r) }))
      .filter((q) => q.d * s * this.zoom <= 6)
      .sort((a, b) => a.d - b.d)[0];
    let picked: { a: [number, number]; b: [number, number]; c?: [number, number]; r?: number };
    if (circle) picked = { a: [circle.c.x, circle.c.y], b: [circle.c.x, circle.c.y], c: [circle.c.x, circle.c.y], r: circle.c.r };
    else {
      const edge = projectionEdgeNearest(pr, local);
      if (!edge || edge.d * s * this.zoom > 6) { this.app.setStatus(tr("Pick a curve or a hole.")); return; }
      picked = { a: edge.a, b: edge.b };
    }
    if (!this.curveFirst) {
      this.curveFirst = { view: view.id, ...picked };
      this.app.setStatus(tr("Curve Min Max: click the second curve or hole."));
      return;
    }
    if (this.curveFirst.view !== view.id) { this.app.setStatus(tr("Both curves must be in the same view.")); return; }
    const first = this.curveFirst;
    const sample = (f: typeof picked | typeof first): [number, number][] => {
      if (f.c && f.r != null) {
        const pts: [number, number][] = [];
        for (let i = 0; i < 16; i++) {
          const t = (i / 16) * Math.PI * 2;
          pts.push([f.c[0] + Math.cos(t) * f.r, f.c[1] + Math.sin(t) * f.r]);
        }
        return pts;
      }
      return [f.a, f.b];
    };
    let best: [number, number, number, number] | null = null;
    let bestD = farthest ? -Infinity : Infinity;
    for (const p of sample(first)) for (const q of sample(picked)) {
      const dist = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (farthest ? dist > bestD : dist < bestD) { bestD = dist; best = [p[0], p[1], q[0], q[1]]; }
    }
    if (!best) { this.app.setStatus(tr("Those two selections cannot be measured.")); return; }
    const length = Math.hypot(best[2] - best[0], best[3] - best[1]);
    if (length < 0.5) { this.app.setStatus(tr("The two curves are touching at that point.")); return; }
    const existing = d.dimensions ?? [];
    let n = existing.length + 1;
    const used = new Set(existing.map((q) => q.id));
    while (used.has(`dim${n}`)) n++;
    this.update((doc) => {
      doc.dimensions = [...(doc.dimensions ?? []), {
        id: `dim${n}`, view: view.id, a: [best![0], best![1]], b: [best![2], best![3]], offset: 9, kind: 'aligned',
      }];
    }, tr("Curve Min Max"));
    this.curveFirst = null;
    this.el.style.cursor = 'crosshair';
    this.app.setStatus(farthest
      ? tr("Farthest gap dimension added. Click the first curve for another, or Esc.")
      : tr("Nearest gap dimension added. Click the first curve for another, or Esc."));
  }

  private pickExtensionPoint(x: number, y: number) {
    const d = this.doc;
    if (!d) return;
    const active = this.extensionFirst;
    let view: DrawingView | undefined;
    if (active) {
      // The new end intentionally lies outside the view frame, so don't require a view hit.
      view = d.views.find((q) => q.id === active.view);
    } else {
      const id = this.viewAt(x, y);
      if (!id) { this.app.setStatus(tr("Pick a point inside a view.")); return; }
      view = d.views.find((q) => q.id === id);
    }
    if (!view) { this.app.setStatus(tr("Pick a point inside a view.")); return; }
    const pr = this.cache.get(view.id)?.result;
    if (!pr?.bounds) { this.app.setStatus(tr("This view has not been projected yet.")); return; }
    const local: [number, number] = this.localAt(view, x, y)!;
    if (!this.extensionFirst) {
      const s = this.effectiveScale(view);
      const edge = projectionEdgeNearest(pr, local);
      if (!edge || edge.d * s * this.zoom > 6) { this.app.setStatus(tr("Pick a projected edge.")); return; }
      const da = Math.hypot(edge.hit[0] - edge.a[0], edge.hit[1] - edge.a[1]);
      const db = Math.hypot(edge.hit[0] - edge.b[0], edge.hit[1] - edge.b[1]);
      const from = da <= db ? edge.b : edge.a;
      const end: [number, number] = [...(da <= db ? edge.a : edge.b)] as [number, number];
      const len = Math.hypot(end[0] - from[0], end[1] - from[1]);
      if (len < 1e-6) { this.app.setStatus(tr("Pick a longer edge.")); return; }
      this.extensionFirst = { view: view.id, p: end, dir: [(end[0] - from[0]) / len, (end[1] - from[1]) / len] };
      this.app.setStatus(tr("Edge Extension: click where the line should end."));
      this.drawHints();
      return;
    }
    const f = this.extensionFirst;
    const t = (local[0] - f.p[0]) * f.dir[0] + (local[1] - f.p[1]) * f.dir[1];
    if (t * this.effectiveScale(view) < 1) { this.app.setStatus(tr("Click past the edge end to extend it.")); return; }
    const end: [number, number] = [f.p[0] + f.dir[0] * t, f.p[1] + f.dir[1] * t];
    const existing = d.extensions ?? [];
    let n = existing.length + 1;
    const used = new Set(existing.map((q) => q.id));
    while (used.has(`ext${n}`)) n++;
    this.update((doc) => {
      doc.extensions = [...(doc.extensions ?? []), { id: `ext${n}`, view: view!.id, a: [...f.p] as [number, number], b: end }];
    }, tr("Add edge extension"));
    this.extensionFirst = null;
    this.app.setStatus(tr("Edge extension added. Click another edge, or press Esc."));
  }

  /** Fusion Insert Image: choose a picture, then click where it should sit. */
  insertImage() {
    const input = h('input', { type: 'file', accept: 'image/*' }) as HTMLInputElement;
    input.style.display = 'none';
    document.body.append(input);
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const max = 1600;
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const pxW = Math.max(1, Math.round(img.width * k));
        const pxH = Math.max(1, Math.round(img.height * k));
        const canvas = document.createElement('canvas');
        canvas.width = pxW; canvas.height = pxH;
        canvas.getContext('2d')!.drawImage(img, 0, 0, pxW, pxH);
        URL.revokeObjectURL(url);
        this.imagePending = { href: canvas.toDataURL('image/jpeg', 0.88), pxW, pxH };
        this.el.style.cursor = 'crosshair';
        this.app.setStatus(tr("Insert Image: click on the sheet where the picture should sit (Esc to cancel)."));
        this.el.focus({ preventScroll: true });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        this.app.setStatus(tr("That file is not a picture this drawing can place."), true);
      };
      img.src = url;
    });
    input.click();
  }

  private pickImagePoint(x: number, y: number) {
    const pending = this.imagePending;
    const d = this.doc;
    if (!pending || !d) return;
    const w = Math.min(80, this.sheetW / 3);
    const h = w * pending.pxH / pending.pxW;
    const px = Math.max(5, Math.min(this.sheetW - w - 5, x - w / 2));
    const py = Math.max(5, Math.min(this.sheetH - h - 5, y - h / 2));
    const existing = d.images ?? [];
    let n = existing.length + 1;
    const used = new Set(existing.map((q) => q.id));
    while (used.has(`img${n}`)) n++;
    this.update((doc) => {
      doc.images = [...(doc.images ?? []), { id: `img${n}`, href: pending.href, x: px, y: py, w, h, pxW: pending.pxW, pxH: pending.pxH }];
    }, tr("Insert image"));
    this.imagePending = null;
    this.el.style.cursor = '';
    this.app.setStatus(tr("Image placed on the sheet."));
  }

  private pickCenterPoint(x: number, y: number) {
    const d = this.doc;
    const id = d ? this.viewAt(x, y) : null;
    if (!d || !id) { this.app.setStatus(tr("Pick a point inside a view.")); return; }
    const view = d.views.find((q) => q.id === id)!;
    const pr = this.cache.get(id)?.result;
    if (!pr?.bounds) { this.app.setStatus(tr("This view has not been projected yet.")); return; }
    const s = this.effectiveScale(view);
    const local: [number, number] = this.localAt(view, x, y)!;
    if (this.centerTool === 'mark' || this.centerTool === 'circular') {
      let hit: { x: number; y: number; r: number } | null = null;
      let hitD = Infinity;
      for (const c of this.projectedCircles(view)) {
        const dd = Math.abs(Math.hypot(local[0] - c.x, local[1] - c.y) - c.r) * s;
        if (dd < hitD) { hitD = dd; hit = c; }
      }
      if (!hit || hitD > 8) { this.app.setStatus(tr("Pick a circular edge of the view.")); return; }
      this.addCenterline(id, [hit.x, hit.y], [hit.x + hit.r, hit.y], this.centerTool);
      this.app.setStatus(this.centerTool === 'circular'
        ? tr("Circular centreline added. Pick another circle, or press Esc to finish.")
        : tr("Centre mark added. Pick another circle, or press Esc to finish."));
      return;
    }
    const best = projectionNearest(pr, local);
    if (!best || Math.hypot((best[0] - local[0]) * s, (best[1] - local[1]) * s) > 7) {
      this.app.setStatus(tr("Pick a point on the projected geometry."));
      return;
    }
    if (!this.centerFirst) {
      this.centerFirst = { view: id, p: best as [number, number] };
      this.app.setStatus(this.centerTool === 'symmetry' ? tr("Pick the second point on the same edge.") : tr("Pick a point on the opposite parallel edge."));
      return;
    }
    if (this.centerFirst.view !== id) {
      this.centerFirst = { view: id, p: best as [number, number] };
      this.centerSecond = null;
      this.app.setStatus(tr("Pick the second point in the same view."));
      return;
    }
    if (this.centerTool === 'symmetry') {
      if (!this.centerSecond) {
        if (Math.hypot(best[0] - this.centerFirst.p[0], best[1] - this.centerFirst.p[1]) * s < 2) {
          this.app.setStatus(tr("Pick two different points."));
          return;
        }
        this.centerSecond = { view: id, p: best as [number, number] };
        this.app.setStatus(tr("Pick a point on the parallel opposite edge."));
        return;
      }
      const a = this.centerFirst.p;
      const b = this.centerSecond.p;
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) { this.centerFirst = null; this.centerSecond = null; return; }
      const nx = -dy / len, ny = dx / len;
      const gap = (best[0] - a[0]) * nx + (best[1] - a[1]) * ny;
      if (Math.abs(gap) * s < 2) {
        this.app.setStatus(tr("Pick the opposite edge, clear of the first one."));
        return;
      }
      this.addCenterline(id,
        [a[0] + nx * gap / 2, a[1] + ny * gap / 2],
        [b[0] + nx * gap / 2, b[1] + ny * gap / 2], 'symmetry');
      this.centerFirst = null;
      this.centerSecond = null;
      this.app.setStatus(tr("Symmetry centreline added. Pick two more points, or press Esc to finish."));
      return;
    }
    const a = this.centerFirst.p;
    this.centerFirst = null;
    if (Math.hypot(best[0] - a[0], best[1] - a[1]) * s < 2) {
      this.app.setStatus(tr("Pick two different points."));
      return;
    }
    // Fusion's Center Line runs halfway between two parallel edges; when the
    // second point is not on a parallel edge, fall back to the two clicked points.
    const e1 = projectionEdgeNearest(pr, a);
    const e2 = projectionEdgeNearest(pr, best as [number, number]);
    if (e1 && e2 && Math.hypot(e1.b[0] - e1.a[0], e1.b[1] - e1.a[1]) > 1e-6 && Math.hypot(e2.b[0] - e2.a[0], e2.b[1] - e2.a[1]) > 1e-6) {
      const d1x = e1.b[0] - e1.a[0], d1y = e1.b[1] - e1.a[1];
      const d2x = e2.b[0] - e2.a[0], d2y = e2.b[1] - e2.a[1];
      const l1 = Math.hypot(d1x, d1y), l2 = Math.hypot(d2x, d2y);
      const parallel = Math.abs(d1x * d2y - d1y * d2x) / (l1 * l2) < 0.05;
      const ux = d1x / l1, uy = d1y / l1;
      const gap = -(best[0] - a[0]) * uy + (best[1] - a[1]) * ux;
      if (parallel && Math.abs(gap) * s >= 2) {
        const run = (best[0] - a[0]) * ux + (best[1] - a[1]) * uy;
        const nx = -uy, ny = ux;
        const end: [number, number] = [a[0] + ux * run + nx * gap / 2, a[1] + uy * run + ny * gap / 2];
        const start: [number, number] = [a[0] + nx * gap / 2, a[1] + ny * gap / 2];
        const ext = 3 / s;
        const lo: [number, number] = run >= 0 ? start : end;
        const hi: [number, number] = run >= 0 ? end : start;
        this.addCenterline(id,
          [lo[0] - ux * ext, lo[1] - uy * ext],
          [hi[0] + ux * ext, hi[1] + uy * ext], 'line');
        this.app.setStatus(tr("Centreline added between the two edges. Pick two more points, or press Esc to finish."));
        return;
      }
    }
    this.addCenterline(id, a, best as [number, number], 'line');
    this.app.setStatus(tr("Centreline added. Pick two more points, or press Esc to finish."));
  }

  private addCenterline(view: string, a: [number, number], b: [number, number], kind: 'line' | 'mark' | 'symmetry' | 'circular') {
    const existing = this.doc?.centerlines ?? [];
    let n = existing.length + 1;
    const used = new Set(existing.map((q) => q.id));
    while (used.has(`cl${n}`)) n++;
    this.update((doc) => {
      doc.centerlines = [...(doc.centerlines ?? []), { id: `cl${n}`, view, a, b, kind }];
    }, tr("Add centreline"));
  }



  private defaultDrawingStatus(): string {
    return tr("Drag a view to move it, or select one and use the arrow keys.");
  }

  /** Fits the sheet into the visible area. */
  fit() {
    const r = this.el.getBoundingClientRect();
    if (!r.width) return;
    // The document's sheet, which the views being projected may not have rendered yet.
    if (this.doc) ({ w: this.sheetW, h: this.sheetH } = sheetDims(this.doc));
    const m = 24;
    this.zoom = Math.min((r.width - 2 * m) / this.sheetW, (r.height - 2 * m) / this.sheetH);
    this.pan = { x: (r.width - this.sheetW * this.zoom) / 2, y: (r.height - this.sheetH * this.zoom) / 2 };
    this.applyTransform();
  }

  // ---------- interaction ----------

  private toSheet(clientX: number, clientY: number): [number, number] {
    const r = this.el.getBoundingClientRect();
    return [(clientX - r.left - this.pan.x) / this.zoom, (clientY - r.top - this.pan.y) / this.zoom];
  }

  private viewAt(x: number, y: number): string | null {
    for (const f of [...this.frames].reverse()) if (x >= f.x0 - 3 && x <= f.x1 + 3 && y >= f.y0 - 3 && y <= f.y1 + 3) return f.id;
    return null;
  }

  /** Standard views that must follow this one along their shared projection axes. */
  private viewAlignTargets(kind: DrawingViewKind) {
    const xKinds = new Set<DrawingViewKind>(['front', 'top', 'bottom']);
    const yKinds = new Set<DrawingViewKind>(['front', 'left', 'right', 'back']);
    if (!xKinds.has(kind) && !yKinds.has(kind)) return undefined;
    return this.doc?.views
      .filter((v) => (xKinds.has(v.kind) || yKinds.has(v.kind)) && !v.breakAlignment)
      .map((v) => ({ id: v.id, x: v.x, y: v.y, mx: xKinds.has(kind) && xKinds.has(v.kind), my: yKinds.has(kind) && yKinds.has(v.kind) }));
  }

  /** All views projected from this one, directly or through another base. */
  private dependentIds(id: string): string[] {
    const d = this.doc;
    if (!d) return [];
    const out = new Set<string>();
    let grew = true;
    while (grew) {
      grew = false;
      for (const v of d.views) {
        if (!out.has(v.id) && v.parent && (v.parent === id || out.has(v.parent))) {
          out.add(v.id);
          grew = true;
        }
      }
    }
    return [...out];
  }

  /** Lines the standard orthographic views back up on the front view. */
  alignStandardViews() {
    const d = this.doc;
    if (!d) return;
    const ref = d.views.find((v) => v.kind === 'front') ?? d.views.find((v) => ['top', 'bottom', 'left', 'right', 'back'].includes(v.kind));
    if (!ref) {
      this.app.setStatus(tr("Add a standard view before aligning views."));
      return;
    }
    this.update((doc) => {
      for (const v of doc.views) {
        if (v.breakAlignment) continue;
        if (v.kind === 'top' || v.kind === 'bottom') v.x = ref.x;
        if (v.kind === 'left' || v.kind === 'right' || v.kind === 'back') v.y = ref.y;
        if (v.kind === 'front') { v.x = ref.x; v.y = ref.y; }
      }
    }, tr("Align views"));
    this.app.setStatus(tr("Standard views aligned to the front view."));
  }

  /** The selected section's cutting line under the pointer, for dragging it on its source view. */
  private sectionCutAt(x: number, y: number): {
    id: string; axis?: 'x' | 'y'; scale: number; offset: number;
    nx?: number; ny?: number; qx?: number; qy?: number; at?: [number, number];
  } | null {
    const d = this.doc;
    const secView = d?.views.find((v) => v.id === this.selected && v.kind === 'section' && v.section?.source);
    if (!d || !secView?.section?.source) return null;
    const sec = secView.section;
    const src = d.views.find((v) => v.id === sec.source);
    const f = this.frames.find((q) => q.id === sec.source);
    if (!src || !f) return null;
    const s = src.scale ?? d.scale;
    if (sec.angle != null && sec.at) {
      const cx = src.x + sec.at[0] * s, cy = src.y - sec.at[1] * s;
      const rad = (sec.angle * Math.PI) / 180;
      const qx = sec.arrow?.[0] ?? -Math.sin(rad), qy = sec.arrow?.[1] ?? Math.cos(rad);
      const nx = qx, ny = -qy;
      if (Math.abs((x - cx) * nx + (y - cy) * ny) <= 3.5 && x >= f.x0 - 6 && x <= f.x1 + 6 && y >= f.y0 - 6 && y <= f.y1 + 6) {
        return { id: secView.id, scale: s, offset: sec.offset, nx, ny, qx, qy, at: sec.at };
      }
      return null;
    }
    if (sec.axis !== 'x' && sec.axis !== 'y') return null;
    if (sec.axis === 'x') {
      const lineX = src.x + sec.offset * s;
      if (Math.abs(x - lineX) <= 3.5 && y >= f.y0 - 6 && y <= f.y1 + 6) {
        return { id: secView.id, axis: 'x', scale: s, offset: sec.offset };
      }
    } else {
      const lineY = src.y - sec.offset * s;
      if (Math.abs(y - lineY) <= 3.5 && x >= f.x0 - 6 && x <= f.x1 + 6) {
        return { id: secView.id, axis: 'y', scale: s, offset: sec.offset };
      }
    }
    return null;
  }

  /** Rotates an arbitrary cutting line about the point it was drawn through. */
  setSectionLineAngle(id: string, degrees: number) {
    const d = this.doc;
    const b = this.app.bbox;
    const v = d?.views.find((q) => q.id === id && q.kind === 'section');
    const sec = v?.section;
    const src = sec?.source ? d?.views.find((q) => q.id === sec.source) : undefined;
    if (!d || !b || !v || !sec?.at || !src || !Number.isFinite(degrees)) return;
    const rad = (degrees * Math.PI) / 180;
    const ux = Math.cos(rad), uy = Math.sin(rad);
    const nx = uy, ny = -ux;
    const centre: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    const basis = viewBasis(src, centre);
    const line = normalize([
      basis.u[0] * ux + basis.up[0] * uy,
      basis.u[1] * ux + basis.up[1] * uy,
      basis.u[2] * ux + basis.up[2] * uy,
    ]);
    const normal = normalize([
      basis.u[0] * nx + basis.up[0] * ny,
      basis.u[1] * nx + basis.up[1] * ny,
      basis.u[2] * nx + basis.up[2] * ny,
    ]);
    const axis: SectionAxis = Math.abs(normal[0]) >= Math.abs(normal[1]) && Math.abs(normal[0]) >= Math.abs(normal[2])
      ? 'x' : Math.abs(normal[1]) >= Math.abs(normal[2]) ? 'y' : 'z';
    const offset = sec.at[0] * nx + sec.at[1] * ny;
    this.update((doc) => {
      const q = doc.views.find((r) => r.id === id);
      if (q?.section) {
        q.section.angle = degrees;
        q.section.arrow = [nx, ny];
        q.section.normal = normal;
        q.section.line = line;
        q.section.axis = axis;
        q.section.offset = offset;
      }
    }, tr("Section angle"));
  }

  private bind() {
    let drag: {
      kind: 'pan' | 'view' | 'section' | 'dimension' | 'note' | 'centerline'; sx: number; sy: number; ox: number; oy: number;
      id?: string; axis?: 'x' | 'y'; scale?: number; offset?: number; moved: boolean;
      centerlineEnd?: 'a' | 'b';
      noteKind?: 'text' | 'revision' | 'weld';
      nx?: number; ny?: number; qx?: number; qy?: number; at?: [number, number];
      dimKind?: string; ux?: number; uy?: number;
      align?: { id: string; x: number; y: number; mx: boolean; my: boolean }[];
      viewParent?: string; viewAxis?: 'x' | 'y'; followers?: { id: string; x: number; y: number }[];
    } | null = null;
    // Two fingers pinch to zoom and pan (touch screens have no wheel).
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: { d: number; sx: number; sy: number; zoom: number } | null = null;
    const pinchState = () => {
      const [a, b] = [...pointers.values()];
      const r = this.el.getBoundingClientRect();
      return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top };
    };
    this.el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size >= 2) {
        // A second finger ends any drag (closing its undo step) and starts a pinch.
        if ((drag?.kind === 'view' || drag?.kind === 'section') && drag.moved) this.app.store.endBatch();
        drag = null;
        if (pointers.size === 2) {
          const p = pinchState();
          pinch = { d: p.d, sx: (p.mx - this.pan.x) / this.zoom, sy: (p.my - this.pan.y) / this.zoom, zoom: this.zoom };
        }
        this.el.setPointerCapture(e.pointerId);
        return;
      }
      // The right button opens the context menu; it must not start a pan drag.
      if (e.button === 2) return;
      this.el.focus({ preventScroll: true });
      const [x, y] = this.toSheet(e.clientX, e.clientY);
      const now = performance.now();
      const doubleClick = !!this.lastDown && now - this.lastDown.t < 400
        && Math.hypot(e.clientX - this.lastDown.x, e.clientY - this.lastDown.y) < 7;
      this.lastDown = { t: now, x: e.clientX, y: e.clientY };
      if (e.button === 0 && doubleClick) {
        const dim = this.dimensionAt(x, y, 22);
        if (dim) { this.editPlacedDimension(dim, e.clientX, e.clientY); return; }
        const standard = this.standardDimensionAt(x, y, 22);
        if (standard) { this.editStandardDimension(standard.view, standard.axis, e.clientX, e.clientY); return; }
      }
      if (this.textTool && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickTextPoint(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.revisionTool && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.revisionStart = [x, y];
        this.revisionCurrent = [x, y];
        this.drawRevisionHint();
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.breakoutTool && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.breakoutView = this.viewAt(x, y) ?? this.breakoutView;
        if (!this.breakoutView) { this.app.setStatus(tr("Pick a region inside a projected view.")); return; }
        this.breakoutStart = [x, y];
        this.breakoutCurrent = [x, y];
        this.drawBreakoutHint();
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.sketchTool && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickSketchPoint(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.projectedParent && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.placeProjectedView(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.pendingView === 'detail' && this.detailCreate && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickDetailCreate(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.pendingView === 'section' && this.sectionCreate && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickSectionCreate(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.breakCreate && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickBreakCreate(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.pendingView && e.button === 0) {
        const kind = this.pendingView;
        this.pendingView = null;
        this.detailPick = null;
        this.el.style.cursor = '';
        this.el.setPointerCapture(e.pointerId);
        this.addView(kind, [x, y], kind === 'detail');
        this.syncPanel();
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.detailPick && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickDetailPoint(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.annotationPending && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.finishAnnotation(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.centerActive && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickCenterPoint(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.curveTool && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickCurvePoint(x, y, e.shiftKey);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.imagePending && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickImagePoint(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.extensionTool && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickExtensionPoint(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.matchTool && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickMatchDimension(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.dimActive && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickDimensionPoint(x, y);
        this.updateDimensionHover(e.clientX, e.clientY);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.calloutActive && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickCalloutPoint(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.roughnessActive && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickRoughnessPoint(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.datumActive && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickDatumPoint(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.frameActive && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickFramePoint(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (this.weldActive && e.button === 0) {
        this.el.setPointerCapture(e.pointerId);
        this.pickWeldPoint(x, y);
        this.el.focus({ preventScroll: true });
        return;
      }
      if (e.button === 0 && !this.dimActive) {
        const dim = this.dimensionAt(x, y);
        if (dim) {
          const view = this.doc!.views.find((v) => v.id === dim.view);
          const p1 = view ? this.sheetPoint(view, dim.a) : null;
          const p2 = view ? this.sheetPoint(view, dim.b) : null;
          let ux = 0, uy = 0;
          if (dim.lines) {
            const arc = this.angularArc(dim);
            if (arc) {
              const len = Math.hypot(x - arc.at[0], y - arc.at[1]) || 1;
              ux = (x - arc.at[0]) / len;
              uy = (y - arc.at[1]) / len;
            }
          } else if (p1 && p2) {
            const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
            if (len > 1e-6) {
              if (dim.kind === 'diameter' || dim.kind === 'radius') { ux = (p2[0] - p1[0]) / len; uy = (p2[1] - p1[1]) / len; }
              else { ux = -(p2[1] - p1[1]) / len; uy = (p2[0] - p1[0]) / len; }
            }
          }
          this.el.setPointerCapture(e.pointerId);
          this.selectedDimension = dim.id;
          this.selectedStandardDim = null;
          this.selectedRoughness = null;
          this.selectedDatum = null;
          this.selectedFrame = null;
          this.clearNoteSelection(false);
          this.browserFocus = 'dimensions';
          this.syncPanel();
          drag = {
            kind: 'dimension', sx: e.clientX, sy: e.clientY, ox: 0, oy: 0, id: dim.id, moved: false,
            offset: dim.offset, dimKind: dim.kind ?? 'aligned', ux, uy,
          };
          this.hoverDim = dim.id;
          this.el.style.cursor = 'move';
          this.drawHints();
          return;
        }
        const standard = this.standardDimensionAt(x, y);
        if (standard) {
          this.selectStandardDimension(standard.view, standard.axis);
          this.el.focus({ preventScroll: true });
          return;
        }
        const grip = this.centerlineEndpointAt(x, y);
        if (grip) {
          this.el.setPointerCapture(e.pointerId);
          drag = { kind: 'centerline', sx: e.clientX, sy: e.clientY, ox: 0, oy: 0, id: grip.id, centerlineEnd: grip.end, moved: false };
          this.el.style.cursor = 'move';
          return;
        }
        const centerline = this.centerlineAt(x, y);
        if (centerline) {
          this.el.setPointerCapture(e.pointerId);
          this.selectCenterline(centerline.id);
          this.el.focus({ preventScroll: true });
          return;
        }
      }
      const note = e.button === 0 && !this.dimActive ? this.noteAt(x, y) : null;
      if (note) {
        this.el.setPointerCapture(e.pointerId);
        this.selectNote(note.kind, note.id);
        let ox = x, oy = y;
        if (note.kind === 'weld') {
          const weld = this.doc!.welds?.find((q) => q.id === note.id);
          const view = weld ? this.doc!.views.find((v) => v.id === weld.view) : null;
          if (weld && view) {
            const at = this.sheetPoint(view, weld.p);
            const target = weld.end ? this.sheetPoint(view, weld.end) : null;
            if (at) {
              const dist = Math.max(8, Math.abs(weld.offset || 15));
              const sign = weld.offset < 0 ? -1 : 1;
              const end = target ?? [at[0] + sign * dist * 0.62, at[1] - sign * dist * 0.78] as [number, number];
              const local = this.viewLocal(view, end[0], end[1]);
              if (local) { ox = local[0]; oy = local[1]; }
            }
          }
        } else {
          const item = note.kind === 'text'
            ? (this.doc!.texts ?? []).find((q) => q.id === note.id)
            : (this.doc!.revisions ?? []).find((q) => q.id === note.id);
          if (item) { ox = item.x; oy = item.y; }
        }
        drag = { kind: 'note', sx: e.clientX, sy: e.clientY, ox, oy, id: note.id, noteKind: note.kind, moved: false };
        this.el.style.cursor = 'move';
        return;
      }
      const cut = e.button === 0 ? this.sectionCutAt(x, y) : null;
      if (cut) {
        this.el.setPointerCapture(e.pointerId);
        drag = {
          kind: 'section', sx: e.clientX, sy: e.clientY, ox: 0, oy: 0, id: cut.id,
          axis: cut.axis, scale: cut.scale, offset: cut.offset,
          nx: cut.nx, ny: cut.ny, qx: cut.qx, qy: cut.qy, at: cut.at, moved: false,
        };
        return;
      }
      const id = e.button === 0 ? this.viewAt(x, y) : null;
      this.el.setPointerCapture(e.pointerId);
      if (id) {
        const v = this.doc!.views.find((q) => q.id === id)!;
        this.clearNoteSelection(false);
        this.selectedDimension = null;
        this.selectedStandardDim = null;
        this.selectedRoughness = null;
        this.selectedDatum = null;
        this.selectedFrame = null;
        this.selected = id;
        this.browserFocus = `view:${id}`;
        this.drawSelection();
        this.syncPanel();
        drag = {
          kind: 'view', sx: e.clientX, sy: e.clientY, ox: v.x, oy: v.y, id, moved: false,
          viewParent: v.breakAlignment ? undefined : v.parent,
          viewAxis: v.breakAlignment ? undefined : (v.projection === 'left' || v.projection === 'right' ? 'x' : v.projection === 'top' || v.projection === 'bottom' ? 'y' : undefined),
          followers: this.dependentIds(v.id)
            .filter((fid) => {
              // A broken projected view and everything under it stays put.
              let q = this.doc!.views.find((r) => r.id === fid);
              let depth = 0;
              while (q && depth++ < 64) {
                if (q.breakAlignment) return false;
                q = q.parent ? this.doc!.views.find((r) => r.id === q!.parent) : undefined;
              }
              return q == null;
            })
            .map((fid) => {
              const q = this.doc!.views.find((r) => r.id === fid)!;
              return { id: fid, x: q.x, y: q.y };
            }),
          align: v.breakAlignment ? undefined : (this.doc?.alignViews === false ? undefined : this.viewAlignTargets(v.kind)),
        };
      } else {
        if (e.button === 0 && (this.selected || this.selectedText || this.selectedRevision || this.selectedWeld || this.selectedStandardDim)) {
          this.selected = null;
          this.selectedStandardDim = null;
          this.clearNoteSelection(false);
          if (this.browserFocus.startsWith('view:')) this.browserFocus = 'sheet';
          this.drawSelection();
          this.syncPanel();
        }
        drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: this.pan.x, oy: this.pan.y, moved: false };
        this.el.style.cursor = 'grabbing';
      }
    });
    this.el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const [x, y] = this.toSheet(e.clientX, e.clientY);
      this.openContextMenu(x, y, e.clientX, e.clientY);
    });
    this.el.addEventListener('dblclick', (e) => {
      if (this.dimEditor) return;
      const [x, y] = this.toSheet(e.clientX, e.clientY);
      const dim = this.dimensionAt(x, y, 22);
      if (dim) {
        this.editPlacedDimension(dim, e.clientX, e.clientY);
        return;
      }
      const standard = this.standardDimensionAt(x, y, 22);
      if (standard) {
        this.editStandardDimension(standard.view, standard.axis, e.clientX, e.clientY);
        return;
      }
      const viewId = this.viewAt(x, y);
      if (viewId) this.select(viewId);
    });
    this.el.addEventListener('pointermove', (e) => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch) {
        if (pointers.size < 2) return;
        // Keep the sheet point first under the fingers' midpoint under it.
        const p = pinchState();
        this.zoom = Math.max(0.1, Math.min(40, (pinch.zoom * p.d) / pinch.d));
        this.pan = { x: p.mx - pinch.sx * this.zoom, y: p.my - pinch.sy * this.zoom };
        this.applyTransform();
        return;
      }
      if (!drag && this.sketchTool) {
        this.hoverAt = this.toSheet(e.clientX, e.clientY);
        this.drawHints();
        return;
      }
      if (!drag && this.textTool) {
        this.hoverAt = this.toSheet(e.clientX, e.clientY);
        this.drawHints();
        return;
      }
      if (!drag && this.breakoutTool && this.breakoutStart) {
        this.breakoutCurrent = this.toSheet(e.clientX, e.clientY);
        this.drawBreakoutHint();
        return;
      }
      if (!drag && this.revisionTool) {
        this.revisionCurrent = this.toSheet(e.clientX, e.clientY);
        this.drawRevisionHint();
        return;
      }
      if (!drag && this.weldActive) { this.updateAnnotationHover(e.clientX, e.clientY); return; }
      if (!drag && this.projectedParent) { this.updateProjectedHover(e.clientX, e.clientY); return; }
      if (!drag && ((this.pendingView === 'detail' && this.detailCreate) || (this.pendingView === 'section' && this.sectionCreate) || this.breakCreate)) {
        this.hoverAt = this.toSheet(e.clientX, e.clientY);
        this.drawHints();
        return;
      }
      if (!drag && this.pendingView) {
        this.hoverAt = this.toSheet(e.clientX, e.clientY);
        this.drawHints();
        return;
      }
      if (!drag && this.dimActive) { this.updateDimensionHover(e.clientX, e.clientY); return; }
      if (!drag && this.annotationActive) { this.updateAnnotationHover(e.clientX, e.clientY); return; }
      if (!drag && !this.dimActive) { this.updateDimensionLineHover(e.clientX, e.clientY); return; }
      if (!drag) return;
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      if (!drag.moved && drag.kind === 'view') this.app.store.beginBatch('Move view', () => { drag = null; });
      if (!drag.moved && drag.kind === 'section') this.app.store.beginBatch(tr("Move cutting line"), () => { drag = null; });
      if (!drag.moved && drag.kind === 'dimension') this.app.store.beginBatch(tr("Move dimension line"), () => { drag = null; });
      if (!drag.moved && drag.kind === 'note') this.app.store.beginBatch(tr("Move annotation"), () => { drag = null; });
      if (!drag.moved && drag.kind === 'centerline') this.app.store.beginBatch(tr("Stretch centreline"), () => { drag = null; });
      drag.moved = true;
      if (drag.kind === 'pan') {
        this.pan = { x: drag.ox + dx, y: drag.oy + dy };
        this.applyTransform();
      } else if (drag.kind === 'dimension') {
        const px = dx / this.zoom, py = dy / this.zoom;
        let offset = drag.offset ?? 0;
        if (drag.dimKind === 'horizontal') offset += py;
        else if (drag.dimKind === 'vertical') offset -= px;
        else offset += px * (drag.ux ?? 0) + py * (drag.uy ?? 0);
        this.update((d) => {
          const dim = d.dimensions?.find((q) => q.id === drag!.id);
          if (dim) dim.offset = offset;
        }, tr("Move dimension line"));
      } else if (drag.kind === 'centerline') {
        const id = drag.id!;
        const end = drag.centerlineEnd!;
        const [sx, sy] = this.toSheet(e.clientX, e.clientY);
        this.update((d) => {
          const cl = d.centerlines?.find((q) => q.id === id);
          const view = cl ? d.views.find((v) => v.id === cl.view) : null;
          const local = cl && view ? this.localAt(view, sx, sy) : null;
          if (cl && local) cl[end] = local;
        }, tr("Stretch centreline"));
      } else if (drag.kind === 'note') {
        const px = dx / this.zoom, py = dy / this.zoom;
        const noteKind = drag.noteKind, id = drag.id!;
        const ox = drag.ox, oy = drag.oy;
        this.update((d) => {
          if (noteKind === 'text') {
            const note = d.texts?.find((q) => q.id === id);
            if (note) { note.x = ox + px; note.y = oy + py; }
          } else if (noteKind === 'revision') {
            const cloud = d.revisions?.find((q) => q.id === id);
            if (cloud) { cloud.x = ox + px; cloud.y = oy + py; }
          } else {
            const weld = d.welds?.find((q) => q.id === id);
            const view = weld ? d.views.find((v) => v.id === weld.view) : null;
            if (weld && view) {
              const s = this.effectiveScale(view);
              weld.end = [ox + px / s, oy + py / s];
              weld.offset = this.displayedLeaderOffset(weld.p, weld.end, weld.offset);
            }
          }
        }, tr("Move annotation"));
      } else if (drag.kind === 'section') {
        const id = drag.id!, s = drag.scale ?? 1;
        if (drag.at && drag.qx != null && drag.qy != null && drag.nx != null && drag.ny != null) {
          const delta = (dx / this.zoom * drag.nx + dy / this.zoom * drag.ny) / s;
          const at: [number, number] = [drag.at[0] + delta * drag.qx, drag.at[1] + delta * drag.qy];
          const offset = drag.offset! + delta;
          this.update((d) => {
            const q = d.views.find((r) => r.id === id);
            if (q?.section) { q.section.at = at; q.section.offset = offset; }
          }, tr("Move cutting line"));
          return;
        }
        const axis = drag.axis!;
        const offset = drag.offset! + (axis === 'x' ? dx / this.zoom / s : -dy / this.zoom / s);
        this.update((d) => {
          const q = d.views.find((r) => r.id === id);
          if (q?.section) q.section.offset = offset;
        }, tr("Move cutting line"));
      } else if (drag.kind === 'view' && (drag.viewParent || drag.followers?.length)) {
        const px = dx / this.zoom, py = dy / this.zoom;
        const parent = drag.viewParent ? this.doc?.views.find((q) => q.id === drag!.viewParent) : null;
        const nx = drag.ox + px, ny = drag.oy + py;
        // A projected view slides only along its projection axis.
        const x = parent && drag.viewAxis === 'y' ? parent.x : nx;
        const y = parent && drag.viewAxis === 'x' ? parent.y : ny;
        const mx = x - drag.ox, my = y - drag.oy;
        this.update((d) => {
          const v = d.views.find((q) => q.id === drag!.id);
          if (v) { v.x = x; v.y = y; }
          for (const f of drag!.followers ?? []) {
            const c = d.views.find((q) => q.id === f.id);
            if (c) { c.x = f.x + mx; c.y = f.y + my; }
          }
        }, tr("Move view"));
      } else if (drag.align?.length) {
        const align = drag.align;
        const px = dx / this.zoom, py = dy / this.zoom;
        this.update((d) => {
          for (const a of align) {
            const q = d.views.find((r) => r.id === a.id);
            if (!q) continue;
            if (a.mx) q.x = a.x + px;
            if (a.my) q.y = a.y + py;
          }
        }, tr("Move view"));
      } else {
        const id = drag.id!, nx = drag.ox + dx / this.zoom, ny = drag.oy + dy / this.zoom;
        // The change re-renders the sheet (App refreshes the drawing on every document change).
        this.update((d) => { const v = d.views.find((q) => q.id === id); if (v) { v.x = nx; v.y = ny; } }, tr("Move view"));
      }
    });
    this.el.addEventListener('pointerleave', () => {
      this.hoverHit = null;
      this.hoverAt = null;
      this.hoverDim = null;
      this.el.style.cursor = this.dimActive ? 'crosshair' : '';
      this.drawHints();
    });
    const end = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pinch) { if (pointers.size < 2) pinch = null; return; }
      if (this.breakoutStart) {
        const start = this.breakoutStart;
        const current = this.breakoutCurrent ?? start;
        this.breakoutStart = null;
        this.breakoutCurrent = null;
        this.finishBreakoutAt(start, current);
        return;
      }
      if (this.revisionStart) {
        const start = this.revisionStart;
        const current = this.revisionCurrent ?? start;
        this.revisionStart = null;
        this.revisionCurrent = null;
        this.finishRevisionAt(start, current);
        return;
      }
      if ((drag?.kind === 'view' || drag?.kind === 'section' || drag?.kind === 'dimension' || drag?.kind === 'note') && drag.moved) this.app.store.endBatch();
      drag = null;
      this.el.style.cursor = this.dimActive ? 'crosshair' : '';
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
    this.el.addEventListener('lostpointercapture', end);
    this.el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = this.el.getBoundingClientRect();
      const f = Math.exp(-Math.max(-0.5, Math.min(0.5, e.deltaY * (e.ctrlKey ? 0.01 : 0.0018))));
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const nz = Math.max(0.1, Math.min(40, this.zoom * f));
      this.pan = { x: mx - ((mx - this.pan.x) * nz) / this.zoom, y: my - ((my - this.pan.y) * nz) / this.zoom };
      this.zoom = nz;
      this.applyTransform();
    }, { passive: false });
    // A held arrow key is one undo step: its auto-repeats join the step of the first press
    // (one step each filled the bounded history within seconds and dropped older steps).
    let nudge: { id: string; mark: number; last: number } | null = null;
    this.el.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 10 : 1;
      const move = (dx: number, dy: number) => {
        const noteKind = this.selectedText ? 'text' : this.selectedRevision ? 'revision' : this.selectedWeld ? 'weld' : null;
        const id = this.selectedText ?? this.selectedRevision ?? this.selectedWeld ?? this.selected;
        if (!id) return;
        e.preventDefault();
        const key = noteKind ? `${noteKind}:${id}` : `view:${id}`;
        const store = this.app.store;
        const join = e.repeat && nudge?.id === key && nudge.last === store.undoMark ? nudge : null;
        const mark = join ? join.mark : store.undoMark;
        const label = noteKind ? 'Move annotation' : 'Move view';
        if (noteKind === 'text') {
          this.update((d) => {
            const note = d.texts?.find((q) => q.id === id);
            if (note) { note.x += dx; note.y += dy; }
          }, label);
        } else if (noteKind === 'revision') {
          this.update((d) => {
            const cloud = d.revisions?.find((q) => q.id === id);
            if (cloud) { cloud.x += dx; cloud.y += dy; }
          }, label);
        } else if (noteKind === 'weld') {
          this.update((d) => {
            const weld = d.welds?.find((q) => q.id === id);
            const view = weld ? d.views.find((v) => v.id === weld.view) : null;
            if (weld && view) {
              const s = this.effectiveScale(view);
              const end: [number, number] = weld.end
                ? [weld.end[0] + dx / s, weld.end[1] + dy / s]
                : [weld.p[0] + dx / s, weld.p[1] - dy / s];
              weld.end = end;
              weld.offset = this.displayedLeaderOffset(weld.p, end, weld.offset);
            }
          }, label);
        } else {
          this.update((d) => { const v = d.views.find((q) => q.id === id); if (v) { v.x += dx; v.y += dy; } }, label);
        }
        this.drawSelection();
        if (join) store.squash(mark, label);
        nudge = { id: key, mark, last: store.undoMark };
      };
      if (e.key === 'Escape' && this.placementKind()) {
        e.preventDefault();
        this.cancelPlacement();
        return;
      }
      if (e.key === 'Escape' && this.annotationPending) {
        e.preventDefault();
        this.annotationPending = null;
        this.hoverHit = null;
        this.hoverAt = null;
        this.drawHints();
        this.app.setStatus(tr("Annotation placement cancelled. Pick its feature again (Esc to finish)."));
        return;
      }
      if (e.key === 'Escape' && this.sketchTool) {
        e.preventDefault();
        this.finishSketch();
        return;
      }
      if (e.key === 'Escape' && this.textTool) {
        e.preventDefault();
        this.finishText();
        this.app.setStatus(this.defaultDrawingStatus());
        return;
      }
      if (e.key === 'Escape' && this.transformMode) {
        e.preventDefault();
        this.cancelTransform();
        return;
      }
      if (e.key === 'Escape' && this.breakoutTool) {
        e.preventDefault();
        this.breakoutTool = false;
        this.breakoutView = null;
        this.breakoutStart = null;
        this.breakoutCurrent = null;
        this.el.style.cursor = '';
        this.drawHints();
        this.app.setStatus(this.defaultDrawingStatus());
        return;
      }
      if (e.key === 'Escape' && this.revisionTool) {
        e.preventDefault();
        this.toggleRevisionCloud();
        return;
      }
      if (e.key === 'Escape' && this.weldTool) {
        e.preventDefault();
        this.toggleWeldTool();
        return;
      }
      if (e.key === 'Escape' && (this.selectedText || this.selectedRevision || this.selectedWeld)) {
        e.preventDefault();
        this.clearNoteSelection();
        this.syncPanel();
        return;
      }
      if (e.key === 'Escape' && this.breakCreate) {
        e.preventDefault();
        this.breakCreate = null;
        this.hoverAt = null;
        this.el.style.cursor = '';
        this.drawHints();
        this.app.setStatus(this.defaultDrawingStatus());
        return;
      }
      if (e.key === 'Escape' && this.detailPick) {
        e.preventDefault();
        this.detailPick = null;
        this.el.style.cursor = '';
        this.app.setStatus(tr("Detail window left automatic."));
        return;
      }
      if (e.key === 'Escape' && this.centerActive) {
        e.preventDefault();
        this.toggleCenterTool(this.centerTool!);
        return;
      }
      if (e.key === 'Escape' && !this.sheetFloat.hidden) {
        e.preventDefault();
        this.sheetFloat.hidden = true;
        this.sheetFloat.replaceChildren();
        return;
      }
      if (e.key === 'Escape' && this.curveTool) {
        e.preventDefault();
        this.toggleCurveMinMax();
        return;
      }
      if (e.key === 'Escape' && this.imagePending) {
        e.preventDefault();
        this.imagePending = null;
        this.el.style.cursor = '';
        this.app.setStatus(this.defaultDrawingStatus());
        return;
      }
      if (e.key === 'Escape' && this.extensionTool) {
        e.preventDefault();
        this.toggleEdgeExtension();
        return;
      }
      if (e.key === 'Escape' && this.matchTool) {
        e.preventDefault();
        this.toggleMatchDimension();
        return;
      }
      if (e.key === 'Escape' && this.dimActive) {
        e.preventDefault();
        this.toggleDimensionTool();
        return;
      }
      if (e.key === 'Escape' && this.calloutActive) {
        e.preventDefault();
        this.toggleCalloutTool();
        return;
      }
      if (e.key === 'Escape' && this.roughnessActive) {
        e.preventDefault();
        this.toggleRoughnessTool();
        return;
      }
      if (e.key === 'Escape' && this.datumActive) {
        e.preventDefault();
        this.toggleDatumTool();
        return;
      }
      if (e.key === 'Escape' && this.frameActive) {
        e.preventDefault();
        this.toggleFrameTool();
        return;
      }
      if (e.key === 'ArrowLeft') move(-step, 0);
      else if (e.key === 'ArrowRight') move(step, 0);
      else if (e.key === 'ArrowUp') move(0, -step);
      else if (e.key === 'ArrowDown') move(0, step);
    });
    new ResizeObserver(() => { if (this.active) this.applyTransform(); }).observe(this.el);
  }

  /** Selects a view from the keyboard (the Views list) and focuses the sheet so arrow keys move it. */
  select(id: string) {
    if (this.transformMode && this.transformOrigin?.id !== id) this.commitTransform();
    this.clearNoteSelection(false);
    this.selectedDimension = null;
    this.selectedStandardDim = null;
    this.selectedRoughness = null;
    this.selectedDatum = null;
    this.selectedFrame = null;
    this.selected = id;
    // Fusion jumps straight from the graphics window into the view's properties.
    this.browserFocus = `view:${id}`;
    this.drawSelection();
    this.syncPanel();
    this.app.showDrawingProperties();
    this.el.focus({ preventScroll: true });
    this.app.syncCommands();
  }

  /**
   * Fusion-style right-click: pick what is under the pointer first, then offer
   * only the commands that act on it. A right-click on blank paper falls back
   * to view creation and sheet settings.
   */
  private openContextMenu(x: number, y: number, clientX: number, clientY: number) {
    const doc = this.doc;
    if (!doc) return;
    const sep: MenuItem = { separator: true };
    let items: MenuItem[] | null = null;
    const dim = this.dimensionAt(x, y);
    if (dim) {
      const view = doc.views.find((v) => v.id === dim.view);
      this.selectDimension(dim.id);
      if (view) this.browserFocus = `view:${view.id}`;
      items = [
        { label: tr("Edit dimension"), icon: 'smartDimension', run: () => this.selectDimension(dim.id) },
        { label: tr("Clear tolerance"), icon: 'reset', run: () => this.updateFromPanel((d) => {
          const q = (d.dimensions ?? []).find((r) => r.id === dim.id);
          if (q) q.tolerance = undefined;
        }, tr("Clear tolerance")) },
        sep,
        { label: tr("Delete dimension"), icon: 'trash', run: () => {
          this.selectedDimension = null;
          this.updateFromPanel((d) => {
            d.dimensions = (d.dimensions ?? []).filter((r) => r.id !== dim.id);
          }, tr("Delete dimension"));
        } },
      ];
    }
    const standard = !items ? this.standardDimensionAt(x, y) : null;
    if (standard) {
      const view = doc.views.find((v) => v.id === standard.view);
      this.selectStandardDimension(standard.view, standard.axis);
      if (view) this.browserFocus = `view:${view.id}`;
      items = [
        { label: tr("Edit standard dimension"), icon: 'smartDimension', run: () => this.selectStandardDimension(standard.view, standard.axis) },
        { label: tr("Clear tolerance"), icon: 'reset', run: () => this.updateFromPanel((d) => {
          const q = d.views.find((v) => v.id === standard.view);
          const f = q?.dimFormats?.[standard.axis];
          if (f) f.tolerance = undefined;
        }, tr("Clear tolerance")) },
        sep,
        { label: tr("Edit view"), icon: 'drawingBaseView', run: () => this.select(standard.view) },
      ];
    }
    const note = !items ? this.noteAt(x, y) : null;
    if (note) {
      this.selectNote(note.kind, note.id);
      const edit = note.kind === 'text' ? tr("Edit text") : note.kind === 'revision' ? tr("Edit revision cloud") : tr("Edit weld symbol");
      items = [
        { label: edit, icon: note.kind === 'text' ? 'drawingText' : note.kind === 'revision' ? 'drawingRevisionCloud' : 'drawingWeld', run: () => this.selectNote(note.kind, note.id) },
        { label: tr("Copy"), icon: 'copy', run: () => this.copySelected() },
        sep,
        { label: tr("Delete"), icon: 'trash', run: () => this.deleteSelected() },
      ];
    }
    const viewId = !items ? this.viewAt(x, y) : null;
    if (viewId) {
      this.select(viewId);
      items = [
        { label: tr("Edit view"), icon: 'drawingBaseView', run: () => this.select(viewId) },
        { label: tr("Create projected view"), icon: 'drawingProjectedView', run: () => this.startProjectedView() },
        { label: tr("Create section view"), icon: 'drawingSectionView', run: () => this.startView('section') },
        { label: tr("Breakout View"), icon: 'drawingBreakView', run: () => this.toggleBreakoutTool() },
        sep,
        {
          label: tr("Rotate"), icon: 'rotate',
          submenu: () => [
            { label: tr("Rotate 90° CW"), run: () => this.rotateSelected(90) },
            { label: tr("Rotate 90° CCW"), run: () => this.rotateSelected(270) },
            { label: tr("Rotate 180°"), run: () => this.rotateSelected(180) },
          ],
        },
        { label: tr("Copy view"), icon: 'copy', run: () => this.copySelected() },
        { label: tr("Delete view"), icon: 'trash', run: () => this.deleteSelected() },
        { label: tr("Align views"), icon: 'axis', run: () => this.alignStandardViews() },
      ];
    }
    if (!items) {
      this.browserFocus = 'sheet';
      this.refreshPanel();
      const directions = (['front', 'top', 'right', 'left', 'bottom', 'back', 'isometric'] as DrawingViewKind[]);
      items = [
        {
          label: tr("Base View"), icon: 'drawingBaseView',
          submenu: () => directions.map((kind) => ({ label: VIEW_LABELS[kind], run: () => this.startView(kind) })),
        },
        { label: tr("Create Sketch"), icon: 'sketch', run: () => this.startSketch('line') },
        sep,
        { label: tr("Sheet Settings"), icon: 'drawingTitleBlock', run: () => { this.browserFocus = 'sheet'; this.refreshPanel(); } },
        { label: tr("Zoom to Fit"), icon: 'zoomFit', run: () => this.fit() },
      ];
    }
    if (items) openMenu(items, clientX, clientY, { label: tr("Drawing") });
  }

  /** True when Delete can remove a view or an annotation picked on the sheet. */
  hasSelection(): boolean {
    return !!(this.selected || this.selectedText || this.selectedRevision || this.selectedWeld);
  }

  /** Move command: directs the pointer/keyboard to the picked view or annotation. */
  /** Fusion Move/Rotate: a floating command dialog that stays open until OK or Cancel. */
  startMove() {
    if (this.selected) {
      this.openTransform('move');
      this.app.setStatus(tr("Move: drag the view, use the arrow keys, or type X and Y in the dialog."));
      return;
    }
    if (!this.hasSelection()) {
      this.app.setStatus(tr("Select a view or annotation before moving it."));
      return;
    }
    this.el.focus({ preventScroll: true });
    this.app.setStatus(tr("Drag the selection, or use the arrow keys (Shift moves 10 mm)."));
  }

  startRotate() {
    if (!this.selected) {
      this.app.setStatus(tr("Select a view before rotating it."));
      return;
    }
    this.openTransform('rotate');
  }

  /** Opens the floating Modify dialog on the selected view. */
  private openTransform(mode: 'rotate' | 'move') {
    const id = this.selected;
    const view = id ? this.doc?.views.find((q) => q.id === id) : null;
    if (!id || !view) {
      this.app.setStatus(tr("Select a view before moving or rotating it."));
      return;
    }
    if (this.transformMode) this.cancelTransform();
    this.transformMode = mode;
    this.transformOrigin = { id, rotation: view.rotation ?? 0, x: view.x, y: view.y };
    this.beginPanelEdit(tr(mode === 'rotate' ? "Rotate view" : "Move view"));
    this.transformKey = '';
    this.syncTransformFloat();
    this.el.focus({ preventScroll: true });
  }

  private buildTransformCard(): HTMLElement | null {
    const id = this.transformOrigin?.id;
    const view = id ? this.doc?.views.find((q) => q.id === id) : null;
    if (!view || !this.transformMode) return null;
    const mode = this.transformMode;
    const name = `${tr("View {0}", [String((this.doc?.views.indexOf(view) ?? 0) + 1)])}: ${VIEW_LABELS[view.kind]}`;
    const rotate = (delta: 90 | 180 | 270) => {
      this.update((doc) => {
        const q = doc.views.find((r) => r.id === id);
        if (!q) return;
        const next = (((q.rotation ?? 0) + delta) % 360 + 360) % 360 as 0 | 90 | 180 | 270;
        if (next) q.rotation = next;
        else delete q.rotation;
      }, tr("Rotate view"));
      this.syncTransformFloat(true);
    };
    const field = (label: string, key: 'x' | 'y') => {
      const input = h('input', { class: 'input', value: String(Number((key === 'x' ? view.x : view.y).toFixed(3))), 'aria-label': label }) as HTMLInputElement;
      const apply = () => {
        if (!input.value.trim()) return;
        const value = Number(input.value);
        if (!Number.isFinite(value)) return;
        this.update((doc) => {
          const q = doc.views.find((r) => r.id === id);
          if (q) q[key] = value;
        }, tr("Move view"));
      };
      input.addEventListener('input', apply);
      input.addEventListener('change', apply);
      return h('div', {}, h('div', { class: 'field-label' }, label), input);
    };
    const ok = h('button', { class: 'btn primary small', type: 'button' }, tr("OK"));
    ok.addEventListener('click', () => this.commitTransform());
    const cancel = h('button', { class: 'btn small', type: 'button' }, tr("Cancel"));
    cancel.addEventListener('click', () => this.cancelTransform());
    const turnButton = (label: string, delta: 90 | 180 | 270) => {
      const b = h('button', { class: 'btn small', type: 'button' }, label);
      b.addEventListener('click', () => rotate(delta));
      return b;
    };
    return section(tr(mode === 'rotate' ? "Rotate" : "Move"), [
      h('div', { class: 'field-label' }, name),
      ...(mode === 'rotate'
        ? [
          h('div', { class: 'row' },
            turnButton(tr("90° CW"), 90),
            turnButton(tr("90° CCW"), 270),
            turnButton(tr("180°"), 180)),
          h('div', { class: 'hint' }, tr("Angle: {0}°. The label stays upright.", [String(view.rotation ?? 0)])),
        ]
        : [field(tr("X distance"), 'x'), field(tr("Y distance"), 'y'), h('div', { class: 'hint' }, tr("The view moves on the sheet; its annotations follow it."))]),
      h('div', { class: 'row' }, cancel, ok),
    ], { icon: mode === 'rotate' ? 'rotate' : 'pan' }) as HTMLElement;
  }

  private syncTransformFloat(force = false) {
    const card = this.buildTransformCard();
    if (!card) {
      if (this.transformMode) {
        this.transformMode = null;
        this.transformOrigin = null;
        this.app.store.cancelBatch();
      }
      this.transformKey = '';
      this.transformFloat.hidden = true;
      this.transformFloat.replaceChildren();
      return;
    }
    const key = JSON.stringify([this.transformMode, this.selected, this.doc?.views.find((v) => v.id === this.transformOrigin?.id)?.rotation]);
    if (!force && key === this.transformKey && !this.transformFloat.hidden) return;
    this.transformKey = key;
    this.transformFloat.replaceChildren(card);
    this.transformFloat.hidden = false;
  }

  private commitTransform() {
    if (!this.transformMode) return;
    this.endPanelEdit();
    this.transformMode = null;
    this.transformOrigin = null;
    this.transformKey = '';
    this.transformFloat.hidden = true;
    this.transformFloat.replaceChildren();
    this.refreshPanel();
    this.app.setStatus(tr("Change applied."));
  }

  private cancelTransform() {
    if (!this.transformMode) return;
    this.app.store.cancelBatch();
    this.transformMode = null;
    this.transformOrigin = null;
    this.transformKey = '';
    this.transformFloat.hidden = true;
    this.transformFloat.replaceChildren();
    this.refreshPanel();
    this.app.setStatus(tr("Change cancelled."));
  }

  /** Fusion Rotate: turn the selected view in 90° steps on the sheet. */
  rotateSelected(delta: 90 | 180 | 270 = 90) {
    if (!this.selected) {
      this.app.setStatus(tr("Select a view before rotating it."));
      return;
    }
    const id = this.selected;
    this.update((doc) => {
      const q = doc.views.find((r) => r.id === id);
      if (!q) return;
      const next = (((q.rotation ?? 0) + delta) % 360 + 360) % 360 as 0 | 90 | 180 | 270;
      if (next) q.rotation = next;
      else delete q.rotation;
    }, tr("Rotate view"));
    this.app.setStatus(tr("View rotated {0}°.", [String(delta)]));
    this.refreshPanel();
  }

  /** Copies the selected annotation, or an independent view, a little to the right. */
  copySelected(): boolean {
    const d = this.doc;
    if (!d) return false;
    if (this.selectedText) {
      const src = (d.texts ?? []).find((q) => q.id === this.selectedText);
      if (!src) return false;
      const used = new Set((d.texts ?? []).map((q) => q.id));
      let n = used.size + 1;
      while (used.has(`text${n}`)) n++;
      const copy = { ...src, id: `text${n}`, x: src.x + 5, y: src.y + 5 };
      this.update((doc) => { doc.texts = [...(doc.texts ?? []), copy]; }, tr("Copy annotation"));
      this.selectedText = copy.id;
      this.drawSelection();
      this.syncPanel();
      this.app.setStatus(tr("Annotation copied."));
      return true;
    }
    if (this.selectedRevision) {
      const src = (d.revisions ?? []).find((q) => q.id === this.selectedRevision);
      if (!src) return false;
      const used = new Set((d.revisions ?? []).map((q) => q.id));
      let n = used.size + 1;
      while (used.has(`rev${n}`)) n++;
      const copy = { ...src, id: `rev${n}`, x: src.x + 5, y: src.y + 5 };
      this.update((doc) => { doc.revisions = [...(doc.revisions ?? []), copy]; }, tr("Copy annotation"));
      this.selectedRevision = copy.id;
      this.drawSelection();
      this.syncPanel();
      this.app.setStatus(tr("Annotation copied."));
      return true;
    }
    if (this.selectedWeld) {
      const src = (d.welds ?? []).find((q) => q.id === this.selectedWeld);
      const view = src ? d.views.find((v) => v.id === src.view) : null;
      if (!src || !view) return false;
      const used = new Set((d.welds ?? []).map((q) => q.id));
      let n = used.size + 1;
      while (used.has(`weld${n}`)) n++;
      const s = this.effectiveScale(view);
      const end: [number, number] = src.end
        ? [src.end[0] + 5 / s, src.end[1] + 5 / s]
        : [src.p[0] + 5 / s, src.p[1] - 5 / s];
      const copy = { ...src, id: `weld${n}`, end };
      this.update((doc) => { doc.welds = [...(doc.welds ?? []), copy]; }, tr("Copy annotation"));
      this.selectedWeld = copy.id;
      this.drawSelection();
      this.syncPanel();
      this.app.setStatus(tr("Annotation copied."));
      return true;
    }
    const view = d.views.find((v) => v.id === this.selected);
    if (view) {
      const used = new Set(d.views.map((v) => v.id));
      let n = 1;
      while (used.has(`v${n}`)) n++;
      const id = `v${n}`;
      this.update((doc) => {
        doc.views.push({ ...view, id, x: view.x + 10, y: view.y + 10, parent: undefined, breakAlignment: undefined });
      }, tr("Copy view"));
      this.selected = id;
      this.selectedText = this.selectedRevision = this.selectedWeld = null;
      this.drawSelection();
      this.syncPanel();
      this.app.setStatus(tr("View copied."));
      return true;
    }
    this.app.setStatus(tr("Select a view or annotation to copy."));
    return false;
  }

  deleteSelected(): boolean {
    const d = this.doc;
    if (!d) return false;
    const noteKind = this.selectedText ? 'text' : this.selectedRevision ? 'revision' : this.selectedWeld ? 'weld' : null;
    const noteId = this.selectedText ?? this.selectedRevision ?? this.selectedWeld;
    if (noteKind && noteId) {
      this.clearNoteSelection(false);
      this.update((doc) => {
        if (noteKind === 'text') doc.texts = (doc.texts ?? []).filter((q) => q.id !== noteId);
        else if (noteKind === 'revision') doc.revisions = (doc.revisions ?? []).filter((q) => q.id !== noteId);
        else doc.welds = (doc.welds ?? []).filter((q) => q.id !== noteId);
      }, tr("Delete annotation"));
      this.drawSelection();
      this.syncPanel();
      this.app.setStatus(tr("Annotation deleted."));
      return true;
    }
    const id = this.selected;
    if (!id) return false;
    // A view owns the views projected from it and the annotations drawn on it.
    const removed = new Set<string>([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const v of d.views) {
        if (removed.has(v.id)) continue;
        if ((v.parent && removed.has(v.parent))
          || (v.detail?.source && removed.has(v.detail.source))
          || (v.section?.source && removed.has(v.section.source))) {
          removed.add(v.id);
          grew = true;
        }
      }
    }
    this.selected = null;
    this.update((doc) => {
      doc.views = doc.views.filter((v) => !removed.has(v.id));
      const keep = <T extends { view: string }>(list: T[] | undefined) => list?.filter((a) => !removed.has(a.view));
      doc.dimensions = keep(doc.dimensions);
      doc.centerlines = keep(doc.centerlines);
      doc.callouts = keep(doc.callouts);
      doc.roughness = keep(doc.roughness);
      doc.datums = keep(doc.datums);
      doc.featureFrames = keep(doc.featureFrames);
      doc.welds = keep(doc.welds);
      doc.texts = doc.texts?.filter((note) => !note.leader || !removed.has(note.leader.view));
    }, tr("Delete view"));
    this.app.setStatus(removed.size > 1
      ? tr("Deleted {0} views, including the projected views that depended on it.", [String(removed.size)])
      : tr("View deleted."));
    return true;
  }

  /** Choose the projected view produced by dragging away from a base view. */
  private projectedCandidate(parentId: string, x: number, y: number): {
    kind: 'left' | 'right' | 'top' | 'bottom';
    projection: 'left' | 'right' | 'top' | 'bottom';
    x: number; y: number; w: number; h: number;
  } | null {
    const d = this.doc;
    const b = this.app.bbox;
    if (!d || !b) return null;
    const parent = d.views.find((v) => v.id === parentId);
    if (!parent) return null;
    const dx = x - parent.x, dy = y - parent.y;
    const side = Math.abs(dx) >= Math.abs(dy)
      ? (dx >= 0 ? 'right' : 'left')
      : (dy >= 0 ? 'bottom' : 'top');
    // First angle places the view from the opposite side on this sheet side.
    const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const;
    const kind = this.doc?.projectionAngle === 'first' ? opposite[side] : side;
    const [mw, mh] = projectedSize(kind, b.min, b.max);
    const scale = this.placementScale ?? parent.scale ?? d.scale;
    const w = mw * scale, h = mh * scale;
    const sheet = sheetDims(d);
    const margin = 12;
    const cx = side === 'right' || side === 'left'
      ? Math.max(margin + w / 2, Math.min(sheet.w - margin - w / 2, x))
      : parent.x;
    const cy = side === 'top' || side === 'bottom'
      ? Math.max(margin + h / 2, Math.min(sheet.h - margin - h / 2, y))
      : parent.y;
    return { kind, projection: side, x: cx, y: cy, w, h };
  }

  /** Starts the Fusion-style projected-view command from the selected view. */
  startProjectedView() {
    const d = this.doc;
    const base = d?.views.find((v) => v.id === this.selected);
    this.stopNoteTools();
    if (!d || !base) {
      this.app.setStatus(tr("Select a base view before creating a projected view."));
      return;
    }
    if (base.kind === 'detail') {
      this.app.setStatus(tr("A detail view cannot be used as a base view."));
      return;
    }
    this.projectedParent = base.id;
    this.placementScale = base.scale ?? d.scale;
    this.placementStyle = viewDisplayStyle(base);
    this.pendingView = null;
    this.breakCreate = null;
    this.detailPick = null;
    this.detailCreate = null;
    this.sectionCreate = null;
    this.sectionSeed = null;
    this.annotationPending = null;
    this.dimTool = false;
    this.calloutTool = false;
    this.roughnessTool = false;
    this.datumTool = false;
    this.frameTool = false;
    this.centerTool = null;
    this.centerFirst = null;
    this.dimPending = null;
    this.dimFirst = null;
    this.dimCircle = null;
    this.hoverHit = null;
    this.hoverAt = [base.x + 55, base.y];
    this.el.style.cursor = 'crosshair';
    this.app.setStatus(tr("Move the pointer to choose the projection side, then click to place the projected view (Esc to cancel)."));
    this.drawHints();
    this.syncPanel();
    this.el.focus({ preventScroll: true });
  }

  /** Updates the projected-view frame while the pointer moves. */
  private updateProjectedHover(clientX: number, clientY: number) {
    const [x, y] = this.toSheet(clientX, clientY);
    this.hoverAt = [x, y];
    this.drawHints();
  }

  /** Dashed frame and label showing the projected view under the pointer. */
  private drawProjectedHint() {    const d = this.doc;
    const parent = this.projectedParent ? d?.views.find((v) => v.id === this.projectedParent) : null;
    if (!d || !parent) { this.hintLayer.innerHTML = ''; return; }
    const items: Item[] = [];
    const px = this.px();
    const at = this.hoverAt;
    const cand = at ? this.projectedCandidate(parent.id, at[0], at[1]) : null;
    items.push({ t: 'circle', x: parent.x, y: parent.y, r: 2.6 * px, sw: 1.4 * px });
    items.push({ t: 'line', x1: parent.x - 6 * px, y1: parent.y, x2: parent.x + 6 * px, y2: parent.y, w: 1 * px });
    items.push({ t: 'line', x1: parent.x, y1: parent.y - 6 * px, x2: parent.x, y2: parent.y + 6 * px, w: 1 * px });
    if (cand) {
      items.push({ t: 'rect', x: cand.x - cand.w / 2, y: cand.y - cand.h / 2, w: cand.w, h: cand.h, sw: 1.6 * px });
      items.push({ t: 'text', s: VIEW_LABELS[cand.kind], x: cand.x, y: cand.y - cand.h / 2 - 3 * px, size: 11 * px, anchor: 'middle' });
      items.push({ t: 'line', x1: parent.x, y1: parent.y, x2: cand.x, y2: cand.y, w: 1 * px, dash: [3 * px, 2 * px] });
    }
    this.paintHints(items, resolveDrawingStyle(d.style));
  }

  /** Second click of the projected-view command. */
  private placeProjectedView(x: number, y: number) {
    const d = this.doc;
    if (!d || !this.projectedParent) return;
    const parent = d.views.find((v) => v.id === this.projectedParent);
    const cand = parent ? this.projectedCandidate(parent.id, x, y) : null;
    if (!parent || !cand) { this.projectedParent = null; this.el.style.cursor = ''; return; }
    const id = this.nextViewId();
    const scale = this.placementScale ?? parent.scale ?? d.scale;
    const displayStyle = this.placementStyle ?? viewDisplayStyle(parent);
    const hidden = displayStyle === 'hidden';
    this.selected = id;
    this.projectedParent = null;
    this.placementScale = null;
    this.placementStyle = null;
    this.hoverAt = null;
    this.el.style.cursor = '';
    this.update((doc) => {
      doc.views.push({
        id, kind: cand.kind, x: cand.x, y: cand.y,
        parent: parent.id, projection: cand.projection,
        hidden, displayStyle, dims: false, centers: this.placementCenters,
        ...(scale !== d.scale ? { scale } : {}),
      });
    }, tr("Add projected view"));
    this.app.setStatus(tr("{0} view projected from the base view.", [VIEW_LABELS[cand.kind]]));
    this.hintLayer.innerHTML = '';
  }

  /** The source view for a new standard view, when one can be projected from it. */
  private standardParent(kind: DrawingViewKind): DrawingView | null {
    if (!['left', 'right', 'top', 'bottom'].includes(kind)) return null;
    return this.doc?.views.find((v) => v.kind === 'front') ?? null;
  }

  /** The view command that is currently waiting for a click, if any. */
  placementKind(): DrawingViewKind | 'projected' | 'break' | null {
    if (this.projectedParent) return 'projected';
    if (this.pendingView) return this.pendingView;
    return this.breakCreate ? 'break' : null;
  }

  /** Fusion-style Create View card floating above the sheet. */
  private createViewCard(): HTMLElement | null {
    const d = this.doc;
    const kind = this.placementKind();
    if (!d || !kind) return null;
    const isBreak = kind === 'break';
    const title = kind === 'projected' ? tr("Projected View") : kind === 'break' ? tr("Break View") : VIEW_LABELS[kind];
    const scales = STANDARD_SCALES.map((s) => ({ value: String(s), label: scaleLabel(s) }));
    const current = this.placementScale ?? d.scale;
    if (!scales.some((s) => Number(s.value) === current)) scales.push({ value: String(current), label: scaleLabel(current) });
    const scale = selectField(tr("Scale"), String(current), scales, (v) => this.setPlacementScale(Number(v)));
    const customScale = h('input', {
      class: 'input', value: scaleLabel(current), 'aria-label': tr("Custom scale"), placeholder: '1:2.5',
    }) as HTMLInputElement;
    customScale.addEventListener('change', () => {
      const value = parseScaleLabel(customScale.value);
      if (value == null || value < 0.01 || value > 100) {
        this.app.setStatus(tr("Enter a scale such as 1:2.5 or 2:1."));
        customScale.value = scaleLabel(current);
        return;
      }
      this.setPlacementScale(value);
    });
    const display = selectField<DrawingViewDisplayStyle>(tr("Display style"), this.placementStyle ?? 'hidden', [
      { value: 'hidden', label: tr("Visible with hidden edges") },
      { value: 'visible', label: tr("Visible") },
      { value: 'wireframe', label: tr("Wireframe") },
      { value: 'shaded', label: tr("Shaded") },
      { value: 'shadedEdges', label: tr("Shaded with edges") },
    ], (v) => this.setPlacementStyle(v));
    // Fusion shows a strip of orientation thumbnails in the panel, so the
    // orientation is chosen with one click before the view is placed.
    const orientations = (['front', 'top', 'right', 'left', 'bottom', 'back', 'isometric'] as DrawingViewKind[]);
    const iconName = (k: DrawingViewKind) => k === 'isometric' ? 'viewIso' : ({
      front: 'viewFront', back: 'viewBack', left: 'viewLeft', right: 'viewRight', top: 'viewTop', bottom: 'viewBottom',
    } as Record<string, string>)[k] ?? 'viewFront';
    const orientation = orientations.includes(kind as DrawingViewKind)
      ? h('div', { class: 'orient-grid', role: 'group', 'aria-label': tr("Orientation") },
        orientations.map((k) => {
          const on = kind === k;
          const b = h('button', {
            class: 'orient-btn', type: 'button', 'aria-pressed': String(on),
            'aria-label': `${tr("Orientation")}: ${VIEW_LABELS[k]}`, title: VIEW_LABELS[k],
          }, icon(iconName(k), 20), h('span', {}, VIEW_LABELS[k]));
          b.addEventListener('click', () => this.setPlacementOrientation(k));
          return b;
        }))
      : null;
    const hint = isBreak
      ? tr("Break view: click the view to shorten (Esc to cancel).")
      : kind === 'projected'
        ? tr("Move the pointer to choose the projection side, then click to place the projected view (Esc to cancel).")
        : kind === 'detail'
          ? tr("Detail view: click the window centre on the base view (Esc to cancel).")
          : kind === 'section'
            ? tr("Section view: select the view to section (Esc to cancel).")
            : tr("Click on the sheet where the view should sit (Esc to cancel).");
    const cancel = h('button', { class: 'btn small', type: 'button' }, tr("Cancel"));
    cancel.addEventListener('click', () => this.cancelPlacement());
    const ok = h('button', { class: 'btn small primary', type: 'button' }, tr("OK"));
    ok.addEventListener('click', () => this.confirmPlacement());
    return section(tr("Create View"), [
      h('div', { class: 'field-label' }, title),
      ...(isBreak ? [] : [orientation ? orientation : null, scale, h('div', {}, h('div', { class: 'field-label' }, tr("Custom scale")), customScale), display].filter(Boolean) as HTMLElement[]),
      h('div', { class: 'hint' }, hint),
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, cancel, ok),
    ], { icon: 'drawingBaseView' });
  }

  /** Fusion's Create View panel is confirmed with OK before the click that places the view. */
  confirmPlacement() {
    const kind = this.placementKind();
    if (!kind) return;
    this.placementConfirmedFor = kind;
    this.syncCreateFloat();
    this.el.focus({ preventScroll: true });
  }

  private syncCreateFloat() {
    // A section starts by picking its source view in the graphics area, so the
    // Create View card must not cover the sheet while that selection is pending.
    if (this.sectionCreate) {
      this.createKey = '';
      this.createFloat.hidden = true;
      this.createFloat.replaceChildren();
      return;
    }
    const card = this.createViewCard();
    if (!card) {
      this.createKey = '';
      this.placementConfirmedFor = null;
      this.createFloat.hidden = true;
      this.createFloat.replaceChildren();
      return;
    }
    if (this.placementConfirmedFor === this.placementKind()) {
      this.createFloat.hidden = true;
      return;
    }
    const key = JSON.stringify([this.placementKind(), this.placementScale, this.placementStyle, this.doc?.scale]);
    if (key === this.createKey && !this.createFloat.hidden) return;
    this.createKey = key;
    this.createFloat.replaceChildren(card);
    this.createFloat.hidden = false;
  }

  /** Fusion's Create View panel: choose scale and display style before placing. */
  setPlacementScale(scale: number) {
    this.placementScale = scale;
    this.drawHints();
    this.syncPanel();
  }

  /** Fusion's Drawing View panel: switching orientation keeps the chosen scale and style. */
  setPlacementOrientation(kind: DrawingViewKind) {
    this.pendingView = kind;
    this.drawHints();
    this.syncPanel();
    this.app.setStatus(tr("Orientation set to {0}. Click on the sheet to place it.", [VIEW_LABELS[kind]]));
  }

  /** Fusion browser eye: hide or show a view without losing its settings. */
  setViewVisible(id: string, visible: boolean) {
    this.update((doc) => {
      const q = doc.views.find((r) => r.id === id);
      if (!q) return;
      if (visible) delete q.visible;
      else q.visible = false;
    }, tr(visible ? "Show view" : "Hide view"));
    this.syncPanel();
  }

  /** Set a view's scale, including custom ratios, and keep projected children in step. */
  setViewScale(id: string, scale: number | null) {
    this.update((doc) => {
      const q = doc.views.find((r) => r.id === id);
      if (!q) return;
      if (scale == null) delete q.scale;
      else q.scale = scale;
      const queue = [q.id];
      const seen = new Set([q.id]);
      while (queue.length) {
        const parent = queue.shift()!;
        for (const c of doc.views) {
          if (c.parent !== parent || seen.has(c.id)) continue;
          seen.add(c.id);
          if (scale == null) delete c.scale;
          else c.scale = scale;
          queue.push(c.id);
        }
      }
    }, tr("View scale"));
  }

  setPlacementStyle(style: DrawingViewDisplayStyle) {
    this.placementStyle = style;
    this.drawHints();
    this.syncPanel();
  }

  /** Cancel button / Esc: drop the command without touching the document. */
  cancelPlacement() {
    this.projectedParent = null;
    this.pendingView = null;
    this.detailCreate = null;
    this.detailPick = null;
    this.sectionCreate = null;
    this.sectionSeed = null;
    this.breakCreate = null;
    this.hoverAt = null;
    this.el.style.cursor = '';
    this.placementScale = null;
    this.placementStyle = null;
    this.hintLayer.innerHTML = '';
    this.app.setStatus(this.defaultDrawingStatus());
    this.syncPanel();
  }

  /** Ribbon command entry: auto-place, or wait for a click on the sheet. */
  startView(kind: DrawingViewKind, manual = false) {
    const d = this.doc;
    if (!d) return;
    this.stopNoteTools();
    if (!manual && d.autoPlaceViews === true) { this.addView(kind); return; }
    if (kind === 'detail' && !d.views.some((v) => v.kind !== 'detail')) {
      toast({ kind: 'warning', message: tr("Add a view before a detail view.") });
      return;
    }
    if (kind === 'auxiliary' && !this.app.faces.some((f) => f.type === 'plane' && f.normal && f.frame)) {
      toast({ kind: 'warning', message: tr("Build a planar face before adding an auxiliary view.") });
      return;
    }
    this.pendingView = kind;
    this.placementScale = kind === 'detail' ? 2 : d.scale;
    this.placementStyle = kind === 'isometric' || kind === 'section' || kind === 'detail' || kind === 'auxiliary' ? 'visible' : 'hidden';
    this.breakCreate = null;
    this.projectedParent = null;
    this.detailCreate = null;
    this.sectionCreate = null;
    this.sectionSeed = null;
    this.dimTool = false;
    this.calloutTool = false;
    this.roughnessTool = false;
    this.datumTool = false;
    this.frameTool = false;
    this.annotationPending = null;
    this.centerTool = null;
    this.centerFirst = null;
    this.dimPending = null;
    this.dimFirst = null;
    this.dimCircle = null;
    if (kind === 'detail') {
      const sources = d.views.filter((v) => v.kind !== 'detail');
      const picked = this.selected ? sources.find((v) => v.id === this.selected) : undefined;
      const source = picked ?? sources.find((v) => v.kind === 'front') ?? sources[0];
      this.detailCreate = { source: source.id, step: 'centre' };
      this.el.style.cursor = 'crosshair';
      this.app.setStatus(tr("Detail view: click the window centre on the base view (Esc to cancel)."));
      this.drawHints();
      this.syncPanel();
      this.el.focus({ preventScroll: true });
      return;
    }
    if (kind === 'section') {
      const candidates = d.views.filter((v) => v.kind !== 'section' && v.kind !== 'detail');
      if (!candidates.length) {
        toast({ kind: 'warning', message: tr("Add a view before a section view.") });
        this.pendingView = null;
        this.el.style.cursor = '';
        this.syncPanel();
        return;
      }
      // Fusion asks which view the section line belongs to before drawing it.
      this.sectionCreate = { source: '', step: 'source' };
      this.el.style.cursor = '';
      this.app.setStatus(tr("Section view: select the view to section (Esc to cancel)."));
      this.drawHints();
      this.syncPanel();
      this.el.focus({ preventScroll: true });
      return;
    }
    this.el.style.cursor = 'crosshair';
    this.app.setStatus(tr("Click on the sheet where the view should sit (Esc to cancel)."));
    this.syncPanel();
    this.el.focus({ preventScroll: true });
  }

  /** Fusion Break View: pick a view, then a band to remove and close up. */
  startBreakView(id?: string) {
    const d = this.doc;
    if (!d) return;
    this.stopNoteTools();
    const views = d.views.filter((v) => v.kind !== 'detail');
    if (!views.length) {
      toast({ kind: 'warning', message: tr("Add a view before breaking it.") });
      return;
    }
    this.pendingView = null;
    this.detailCreate = null;
    this.sectionCreate = null;
    this.sectionSeed = null;
    this.placementScale = null;
    this.placementStyle = null;
    this.breakCreate = id && views.some((v) => v.id === id) ? { step: 'start', source: id } : { step: 'source' };
    this.el.style.cursor = 'crosshair';
    this.app.setStatus(id
      ? tr("Break view: click where the break band starts (Esc to cancel).")
      : tr("Break view: click the view to shorten (Esc to cancel)."));
    this.drawHints();
    this.syncPanel();
    this.el.focus({ preventScroll: true });
  }

  /** Model coordinate under the pointer, undoing the shortening of earlier breaks. */
  private breakValue(v: DrawingView, x: number, y: number, orientation: 'horizontal' | 'vertical') {
    const s = this.effectiveScale(v);
    let value = orientation === 'horizontal' ? (x - v.x) / s : (v.y - y) / s;
    let shift = 0;
    for (const b of [...(v.breaks ?? [])].sort((a, b) => a.start - b.start)) {
      if (value > b.start - shift) shift += b.end - b.start - b.gap;
    }
    return value + shift;
  }

  /** A model coordinate as it appears after the view's existing breaks are applied. */
  private breakDisplayValue(v: DrawingView, value: number) {
    let shift = 0;
    for (const b of [...(v.breaks ?? [])].sort((a, b) => a.start - b.start)) {
      if (value >= b.end) shift += b.end - b.start - b.gap;
    }
    return value - shift;
  }

  /** One click picks the view, two more points bound the band that is removed. */
  private pickBreakCreate(x: number, y: number) {
    const d = this.doc;
    const pick = this.breakCreate;
    if (!d || !pick) return;
    if (pick.step === 'source') {
      const id = this.viewAt(x, y);
      const v = d.views.find((q) => q.id === id);
      if (!v || v.kind === 'detail') {
        this.app.setStatus(tr("Click a drawing view to shorten it."));
        return;
      }
      const f = this.frames.find((q) => q.id === v.id);
      const orientation: 'horizontal' | 'vertical' = f && f.x1 - f.x0 >= f.y1 - f.y0 ? 'horizontal' : 'vertical';
      this.selected = v.id;
      this.breakCreate = { ...pick, step: 'start', source: v.id, orientation };
      this.app.setStatus(tr("Click where the break band starts (Esc to cancel)."));
      this.drawHints();
      return;
    }
    const v = d.views.find((q) => q.id === pick.source);
    if (!v || !pick.orientation) { this.breakCreate = null; this.syncPanel(); return; }
    if (this.viewAt(x, y) !== v.id) {
      this.app.setStatus(tr("Click the band inside the view being shortened."));
      return;
    }
    const value = Math.round(this.breakValue(v, x, y, pick.orientation) * 1000) / 1000;
    if (pick.step === 'start') {
      this.breakCreate = { ...pick, step: 'end', start: value };
      this.app.setStatus(tr("Click where the break band ends (Esc to cancel)."));
      this.drawHints();
      return;
    }
    const start = pick.start ?? value;
    const lo = Math.min(start, value), hi = Math.max(start, value);
    const width = hi - lo;
    if (width < 1) {
      this.app.setStatus(tr("The break band needs a width."));
      return;
    }
    const s = this.effectiveScale(v);
    const gap = Math.round(Math.min(width * 0.8, 8 / Math.max(1e-6, s)) * 1000) / 1000;
    this.breakCreate = null;
    this.el.style.cursor = '';
    this.selected = v.id;
    this.update((doc) => {
      const q = doc.views.find((r) => r.id === v.id);
      if (!q) return;
      q.breaks = [...(q.breaks ?? []), { orientation: pick.orientation!, start: lo, end: hi, gap }].sort((a, b) => a.start - b.start);
    }, tr("Break view"));
    this.app.setStatus(tr("Break view created. Drag the view or edit the band in the panel."));
    this.drawHints();
    this.syncPanel();
  }

  /** Live ghost of the band that the Break View command will remove. */
  private drawBreakHint() {
    const d = this.doc;
    const pick = this.breakCreate;
    if (!d || !pick) return;
    const v = pick.source ? d.views.find((q) => q.id === pick.source) : null;
    const f = v ? this.frames.find((q) => q.id === v.id) : null;
    const px = this.px();
    const items: Item[] = [];
    if (pick.step === 'source') {
      const hover = this.hoverAt ? this.frames.find((q) => this.hoverAt && this.hoverAt[0] >= q.x0 - 3 && this.hoverAt[0] <= q.x1 + 3 && this.hoverAt[1] >= q.y0 - 3 && this.hoverAt[1] <= q.y1 + 3) : null;
      if (hover) items.push({ t: 'rect', x: hover.x0, y: hover.y0, w: hover.x1 - hover.x0, h: hover.y1 - hover.y0, sw: 1.8 * px });
    } else if (v && f && pick.orientation) {
      const hover = this.hoverAt;
      const s = this.effectiveScale(v);
      if (pick.step === 'end' && pick.start != null && hover) {
        const value = this.breakValue(v, hover[0], hover[1], pick.orientation);
        const shownStart = this.breakDisplayValue(v, pick.start);
        const shownValue = this.breakDisplayValue(v, value);
        const lo = Math.min(shownStart, shownValue), hi = Math.max(shownStart, shownValue);
        if (pick.orientation === 'horizontal') {
          items.push({ t: 'rect', x: v.x + lo * s, y: f.y0, w: (hi - lo) * s, h: f.y1 - f.y0, sw: 1.2 * px });
          items.push({ t: 'line', x1: v.x + shownStart * s, y1: f.y0, x2: v.x + shownStart * s, y2: f.y1, w: 1.6 * px, dash: [5 * px, 2 * px] });
        } else {
          items.push({ t: 'rect', x: f.x0, y: v.y - hi * s, w: f.x1 - f.x0, h: (hi - lo) * s, sw: 1.2 * px });
          items.push({ t: 'line', x1: f.x0, y1: v.y - shownStart * s, x2: f.x1, y2: v.y - shownStart * s, w: 1.6 * px, dash: [5 * px, 2 * px] });
        }
      } else if (hover) {
        if (pick.orientation === 'horizontal') items.push({ t: 'line', x1: hover[0], y1: f.y0, x2: hover[0], y2: f.y1, w: 1.6 * px, dash: [5 * px, 2 * px] });
        else items.push({ t: 'line', x1: f.x0, y1: hover[1], x2: f.x1, y2: hover[1], w: 1.6 * px, dash: [5 * px, 2 * px] });
      }
      items.push({ t: 'text', s: tr("BREAK"), x: f.x0, y: f.y1 + 3 * px, size: 9 * px });
    }
    this.paintHints(items, resolveDrawingStyle(d.style));
  }

  /** Adds a view; `at` places it where the user clicked, otherwise it is auto-placed. */
  addView(kind: DrawingViewKind, at?: [number, number], pickDetailWindow = false) {
    const d = this.doc;
    const b = this.app.bbox;
    if (!d || !b) return;
    if (kind === 'detail') {
      this.addDetailView(at, pickDetailWindow);
      this.placementScale = null;
      this.placementStyle = null;
      return;
    }
    if (kind === 'auxiliary') {
      const faces = this.app.faces.filter((f) => f.type === 'plane' && f.normal && f.frame);
      // The panel chooses the plane the auxiliary view looks square on. Without a
      // choice, fall back to the first planar face (old drawings, quick reviews).
      const face = faces.find((f) => f.name === this.auxiliaryFace) ?? faces[0];
      if (!face) {
        toast({ kind: 'warning', message: tr("Build a planar face before adding an auxiliary view.") });
        return;
      }
      const sheet = sheetDims(d);
      const id = this.nextViewId();
      const ref: FaceRef = { name: face.name, sig: { type: face.type, c: face.center, n: face.normal, area: face.area } };
      const scale = this.placementScale ?? d.scale;
      const displayStyle = this.placementStyle ?? 'visible';
      const hidden = displayStyle === 'hidden';
      this.selected = id;
      this.update((dd) => {
        dd.views.push({
          id, kind: 'auxiliary',
          x: at ? at[0] : Math.min(sheet.w - 40, 120),
          y: at ? at[1] : Math.max(70, sheet.h * 0.6),
          hidden, displayStyle, dims: false, auxiliary: { face: ref },
          ...(scale !== d.scale ? { scale } : {}),
        });
      }, tr("Add auxiliary view"));
      this.placementScale = null;
      this.placementStyle = null;
      return;
    }
    // A section is cut from the selected base view, exactly as Fusion asks for
    // a base view before the section line is drawn. The front view is the fallback.
    const orthographic = (v?: DrawingView) => !!v && ['front', 'back', 'top', 'bottom', 'left', 'right'].includes(v.kind);
    const picked = this.selected ? d.views.find((v) => v.id === this.selected) : undefined;
    const pickedSource = orthographic(picked) ? picked! : d.views.find((v) => v.kind === 'front');
    const seed = kind === 'section' ? this.sectionSeed : null;
    const seedSource = seed ? d.views.find((v) => v.id === seed.source) : undefined;
    const source = seedSource ?? pickedSource;
    const section = kind === 'section'
      ? {
        axis: seed?.axis ?? 'x' as SectionAxis,
        offset: seed?.offset ?? 0,
        flip: false,
        ...(source ? { source: source.id } : {}),
        ...(seed?.angle != null ? { angle: seed.angle } : {}),
        ...(seed?.at ? { at: seed.at } : {}),
        ...(seed?.arrow ? { arrow: seed.arrow } : {}),
        ...(seed?.normal ? { normal: seed.normal } : {}),
        ...(seed?.line ? { line: seed.line } : {}),
      }
      : undefined;
    const sized = kind === 'section'
      ? source && orthographic(source) ? source.kind : 'front'
      : kind;
    const [w, hh] = projectedSize(sized, b.min, b.max);
    const parent = kind === 'section' ? null : this.standardParent(kind);
    const sheet = sheetDims(d);
    const scale = this.placementScale ?? d.scale;
    const displayStyle = this.placementStyle ?? (kind === 'isometric' || kind === 'section' ? 'visible' : 'hidden');
    const hidden = displayStyle === 'hidden';
    // Place it in the first free spot along the top row.
    let x = at ? at[0] : 40 + (w * scale) / 2;
    let y = at ? at[1] : 30 + (hh * scale) / 2;
    // A projected view keeps one axis locked to its base, as in Fusion.
    if (parent && (kind === 'top' || kind === 'bottom')) x = parent.x;
    if (parent && (kind === 'left' || kind === 'right')) y = parent.y;
    if (!at) for (let tries = 0; tries < 20 && this.frames.some((f) => x + (w * scale) / 2 > f.x0 && x - (w * scale) / 2 < f.x1 && y + (hh * scale) / 2 > f.y0 && y - (hh * scale) / 2 < f.y1); tries++) {
      x += 30;
      if (x > sheet.w - 30) { x = 40; y += 30; }
    }
    const id = this.nextViewId();
    this.selected = id;
    this.update((dd) => {
      dd.views.push({
        id, kind, x, y, hidden, displayStyle, dims: false, centers: false,
        ...(scale !== d.scale ? { scale } : {}),
        ...(parent ? { parent: parent.id, projection: kind as 'left' | 'right' | 'top' | 'bottom' } : {}),
        ...(section ? { section } : {}),
      });
    }, tr("Add view"));
    this.placementScale = null;
    this.placementStyle = null;
    this.app.setStatus(tr("Drawing. Drag views to arrange them; use Layout, Annotate, Parts & Tables and Review for drawing commands."));
  }

  /** Turns centre marks or balloons on for every view, or off when they are all on. */
  toggleAllViewFlags(flag: 'centers' | 'balloons') {
    const d = this.doc;
    if (!d) return;
    const shows = (v: DrawingView) => flag === 'centers' ? v.centers !== false : !!v.balloons;
    const allOn = d.views.every(shows);
    this.update((doc) => {
      for (const v of doc.views) {
        if (flag === 'centers') v.centers = !allOn;
        else v.balloons = !allOn;
      }
    }, flag === 'centers' ? tr("Center marks") : tr("Balloons"));
  }

  /** A magnified circular window onto another view, placed beside it or at a click. */
  addDetailView(at?: [number, number], pickWindow = false): string | null {
    const d = this.doc;
    const b = this.app.bbox;
    if (!d || !b) return null;
    const sources = d.views.filter((v) => v.kind !== 'detail');
    if (!sources.length) {
      toast({ kind: 'warning', message: tr("Add a view before a detail view.") });
      return null;
    }
    const picked = this.selected ? sources.find((v) => v.id === this.selected) : undefined;
    // Fusion details the base view the user picked; front is the fallback.
    const source = picked ?? sources.find((v) => v.kind === 'front') ?? sources[0];
    const bounds = this.cache.get(source.id)?.result.bounds ?? [b.min[0], b.min[1], b.max[0], b.max[1]];
    // Centre the window on a hole when the view has one: there is geometry to
    // show, unlike the middle of a plain face.
    const modelCentre: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    const dir = viewRequest(source, modelCentre).dir;
    const u = normalize(viewRequest(source, modelCentre).x);
    const up = cross(dir, u);
    const holes = this.app.edges
      .filter((e) => e.type === 'circle' && e.center && e.axis && Math.abs(dot(e.axis, dir)) > 0.999)
      .map((e) => ({ x: dot(e.center!, u), y: -dot(e.center!, up), r: e.radius ?? 0 }))
      .filter((hole) => hole.x >= bounds[0] && hole.x <= bounds[2] && hole.y >= bounds[1] && hole.y <= bounds[3]);
    const centre = holes[0];
    const cx = centre ? centre.x : (bounds[0] + bounds[2]) / 2;
    const cy = centre ? centre.y : (bounds[1] + bounds[3]) / 2;
    const radius = centre ? Math.max(6, centre.r * 2.5) : Math.max(4, Math.min(bounds[2] - bounds[0], bounds[3] - bounds[1]) * 0.25);
    const magnification = this.placementScale ?? 2;
    const displayStyle = this.placementStyle ?? 'visible';
    const hidden = displayStyle === 'hidden';
    const size = radius * 2 * (source.scale ?? d.scale) * magnification;
    const frame = this.frames.find((f) => f.id === source.id);
    const sheet = sheetDims(d);
    const x = at ? at[0] : frame ? Math.min(sheet.w - 25 - size / 2, frame.x1 + 14 + size / 2) : 40 + size / 2;
    const y = at ? at[1] : frame ? Math.max(25 + size / 2, frame.y0 + size / 2) : 40 + size / 2;
    const id = this.nextViewId();
    this.selected = id;
    this.update((dd) => {
      dd.views.push({
        id, kind: 'detail', x, y, hidden, displayStyle, dims: false,
        detail: { source: source.id, x: cx, y: cy, radius, scale: magnification },
      });
    }, tr("Add detail view"));
    this.placementScale = null;
    this.placementStyle = null;
    if (pickWindow) this.startDetailPick(id);
    return id;
  }

  /** Detail command: the window is drawn on the base view before the detail is placed. */
  private pickDetailCreate(x: number, y: number) {
    const d = this.doc;
    const pick = this.detailCreate;
    if (!d || !pick) return;
    const source = d.views.find((v) => v.id === pick.source);
    if (!source) { this.detailCreate = null; this.pendingView = null; return; }
    if (pick.step === 'place') {
      this.placeDetailCreate(x, y);
      return;
    }
    if (this.viewAt(x, y) !== source.id) {
      this.app.setStatus(tr("Click inside the base view to set the detail window."));
      return;
    }
    const local = this.localAt(source, x, y);
    if (!local) { this.app.setStatus(tr("This view has not been projected yet.")); return; }
    if (pick.step === 'centre') {
      this.detailCreate = { source: source.id, step: 'radius', centre: local };
      this.hoverAt = [x, y];
      this.drawHints();
      this.app.setStatus(tr("Click a point on the window rim to set its size."));
      return;
    }
    const radius = Math.max(2, Math.hypot(local[0] - pick.centre![0], local[1] - pick.centre![1]));
    this.detailCreate = { source: source.id, step: 'place', centre: pick.centre, radius };
    this.hoverAt = [x, y];
    this.drawHints();
    this.app.setStatus(tr("Click on the sheet where the detail view should sit (Esc to cancel)."));
  }

  /**
   * Third click of the detail command. Fusion draws the window first, so the
   * detail view is only added once its source, centre and radius are known.
   */
  private placeDetailCreate(x: number, y: number) {
    const d = this.doc;
    const pick = this.detailCreate;
    if (!d || !pick || pick.step !== 'place' || !pick.centre || !pick.radius) return;
    if (!d.views.some((v) => v.id === pick.source)) { this.detailCreate = null; this.pendingView = null; return; }
    const id = this.nextViewId();
    this.selected = id;
    this.pendingView = null;
    this.detailCreate = null;
    this.hoverAt = null;
    this.el.style.cursor = '';
    const magnification = this.placementScale ?? 2;
    const displayStyle = this.placementStyle ?? 'visible';
    const hidden = displayStyle === 'hidden';
    this.update((dd) => {
      dd.views.push({
        id, kind: 'detail', x, y, hidden, displayStyle, dims: false,
        detail: { source: pick.source, x: pick.centre![0], y: pick.centre![1], radius: pick.radius!, scale: magnification },
      });
    }, tr("Add detail view"));
    this.placementScale = null;
    this.placementStyle = null;
    this.app.setStatus(tr("Detail view placed; its window was drawn on the base view."));
    this.hintLayer.innerHTML = '';
  }

  /** Section command: the cutting line is put on the base view before the section exists. */
  private pickSectionCreate(x: number, y: number) {
    const d = this.doc;
    const pick = this.sectionCreate;
    if (!d || !pick) return;
    if (pick.step === 'source') {
      const hitId = this.viewAt(x, y);
      const hit = hitId ? d.views.find((v) => v.id === hitId) : undefined;
      if (!hit || hit.kind === 'section' || hit.kind === 'detail') {
        this.app.setStatus(tr("Section view: click a base or projected view to section."));
        return;
      }
      this.clearNoteSelection(false);
      this.selectedDimension = null;
      this.selectedStandardDim = null;
      this.selectedRoughness = null;
      this.selectedDatum = null;
      this.selectedFrame = null;
      this.selected = hit.id;
      this.browserFocus = `view:${hit.id}`;
      this.drawSelection();
      this.sectionCreate = { source: hit.id, step: 'start' };
      this.el.style.cursor = 'crosshair';
      this.app.setStatus(tr("Section view: click the start of the cutting line on the selected view (Esc to cancel)."));
      this.drawHints();
      this.syncPanel();
      return;
    }
    const source = d.views.find((v) => v.id === pick.source);
    if (!source) { this.sectionCreate = null; this.pendingView = null; return; }
    if (pick.step === 'start') {
      if (this.viewAt(x, y) !== source.id) {
        this.app.setStatus(tr("Click inside the base view to start the cutting line."));
        return;
      }
      const s = this.effectiveScale(source);
      const start: [number, number] = [(x - source.x) / s, -(y - source.y) / s];
      this.sectionCreate = { ...pick, step: 'end', start };
      this.hoverAt = [x, y];
      this.drawHints();
      this.app.setStatus(tr("Click a second point on the base view to set the cutting line direction."));
      return;
    }
    if (pick.step === 'end') {
      if (this.viewAt(x, y) !== source.id) {
        this.app.setStatus(tr("Click the second cutting-line point inside the base view."));
        return;
      }
      const s = this.effectiveScale(source);
      const end: [number, number] = [(x - source.x) / s, -(y - source.y) / s];
      const start = pick.start!;
      const dx = end[0] - start[0], dy = end[1] - start[1];
      const len = Math.hypot(dx, dy);
      if (len < 0.5) {
        this.app.setStatus(tr("The cutting line needs two different points."));
        return;
      }
      const ux = dx / len, uy = dy / len;
      // Arrows point to the right of the drawn line, so drawing downwards
      // looks from +X exactly like the old vertical cut.
      const nx = uy, ny = -ux;
      const b = this.app.bbox;
      if (!b) return;
      const centre: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
      const basis = viewBasis(source, centre);
      const line = normalize([
        basis.u[0] * ux + basis.up[0] * uy,
        basis.u[1] * ux + basis.up[1] * uy,
        basis.u[2] * ux + basis.up[2] * uy,
      ]);
      const normal = normalize([
        basis.u[0] * nx + basis.up[0] * ny,
        basis.u[1] * nx + basis.up[1] * ny,
        basis.u[2] * nx + basis.up[2] * ny,
      ]);
      const axis: SectionAxis = Math.abs(normal[0]) >= Math.abs(normal[1]) && Math.abs(normal[0]) >= Math.abs(normal[2])
        ? 'x' : Math.abs(normal[1]) >= Math.abs(normal[2]) ? 'y' : 'z';
      const offset = start[0] * nx + start[1] * ny;
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      this.sectionCreate = {
        ...pick, step: 'place', start,
        angle, at: start, arrow: [nx, ny], axis, offset, normal, line,
      };
      this.hoverAt = [x, y];
      this.drawHints();
      this.app.setStatus(tr("Click on the sheet where the section view should sit (Esc to cancel)."));
      return;
    }
    this.sectionSeed = {
      source: pick.source,
      axis: pick.axis ?? 'x', offset: pick.offset ?? 0,
      ...(pick.angle != null ? { angle: pick.angle } : {}),
      ...(pick.at ? { at: pick.at } : {}),
      ...(pick.arrow ? { arrow: pick.arrow } : {}),
      ...(pick.normal ? { normal: pick.normal } : {}),
      ...(pick.line ? { line: pick.line } : {}),
    };
    this.sectionCreate = null;
    this.pendingView = null;
    this.hoverAt = null;
    this.el.style.cursor = '';
    this.hintLayer.innerHTML = '';
    this.addView('section', [x, y]);
    this.sectionSeed = null;
  }

  /** Ghost of the detail window or the section cutting line while the command runs. */
  /** Fusion previews the base view's frame at the pointer before it is placed. */
  private drawPlacementHint() {
    const d = this.doc;
    const p = this.hoverAt;
    const kind = this.pendingView;
    if (!d || !p || !kind || !this.hintLayer) return;
    const [mw, mh] = this.app.bbox ? projectedSize(kind, this.app.bbox.min, this.app.bbox.max) : [50, 40];
    const s = this.placementScale ?? d.scale;
    const w = Math.max(20, mw * s), h = Math.max(15, mh * s);
    const style = resolveDrawingStyle(d.style);
    const x = p[0] - w / 2, y = p[1] - h / 2;
    this.paintHints([
      { t: 'rect', x, y, w, h, sw: Math.max(style.lineWidth, 0.35) },
      { t: 'text', s: VIEW_LABELS[kind], x: p[0], y: y - 2, size: Math.max(5, style.textHeight * 1.4), anchor: 'middle' },
      { t: 'text', s: scaleLabel(s), x: p[0], y: y + h + 5, size: Math.max(3.2, style.textHeight * 0.9), anchor: 'middle' },
    ], style);
  }

  private drawDerivedHint() {
    const d = this.doc;
    if (!d) return;
    const source = (id: string) => d.views.find((v) => v.id === id);
    const px = this.px();
    const items: Item[] = [];
    const detail = this.detailCreate;
    if (detail) {
      const base = source(detail.source);
      const centre = base && detail.centre ? this.sheetPoint(base, detail.centre) : null;
      if (centre) {
        const hoverR = this.hoverAt ? Math.hypot(this.hoverAt[0] - centre[0], this.hoverAt[1] - centre[1]) : 0;
        const radius = detail.radius
          ? detail.radius * this.effectiveScale(base!)
          : detail.step === 'radius' ? hoverR : 4 * px;
        items.push({ t: 'circle', x: centre[0], y: centre[1], r: Math.max(2 * px, radius), sw: 1.8 * px });
        items.push({ t: 'circle', x: centre[0], y: centre[1], r: 1.6 * px, sw: 1.4 * px });
        if (detail.step === 'place') {
          const at = this.hoverAt ?? centre;
          const r = detail.radius ? detail.radius * 2 * this.effectiveScale(base!) : 12 * px;
          items.push({ t: 'circle', x: at[0], y: at[1], r: Math.max(4 * px, r), sw: 1.4 * px });
          items.push({ t: 'text', s: VIEW_LABELS.detail, x: at[0], y: at[1] - r - 2 * px, size: 10 * px, anchor: 'middle' });
        }
      }
      this.paintHints(items, resolveDrawingStyle(d.style));
      return;
    }
    const section = this.sectionCreate;
    if (section) {
      const base = source(section.source);
      if (base) {
        const s = this.effectiveScale(base);
        const frame = this.frames.find((f) => f.id === base.id);
        const x0 = frame ? frame.x0 - 4 : base.x - 40 * s;
        const y0 = frame ? frame.y0 - 4 : base.y - 30 * s;
        const x1 = frame ? frame.x1 + 4 : base.x + 40 * s;
        const y1 = frame ? frame.y1 + 4 : base.y + 30 * s;
        let at: [number, number] | null = null;
        let angle = 90;
        if (section.step === 'start') {
          if (this.hoverAt) {
            items.push({ t: 'circle', x: this.hoverAt[0], y: this.hoverAt[1], r: 1.2 * px, sw: 1.5 * px });
          }
        } else if (section.step === 'end' && section.start && this.hoverAt) {
          const end: [number, number] = [(this.hoverAt[0] - base.x) / s, -(this.hoverAt[1] - base.y) / s];
          const dx = end[0] - section.start[0], dy = end[1] - section.start[1];
          if (Math.hypot(dx, dy) > 0.5) angle = (Math.atan2(dy, dx) * 180) / Math.PI;
          at = section.start;
        } else if (section.step === 'place' && section.at) {
          at = section.at;
          angle = section.angle ?? 90;
        }
        if (at) {
          const cx = base.x + at[0] * s, cy = base.y - at[1] * s;
          const rad = (angle * Math.PI) / 180;
          const dx = Math.cos(rad), dy = -Math.sin(rad);
          const ends = clipLineToRect(cx, cy, dx, dy, x0, y0, x1, y1);
          if (ends) items.push({ t: 'line', x1: ends[0][0], y1: ends[0][1], x2: ends[1][0], y2: ends[1][1], w: 1.6 * px, dash: [5 * px, 2 * px] });
          items.push({ t: 'circle', x: cx, y: cy, r: 1 * px, sw: 1.5 * px });
          if (section.step === 'place' && this.hoverAt) {
            const [mw, mh] = projectedSize(['front', 'back', 'top', 'bottom', 'left', 'right'].includes(base.kind) ? base.kind : 'front', this.app.bbox?.min ?? [0, 0, 0], this.app.bbox?.max ?? [0, 0, 0]);
            items.push({ t: 'rect', x: this.hoverAt[0] - (mw * s) / 2, y: this.hoverAt[1] - (mh * s) / 2, w: mw * s, h: mh * s, sw: 1.4 * px });
            items.push({ t: 'text', s: VIEW_LABELS.section, x: this.hoverAt[0], y: this.hoverAt[1] - (mh * s) / 2 - 2 * px, size: 10 * px, anchor: 'middle' });
          }
        }
      }
      this.paintHints(items, resolveDrawingStyle(d.style));
      return;
    }
    this.hintLayer.innerHTML = '';
  }

  /** Waits for the user to pick a detail window on its source view. */
  startDetailPick(id: string) {
    const detail = this.doc?.views.find((v) => v.id === id && v.kind === 'detail');
    if (!detail?.detail) return;
    this.detailPick = { id, step: 'centre', source: detail.detail.source };
    this.pendingView = null;
    this.el.style.cursor = 'crosshair';
    this.app.setStatus(tr("Detail view placed. Click the window centre on the source view (Esc to keep the automatic window)."));
    this.el.focus({ preventScroll: true });
  }

  /** Two clicks on the source view: the window centre, then a point on its rim. */
  private pickDetailPoint(x: number, y: number) {
    const pick = this.detailPick;
    const d = this.doc;
    if (!pick || !d) return;
    const view = d.views.find((v) => v.id === pick.id);
    if (!view?.detail) { this.detailPick = null; return; }
    const id = this.viewAt(x, y);
    if (!id || id === view.id) {
      this.app.setStatus(tr("Click inside the source view, away from the detail view."));
      return;
    }
    const source = d.views.find((v) => v.id === id);
    const pr = this.cache.get(id)?.result;
    if (!source || !pr?.bounds) { this.app.setStatus(tr("This view has not been projected yet.")); return; }
    const local: [number, number] = this.localAt(source, x, y)!;
    if (pick.step === 'centre') {
      this.detailPick = { id: pick.id, step: 'radius', source: id, centre: local };
      this.update((doc) => {
        const q = doc.views.find((r) => r.id === pick.id);
        if (!q?.detail) return;
        q.detail.source = id;
        q.detail.x = local[0];
        q.detail.y = local[1];
      }, tr("Detail centre"));
      this.app.setStatus(tr("Click a point on the window rim to set its size."));
      return;
    }
    const centre = pick.centre ?? [view.detail.x, view.detail.y];
    const radius = Math.max(2, Math.hypot(local[0] - centre[0], local[1] - centre[1]));
    this.detailPick = null;
    this.el.style.cursor = '';
    this.update((doc) => {
      const q = doc.views.find((r) => r.id === pick.id);
      if (q?.detail) q.detail.radius = radius;
    }, tr("Detail radius"));
    this.app.setStatus(tr("Detail window set. Drag the detail view to a free place on the sheet."));
  }

  // ---------- export ----------

  /** Waits for both queued model edits and their projections before exporting. */
  private async projected(): Promise<boolean> {
    const drawing = this.doc;
    const stillOpen = () => this.active && this.doc === drawing;
    if (!drawing || !stillOpen()) return false;
    for (;;) {
      await this.app.whenBuilt();
      if (!stillOpen()) return false;
      const version = this.app.buildVersion;
      await this.refresh();
      while (this.pending || this.refreshAgain) {
        await new Promise((r) => setTimeout(r, 50));
        if (!stillOpen()) return false;
      }
      // Another edit may have arrived while the projection was running.
      await this.app.whenBuilt();
      if (!stillOpen()) return false;
      if (version === this.app.buildVersion) return true;
    }
  }

  async exportPdf() {
    if (!(await this.projected())) return;
    const saved = this.activeSheet;
    const pages: { items: Item[]; w: number; h: number }[] = [];
    try {
      for (let i = 0; i < this.sheetCount; i++) {
        // Only touched sheets have projections: bring them in as we go.
        if (i !== saved) { this.activeSheet = i; await this.refresh(); while (this.pending) await new Promise((r) => setTimeout(r, 50)); }
        const s = this.sheet();
        pages.push({ items: s.items, w: s.w, h: s.h });
      }
    } finally {
      this.activeSheet = saved;
      this.render();
      this.syncPanel();
    }
    download(toPdfPages(pages, this.app.store.doc.name) as BlobPart, `${safeName(this.app.store.doc.name)}.pdf`, 'application/pdf');
  }

  async exportSvg() {
    if (!(await this.projected())) return;
    const s = this.sheet();
    const font = drawingFontFamily(resolveDrawingStyle(this.doc?.style).font);
    download(toSvg(s.items, s.w, s.h, { font }), `${safeName(this.app.store.doc.name)}.svg`, 'image/svg+xml');
  }

  async exportDxf() {
    if (!(await this.projected())) return;
    const s = this.sheet();
    download(toDxf(s.items, s.w, s.h), `${safeName(this.app.store.doc.name)}.dxf`, 'application/dxf');
  }
}

const bomReserve = (rows: number) => rows ? 8 + Math.min(rows, 10) * 4 : 0;

/** PropertyManager for the drawing: sheet, scale, views and title block. */
export class DrawingPanel extends PropertyPanel {
  title = tr("Browser");
  icon = 'file';
  confirm = false;
  showClose = false;
  readonly ws: DrawingWorkspace;

  private get focus() { return this.ws.browserFocus; }
  private set focus(value: string) { this.ws.browserFocus = value; }

  constructor(private app: App, ws: DrawingWorkspace) {
    super();
    this.ws = ws;
    this.closeLabel = tr("Back to Model");
    this.onCloseClick = () => app.closeDrawing();
  }

  ok() {
    return true;
  }

  render(): HTMLElement[] {
    const d = this.ws.doc;
    if (!d) return [];
    // The browser stays on the left; the selected object's properties sit in
    // the right task pane, as in Fusion's drawing workspace.
    return [this.browser(d)];
  }

  /** The properties palette heading, named for the object picked. */
  /** Ribbon commands open a specific properties palette, as Fusion does. */
  showFocus(target: string) {
    this.focus = target;
  }

  propertiesTitle(): string {
    const ws = this.ws;
    const command = ws.commandFocus();
    if (command === 'dimension') return tr("Dimension");
    if (command === 'centerline') return ws.currentCenterMode() === 'mark' ? tr("Centre Mark") : tr("Centreline");
    if (command === 'curve') return tr("Curve Min Max");
    if (command === 'view') return tr("Create View");
    if (command === 'text') return ws.activeTextMode() === 'leader' ? tr("Leader Text") : tr("Text");
    if (command === 'roughness') return tr("Surface roughness");
    if (ws.selectedText || ws.selectedRevision || ws.selectedWeld || ws.selectedStandardDim || ws.selectedDimension || ws.selectedRoughness || ws.selectedDatum || ws.selectedFrame) return tr("Annotation Properties");
    if (this.focus.startsWith('view:')) return tr("View Properties");
    if (this.focus === 'title') return tr("Title Block Properties");
    if (this.focus === 'style') return tr("Sheet Format Properties");
    if (this.focus === 'docsettings') return tr("Document Settings Properties");
    return tr("Sheet Properties");
  }

  /** Fusion's right-side properties palette for the selected drawing object. */
  renderProperties(): HTMLElement[] {
    const d = this.ws.doc;
    if (!d) return [];
    const out = this.focusProperties(d);
    // The palette heading already names the object, so a lone section's own
    // heading would repeat it; several sections keep theirs as group names.
    if (out.length === 1 && out[0].classList.contains('pm-section')) out[0].classList.add('headless');
    return out;
  }

  /** Fusion-style drawing browser: a sheet owns its views, annotations and resources. */
  private browser(d: NonNullable<DrawingWorkspace['doc']>) {
    const ws = this.ws;
    const root = h('div', { class: 'drawing-browser' });
    const sheetName = d.customSheet ? tr("Custom {0} × {1}", [String(Math.round(d.customSheet.w)), String(Math.round(d.customSheet.h))]) : `${d.sheet} ${d.landscape ? tr("Landscape") : tr("Portrait")}`;
    const head = h('div', { class: 'browser-head' }, icon('file', 16), h('div', { class: 'grow' }, tr("Drawing")), h('span', { class: 'browser-sub' }, sheetName));
    root.append(head);
    const open = (key?: string) => !key || !ws.collapsedFolders.has(key);
    const folder = (label: string, depth = 0, key?: string) => {
      const b = h('button', {
        class: 'browser-folder', type: 'button', 'aria-expanded': key ? String(open(key)) : undefined,
        ...(depth ? { style: { paddingLeft: `${8 + depth * 14}px` } } : {}),
      }, key ? icon(open(key) ? 'chevronDown' : 'chevronRight', 12) : null, icon('files', 14), label);
      if (key) b.addEventListener('click', () => {
        if (open(key)) ws.collapsedFolders.add(key);
        else ws.collapsedFolders.delete(key);
        this.app.refreshPanel();
      });
      return b;
    };
    const row = (label: string, target: string, iconName: Parameters<typeof icon>[0], sub?: string, depth = 0, onPick?: () => void, active = false, trailing?: HTMLElement) => {
      const b = h('button', {
        class: `browser-row${active || this.focus === target ? ' on' : ''}`, type: 'button',
        ...(depth ? { style: { paddingLeft: `${8 + depth * 14}px`, flex: '1', minWidth: '0' } } : trailing ? { style: { flex: '1', minWidth: '0' } } : {}),
      }, icon(iconName, 14), h('span', { class: 'grow' }, label), sub ? h('span', { class: 'browser-sub' }, sub) : null);
      b.addEventListener('click', () => {
        if (onPick) { onPick(); this.app.showDrawingTaskPane(this, true); return; }
        this.focus = target;
        this.app.showDrawingTaskPane(this, true);
        if (target.startsWith('view:')) {
          ws.select(target.slice(5));
          // The view may already be selected (a newly added view is); the tree still
          // has to switch to its settings.
          ws.refreshPanel();
        } else ws.refreshPanel();
      });
      return trailing ? h('div', { class: 'browser-line' }, b, trailing) : b;
    };
    const model = `${this.app.store.doc.name}.${this.app.store.doc.kind === 'assembly' ? 'iam' : 'ipt'}`;
    // Fusion keeps document-wide preferences above the sheet, not inside it.
    root.append(row(tr("Document Settings"), 'docsettings', 'settings', `${this.app.store.doc.units} · GB`, 1));
    // The sheet is the root object, as in Fusion; views and annotations hang from it.
    root.append(row(`${tr("Sheet {0}", [String(ws.activeSheetIndex + 1)])}`, 'sheet', 'drawingBaseView', '', 0));
    root.append(row(tr("Model Views"), 'model', 'viewOrientation', model, 1));
    root.append(folder(`${tr("Views")} ${d.views.length}`, 1, 'views'));
    const byId = new Map(d.views.map((v) => [v.id, v]));
    const emit = (v: DrawingView, depth: number) => {
      const i = d.views.indexOf(v) + 1;
      const eye = h('button', {
        class: 'icon-btn browser-eye', type: 'button',
        'aria-label': `${v.visible === false ? tr("Show") : tr("Hide")} ${VIEW_LABELS[v.kind]} view`,
        title: v.visible === false ? tr("Show view") : tr("Hide view"),
      }, icon(v.visible === false ? 'eyeOff' : 'eye', 14));
      eye.addEventListener('click', (event) => { event.stopPropagation(); ws.setViewVisible(v.id, v.visible === false); });
      root.append(row(
        `${tr("View {0}", [String(i)])}: ${VIEW_LABELS[v.kind]}${v.parent ? ` · ${tr("Projected")}` : ''}${v.breakAlignment ? ` · ${tr("Alignment broken")}` : ''}${v.breaks?.length ? ` · ${tr("Break")}` : ''}${v.breakouts?.length ? ` · ${tr("Breakout")}` : ''}${v.rotation ? ` · ${v.rotation}°` : ''}`,
        `view:${v.id}`, v.kind === 'isometric' ? 'viewIso' : 'drawingBaseView',
        v.scale ? scaleLabel(v.scale) : '', depth, undefined, false, eye,
      ));
      const pick = (fn: () => void) => { this.focus = `view:${v.id}`; fn(); };
      for (const dim of (d.dimensions ?? []).filter((q) => q.view === v.id)) {
        root.append(row(
          `${tr("Dimension")}${dim.text ? ` · ${dim.text}` : dim.kind && dim.kind !== 'aligned' ? ` · ${dim.kind}` : ''}`,
          `ann:${dim.id}`, 'smartDimension', dim.prefix ?? '', depth + 1,
          () => pick(() => ws.selectDimension(dim.id)), ws.selectedDimension === dim.id,
        ));
      }
      for (const text of (d.texts ?? []).filter((q) => q.leader?.view === v.id)) {
        root.append(row(text.text.split(/\r?\n/)[0] || tr("Leader text"), `ann:${text.id}`, 'drawingLeaderText', '', depth + 1,
          () => pick(() => ws.selectText(text.id)), ws.selectedText === text.id));
      }
      for (const rough of (d.roughness ?? []).filter((q) => q.view === v.id)) {
        root.append(row(`${rough.parameter} ${formatNumber(rough.value, 1)}`, `ann:${rough.id}`, 'drawingSurfaceFinish', '', depth + 1,
          () => pick(() => ws.selectRoughness(rough.id)), ws.selectedRoughness === rough.id));
      }
      for (const datum of (d.datums ?? []).filter((q) => q.view === v.id)) {
        root.append(row(`${tr("Datum")} ${datum.label}`, `ann:${datum.id}`, 'drawingDatum', '', depth + 1,
          () => pick(() => ws.selectDatum(datum.id)), ws.selectedDatum === datum.id));
      }
      for (const frame of (d.featureFrames ?? []).filter((q) => q.view === v.id)) {
        root.append(row(`${tr("Feature control frame")}${frame.diameter ? ' Ø' : ''}${formatNumber(frame.tolerance, 2)}`, `ann:${frame.id}`, 'drawingFeatureFrame', '', depth + 1,
          () => pick(() => ws.selectFrame(frame.id)), ws.selectedFrame === frame.id));
      }
      for (const weld of (d.welds ?? []).filter((q) => q.view === v.id)) {
        root.append(row(tr("Weld symbol"), `ann:${weld.id}`, 'drawingWeld', weld.size ? formatNumber(weld.size, 1) : '', depth + 1,
          () => pick(() => ws.selectWeld(weld.id)), ws.selectedWeld === weld.id));
      }
      for (const cl of (d.centerlines ?? []).filter((q) => q.view === v.id)) {
        const label = cl.kind === 'mark' ? tr("Centre mark")
          : cl.kind === 'symmetry' ? tr("Symmetry centreline")
            : cl.kind === 'circular' ? tr("Circular centreline") : tr("Centreline");
        root.append(row(label, `ann:${cl.id}`, 'centerline', '', depth + 1,
          () => pick(() => ws.selectCenterline(cl.id)), ws.selectedCenterline === cl.id));
      }
      for (const callout of (d.callouts ?? []).filter((q) => q.view === v.id)) {
        const openCallout = () => { ws.browserFocus = 'symbols'; ws.refreshPanel(); };
        root.append(row(callout.text.split(/\r?\n/)[0] || tr("Callout"), `ann:${callout.id}`, 'text', '', depth + 1,
          () => pick(openCallout)));
      }
      for (const child of d.views.filter((q) => q.parent === v.id)) emit(child, depth + 1);
    };
    if (open('views')) {
      for (const v of d.views) if (!v.parent || !byId.has(v.parent)) emit(v, 2);
      if (!d.views.length) root.append(h('div', { class: 'browser-empty', style: { paddingLeft: '74px' } }, tr("No views yet. Add them one by one from Model Views.")));
    }
    root.append(folder(tr("Annotations"), 1, 'annotations'));
    if (open('annotations')) {
      root.append(row(tr("Text"), 'texts', 'text', `${(d.texts ?? []).length}`, 2));
      root.append(row(tr("Revision Clouds"), 'revisions', 'cloud', `${(d.revisions ?? []).length}`, 2));
      root.append(row(tr("Sketches"), 'sketches', 'sketch', `${(d.sketches ?? []).length}`, 2));
    }
    root.append(folder(tr("Drawing Resources"), 1, 'resources'));
    if (open('resources')) {
      root.append(row(tr("Sheet Format"), 'style', 'file', `${d.sheet} · ${resolveDrawingStyle(d.style).font === 'gb' ? tr("GB long imitation Song") : tr("Sans-serif")}`, 2));
      root.append(row(tr("Frame"), 'sheet', 'files', d.frame === 'gb' ? tr("GB frame (binding edge)") : tr("No frame"), 2));
      root.append(row(tr("Title Block"), 'title', 'files', d.showTitleBlock === false ? tr("Hidden") : (d.title || this.app.store.doc.name), 2));
      root.append(row(tr("Change Table"), 'changes', 'files', d.showRevisionTable === true ? tr("Inserted") : tr("Not inserted"), 2));
      root.append(row(tr("Sketched Symbols"), 'symbols', 'centerline', '', 2));
    }
    return root;
  }

  /** Settings for the node picked in the browser; nothing else is shown. */
  private focusProperties(d: NonNullable<DrawingWorkspace['doc']>): HTMLElement[] {
    const ws = this.ws;
    const command = ws.commandFocus();
    if (command === 'dimension') return [this.dimensionCommandSection()];
    if (command === 'centerline') return [this.centerCommandSection()];
    if (command === 'curve') return [this.curveCommandSection()];
    if (command === 'view') return [this.viewCommandSection()];
    if (command === 'text') return [this.textCommandSection()];
    if (command === 'roughness') return [this.roughnessCommandSection()];
    // A picked annotation opens only its own editor, as Fusion does, even when
    // the browser is still sitting on the Symbols folder that launched it.
    if (ws.selectedText) return [this.textsSection(d)];
    if (ws.selectedRevision) return [this.revisionsSection(d)];
    if (ws.selectedWeld) return [this.weldsSection(d)];
    if (ws.selectedStandardDim) return [this.dimensionsSection(d)];
    if (ws.selectedDimension) return [this.dimensionsSection(d)];
    if (ws.selectedRoughness) return [this.roughnessSection(d)];
    if (ws.selectedDatum) return [this.datumSection(d)];
    if (ws.selectedFrame) return [this.featureFrameSection(d)];
    if (ws.selectedCenterline) return [this.centerlinesSection(d)];
    if (this.focus === 'symbols') return [this.symbolSection(d), this.dimensionsSection(d), this.centerlinesSection(d), this.calloutsSection(d), this.roughnessSection(d), this.datumSection(d), this.featureFrameSection(d), this.weldsSection(d)];
    if (this.focus === 'dimensions') return [this.dimensionsSection(d)];
    if (this.focus === 'sketches') return [this.sketchesSection(d)];
    if (this.focus === 'texts') return [this.textsSection(d)];
    if (this.focus === 'revisions') return [this.revisionsSection(d)];
    if (this.focus.startsWith('view:')) {
      const v = d.views.find((q) => q.id === this.focus.slice(5));
      if (!v) { this.focus = 'sheet'; return this.focusProperties(d); }
      return [section(tr("View"), [this.viewRow(v)])];
    }
    if (this.focus === 'title') return [this.titleSection(d)];
    if (this.focus === 'style') return [this.styleSection(d)];
    if (this.focus === 'docsettings') return [this.documentSettingsSection(d)];
    if (this.focus === 'changes') return [this.changeSection(d)];
    if (this.focus === 'model') return [this.modelViewSection()];
    return [this.sheetSection(d)];
  }

  /** The Dimension command's own palette, not the whole sheet browser. */
  private dimensionCommandSection() {
    const ws = this.ws;
    const app = this.app;
    const labels: Record<DimensionMode, string> = {
      aligned: tr("Linear"), horizontal: tr("Horizontal"), vertical: tr("Vertical"),
      diameter: tr("Diameter"), radius: tr("Radius"), angular: tr("Angular"),
      ordinate: tr("Ordinate"), jogged: tr("Jogged radial"), arclength: tr("Arc length"),
    };
    const mode = ws.currentDimensionMode();
    const group = (label: string) => h('div', { class: 'field-group' }, label);
    const prefixChip = (label: string, value: string, title: string) => {
      const b = h('button', { class: `btn small${ws.dimPrefix === value ? ' primary' : ''}`, type: 'button', title }, label);
      b.addEventListener('click', () => {
        ws.dimPrefix = ws.dimPrefix === value ? '' : value;
        ws.refreshPanel();
      });
      return b;
    };
    const unit = UNIT_SYSTEMS[app.store.doc.units];
    const tolOn = ws.dimTolUpper != null || ws.dimTolLower != null;
    const tolBody = h('div', { class: 'pm-sub', hidden: !tolOn },
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Upper deviation")),
        (() => {
          const i = h('input', { class: 'input', type: 'number', step: '0.001', value: ws.dimTolUpper == null ? '' : String(ws.dimTolUpper), 'aria-label': tr("Upper deviation") }) as HTMLInputElement;
          i.addEventListener('change', () => { ws.dimTolUpper = i.value.trim() === '' ? null : Number(i.value); ws.refreshPanel(); });
          return i;
        })()),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Lower deviation")),
        (() => {
          const i = h('input', { class: 'input', type: 'number', step: '0.001', value: ws.dimTolLower == null ? '' : String(ws.dimTolLower), 'aria-label': tr("Lower deviation") }) as HTMLInputElement;
          i.addEventListener('change', () => { ws.dimTolLower = i.value.trim() === '' ? null : Number(i.value); ws.refreshPanel(); });
          return i;
        })()));
    const tolToggle = checkbox(tr("Tolerance"), tolOn, (v) => {
      ws.dimTolUpper = v ? (ws.dimTolUpper ?? 0.02) : null;
      ws.dimTolLower = v ? (ws.dimTolLower ?? -0.02) : null;
      tolBody.hidden = !v;
      ws.refreshPanel();
    });
    const lastDim = (this.ws.doc?.dimensions ?? []).at(-1);
    const editLast = h('button', { class: 'btn small', type: 'button', 'aria-label': tr("Edit dimension") }, icon('settings', 14), tr("Edit the last dimension"));
    editLast.addEventListener('click', () => {
      if (!lastDim) return;
      ws.selectDimension(lastDim.id);
      ws.cancelCommand();
    });
    return section(tr("Dimension"), [
      group(tr("Text")),
      h('div', { class: 'row', style: { gap: '4px' } },
        prefixChip('XX', '', tr("Measured value")),
        prefixChip('Ø', 'Ø', tr("Diameter symbol")),
        prefixChip('R', 'R', tr("Radius symbol")),
        prefixChip('±', '±', tr("Plus-minus"))),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Insert symbol")),
        h('div', { class: 'row', style: { gap: '4px' } },
          h('button', { class: 'btn small', type: 'button', onclick: () => { ws.dimPrefix = 'Ø'; ws.refreshPanel(); } }, 'Ø'),
          h('button', { class: 'btn small', type: 'button', onclick: () => { ws.dimPrefix = 'SR'; ws.refreshPanel(); } }, tr("SR")),
          h('button', { class: 'btn small', type: 'button', onclick: () => { ws.dimPrefix = '□'; ws.refreshPanel(); } }, '□'))),
      group(tr("Properties")),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Type")), h('div', { class: 'input' }, labels[mode])),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Design")), h('div', { class: 'input' }, app.store.doc.name)),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Source")), h('div', { class: 'input' }, app.store.doc.name)),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Property")), h('div', { class: 'input' }, tr("Part number"))),
      group(tr("Main units")),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Units")), h('div', { class: 'input' }, unit.length)),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Linear precision")), h('div', { class: 'input' }, String(app.store.doc.decimals))),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Tolerance precision")), h('div', { class: 'input' }, String(Math.max(app.store.doc.decimals, 3))),
      ),
      h('div', { class: 'row' }, tolToggle),
      tolBody,
      ...(lastDim ? [h('div', { class: 'row' }, editLast)] : []),
      h('div', { class: 'hint' }, tr("Click the geometry, then place the dimension. Esc ends the command.")),
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, this.commandDone()),
    ], { icon: 'smartDimension' });
  }

  /** The Centreline or Centre Mark command's own palette. */
  private centerCommandSection() {
    const ws = this.ws;
    const mode = ws.currentCenterMode();
    const title = mode === 'mark' ? tr("Centre Mark") : mode === 'circular' ? tr("Circular centreline") : mode === 'symmetry' ? tr("Symmetry centreline") : tr("Centreline");
    const markAll = h('button', { class: 'btn small', type: 'button' }, icon('drawingCenterMark', 14), tr("Mark every hole"));
    markAll.addEventListener('click', () => ws.centerMarkPattern());
    return section(title, [
      h('div', { class: 'hint' }, mode === 'mark'
        ? tr("Click a circular edge to add a centre mark.")
        : mode === 'circular'
          ? tr("Click a circular edge to run a centreline past both sides.")
          : mode === 'symmetry'
            ? tr("Click two points on one edge, then a point on the parallel edge.")
            : tr("Click two parallel edges to run a centreline halfway between them.")),
      ...(mode === 'mark' ? [markAll] : []),
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, this.commandDone()),
    ], { icon: 'centerline' });
  }

  /** The Curve Min Max command's own palette. */
  private curveCommandSection() {
    return section(tr("Curve Min Max"), [
      h('div', { class: 'hint' }, tr("Click the first curve or hole, then the second. Hold Shift for the farthest gap. Esc ends the command.")),
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, this.commandDone()),
    ], { icon: 'drawingRadius' });
  }

  /** The Create View command's own palette while the sheet waits for its click. */
  private viewCommandSection() {
    const ws = this.ws;
    const kind = ws.currentViewKind() ?? 'front';
    const style = ws.currentPlacementStyle();
    const styleLabel = style === 'shadedEdges' ? tr("Shaded with edges") : style === 'shaded' ? tr("Shaded") : style === 'hidden' ? tr("Hidden lines") : style === 'hiddenRemoved' ? tr("Hidden lines removed") : tr("Visible lines");
    const group = (label: string) => h('div', { class: 'field-group' }, label);
    const centers = checkbox(tr("Centre marks"), ws.placementCenters, (v) => { ws.placementCenters = v; ws.refreshPanel(); });
    return section(tr("Create View"), [
      group(tr("Reference")),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Design file")), h('div', { class: 'input' }, this.app.store.doc.name)),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Instance")), h('div', { class: 'input' }, tr("New"))),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Representation")), h('div', { class: 'input' }, tr("Model"))),
      group(tr("Appearance")),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Orientation")), h('div', { class: 'input' }, VIEW_LABELS[kind as keyof typeof VIEW_LABELS] ?? kind)),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Display style")), h('div', { class: 'input' }, styleLabel)),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Scale")), h('div', { class: 'input' }, scaleLabel(ws.currentPlacementScale()))),
      group(tr("Visibility")),
      h('div', { class: 'row' }, centers),
      h('div', { class: 'hint' }, ws.sectionNeedsSource()
        ? tr("Click the base or projected view that the section line belongs to, then draw the cutting line.")
        : tr("Click on the sheet to place the view. Use the Create View dialog for orientation, scale and style.")),
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, this.commandDone()),
    ], { icon: 'drawingBaseView' });
  }

  /** The Text command's palette: typeface and height for the note being placed. */
  private textCommandSection() {
    const ws = this.ws;
    const d = ws.doc!;
    const style = resolveDrawingStyle(d.style);
    const height = ws.textHeightDefault ?? style.textHeight;
    const hgt = h('input', { class: 'input', type: 'number', min: '1', max: '20', step: '0.5', value: String(height), 'aria-label': tr("Height") }) as HTMLInputElement;
    hgt.addEventListener('change', () => {
      const v = Number(hgt.value);
      if (!Number.isFinite(v)) return;
      ws.textHeightDefault = Math.max(1, Math.min(20, v));
      ws.refreshPanel();
    });
    const bold = h('button', { class: `btn small${ws.textBoldDefault ? ' primary' : ''}`, type: 'button', title: tr("Bold") }, h('b', {}, 'B'));
    bold.addEventListener('click', () => { ws.textBoldDefault = !ws.textBoldDefault; ws.refreshPanel(); });
    return section(tr("Text"), [
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Font")), h('div', { class: 'input' }, style.font === 'gb' ? tr("GB long imitation Song") : 'Arial')),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Height")), hgt),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Style")), h('div', { class: 'row' }, bold)),
      h('div', { class: 'hint' }, ws.activeTextMode() === 'leader'
        ? tr("Pick a point on the geometry, then click where the leader text should sit. Esc ends the command.")
        : tr("Click where the note belongs. Esc ends the command.")),
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, this.commandDone()),
    ], { icon: 'text' });
  }

  /** The Surface Roughness command's palette, mirroring the ISO 21920 symbol editor. */
  private roughnessCommandSection() {
    const ws = this.ws;
    const group = (label: string) => h('div', { class: 'field-group' }, label);
    const symbol = h('select', { class: 'input', 'aria-label': tr("Surface symbol") }) as HTMLSelectElement;
    for (const [key, label] of [['basic', tr("Basic symbol")], ['material', tr("Removal required")], ['prohibited', tr("Removal prohibited")]] as [DrawingRoughnessSymbol, string][]) {
      symbol.append(h('option', { value: key }, label));
    }
    symbol.value = ws.roughSymbol;
    symbol.addEventListener('change', () => { ws.roughSymbol = symbol.value as DrawingRoughnessSymbol; });
    const param = h('select', { class: 'input', 'aria-label': tr("Roughness parameter") }) as HTMLSelectElement;
    for (const p of ['Ra', 'Rz'] as const) param.append(h('option', { value: p }, p));
    param.value = ws.roughParameter;
    param.addEventListener('change', () => { ws.roughParameter = param.value as 'Ra' | 'Rz'; });
    const value = h('input', { class: 'input', type: 'number', step: '0.1', min: '0.001', value: String(ws.roughValue), 'aria-label': tr("Roughness value") }) as HTMLInputElement;
    value.addEventListener('change', () => {
      const v = Number(value.value);
      if (Number.isFinite(v) && v > 0) ws.roughValue = v;
    });
    const last = (ws.doc?.roughness ?? []).at(-1);
    const editLast = h('button', { class: 'btn small', type: 'button', 'aria-label': tr("Edit surface roughness") }, icon('settings', 14), tr("Edit the placed symbol"));
    editLast.addEventListener('click', () => {
      if (!last) return;
      ws.selectRoughness(last.id);
      ws.cancelCommand();
    });
    return section(tr("Surface roughness"), [
      group(tr("Symbol")),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Symbol type")), symbol),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Parameter")), param),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Value")), value),
      h('div', { class: 'hint' }, tr("Click a projected edge to place the symbol. Esc ends the command.")),
      ...(last ? [h('div', { class: 'row' }, editLast)] : []),
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, this.commandDone()),
    ], { icon: 'drawingSurfaceFinish' });
  }

  private commandDone() {
    const done = h('button', { class: 'btn small', type: 'button' }, icon('check', 14), tr("Done"));
    done.addEventListener('click', () => this.ws.cancelCommand());
    return done;
  }

  private field(label: string, value: string, set: (v: string) => void) {
    const input = h('input', { class: 'input', value, 'aria-label': label }) as HTMLInputElement;
    input.addEventListener('change', () => set(input.value));
    return h('div', {}, h('div', { class: 'field-label' }, label), input);
  }

  private documentSettingsSection(d: NonNullable<DrawingWorkspace['doc']>) {
    const ws = this.ws;
    const readOnly = (label: string, value: string) => h('div', {},
      h('div', { class: 'field-label' }, label),
      h('div', { class: 'input', style: { display: 'flex', alignItems: 'center' } }, value));
    const angle = selectField<'first' | 'third'>(tr("Projection angle"), d.projectionAngle ?? 'third', [
      { value: 'third', label: tr("Third angle") },
      { value: 'first', label: tr("First angle") },
    ], (v) => ws.updateFromPanel((x) => { x.projectionAngle = v; }, tr("Projection angle")));
    return section(tr("Document Settings"), [
      readOnly(tr("Units"), this.app.store.doc.units),
      readOnly(tr("Drafting standard"), 'GB'),
      angle,
      checkbox(tr("Keep projection alignment"), d.alignViews !== false, (v) => ws.updateFromPanel((x) => { x.alignViews = v; }, tr("Align views"))),
    ]);
  }

  private sheetSection(d: NonNullable<DrawingWorkspace['doc']>) {
    const ws = this.ws;
    const sheet = selectField<SheetSize | 'Custom'>(tr("Sheet size"), d.customSheet ? 'Custom' : d.sheet, [
      ...(Object.keys(SHEET_LABELS) as SheetSize[]).map((k) => ({ value: k, label: SHEET_LABELS[k] })),
      { value: 'Custom', label: tr("Custom size") },
    ], (v) => ws.updateFromPanel((x) => {
      if (v === 'Custom') { x.customSheet ??= { w: 420, h: 297 }; return; }
      x.sheet = v;
      delete x.customSheet;
    }, tr("Sheet size")));
    let customRow: HTMLElement | null = null;
    if (d.customSheet) {
      const wIn = h('input', { class: 'input', type: 'number', min: '50', max: '2000', step: '1', 'aria-label': tr("Sheet width"), value: String(d.customSheet.w) }) as HTMLInputElement;
      const hIn = h('input', { class: 'input', type: 'number', min: '50', max: '2000', step: '1', 'aria-label': tr("Sheet height"), value: String(d.customSheet.h) }) as HTMLInputElement;
      const apply = () => {
        const w = Math.max(50, Math.min(2000, Number(wIn.value) || 0));
        const hgt = Math.max(50, Math.min(2000, Number(hIn.value) || 0));
        ws.updateFromPanel((x) => { x.customSheet = { w, h: hgt }; }, tr("Custom sheet size"));
      };
      wIn.addEventListener('change', apply);
      hIn.addEventListener('change', apply);
      customRow = h('div', { class: 'row' }, h('span', { class: 'field-label' }, tr("Width × height (mm)")), wIn, hIn);
    }
    const scales = STANDARD_SCALES.map((s) => ({ value: String(s), label: scaleLabel(s) }));
    if (!scales.some((s) => Number(s.value) === d.scale)) scales.push({ value: String(d.scale), label: scaleLabel(d.scale) });
    const scale = selectField(tr("Scale"), String(d.scale), scales, (v) => ws.updateFromPanel((x) => { x.scale = Number(v); }, tr("Sheet scale")));
    const angle = selectField<'first' | 'third'>(tr("Projection angle"), d.projectionAngle ?? 'third', [
      { value: 'third', label: tr("Third angle") },
      { value: 'first', label: tr("First angle") },
    ], (v) => ws.updateFromPanel((x) => { x.projectionAngle = v; }, tr("Projection angle")));
    const frameValue: 'gb' | 'none' = d.frame ?? 'none';
    const frame = selectField<'gb' | 'none'>(tr("Frame"), frameValue, [
      { value: 'gb', label: tr("GB frame (binding edge)") },
      { value: 'none', label: tr("No frame") },
    ], (v) => ws.updateFromPanel((x) => { x.frame = v; }, tr("Frame")));
    const showTitle = checkbox(tr("Show title block"), d.showTitleBlock !== false, (v) => ws.updateFromPanel((x) => { x.showTitleBlock = v; }, tr("Title block")));
    const showChanges = checkbox(tr("Insert change table"), d.showRevisionTable === true, (v) => ws.updateFromPanel((x) => { x.showRevisionTable = v; }, tr("Change table")));
    const alignViews = checkbox(tr("Keep projection alignment"), d.alignViews !== false, (v) => ws.updateFromPanel((x) => { x.alignViews = v; }, tr("Align views")));
    const alignButton = h('button', { class: 'btn small', type: 'button' }, icon('axis', 14), tr("Align views"));
    alignButton.addEventListener('click', () => ws.alignStandardViews());
    return section(tr("Sheet"), [
      sheet,
      ...(customRow ? [customRow] : []),
      checkbox(tr("Landscape"), d.landscape, (v) => ws.updateFromPanel((x) => { x.landscape = v; }, tr("Sheet orientation"))),
      scale,
      angle,
      frame,
      ...(this.app.store.doc.kind === 'assembly'
        ? [checkbox(tr("Show parts list"), d.showBom !== false, (v) => ws.updateFromPanel((x) => { x.showBom = v; }, tr("Parts list")))]
        : []),
      showTitle,
      showChanges,
      alignViews,
      h('div', { class: 'row' }, alignButton),
      h('div', { class: 'row' }, h('button', { class: 'btn small', type: 'button', onclick: () => ws.relayout() }, icon('reset', 14), tr("Auto create standard views"))),
    ]);
  }

  /** The 3D model browser: pick an orientation, then click where the view belongs. */
  private modelViewSection() {
    const ws = this.ws;
    const grid = h('div', { class: 'model-views' });
    for (const kind of ['front', 'top', 'left', 'right', 'bottom', 'back', 'isometric'] as DrawingViewKind[]) {
      const b = h('button', { class: 'btn small', type: 'button' }, icon(kind === 'isometric' ? 'viewIso' : 'viewFront', 14), VIEW_LABELS[kind]);
      b.addEventListener('click', () => ws.startView(kind, true));
      grid.append(b);
    }
    const auto = h('button', { class: 'btn small', type: 'button' }, icon('reset', 14), tr("Auto create standard views"));
    auto.addEventListener('click', () => ws.relayout());
    const projected = h('button', { class: 'btn small', type: 'button' }, icon('viewFront', 14), tr("Projected View"));
    projected.addEventListener('click', () => ws.startProjectedView());
    const auxiliary = h('button', { class: 'btn small', type: 'button' }, icon('viewIso', 14), tr("Auxiliary View"));
    auxiliary.addEventListener('click', () => ws.startView('auxiliary', true));
    const planes = this.app.faces.filter((f) => f.type === 'plane' && f.normal && f.frame);
    const face = planes.length
      ? selectField(tr("Auxiliary face"), ws.auxiliaryFace || planes[0].name, planes.map((f) => ({ value: f.name, label: f.name })), (v) => { ws.auxiliaryFace = v; })
      : null;
    return section(tr("Model Views"), [
      h('div', { class: 'model-name' }, icon('part', 16), h('span', { class: 'grow' }, `${this.app.store.doc.name}.${this.app.store.doc.kind === 'assembly' ? 'iam' : 'ipt'}`)),
      h('div', { class: 'field-label' }, tr("Pick an orientation, then click the sheet where the view belongs.")),
      grid,
      ...(face ? [face] : []),
      h('div', { class: 'field-label' }, tr("Select a base view (or the front view), then project a view from one of its sides.")),
      h('div', { class: 'row' }, projected, auxiliary),
      h('div', { class: 'row' }, auto),
      h('div', { class: 'field-label' }, tr("Views are added manually; dimensions and annotations are added afterwards with the Annotate commands.")),
    ]);
  }

  private titleSection(d: NonNullable<DrawingWorkspace['doc']>) {
    const ws = this.ws;
    return section(tr("Title Block"), [
      this.field(tr("Title"), d.title || this.app.store.doc.name, (v) => ws.updateFromPanel((x) => { x.title = v; }, tr("Title"))),
      this.field(tr("Drawn by"), d.drawnBy, (v) => ws.updateFromPanel((x) => { x.drawnBy = v; }, tr("Drawn by"))),
      this.field(tr("Notes"), d.notes, (v) => ws.updateFromPanel((x) => { x.notes = v; }, tr("Notes"))),
      this.field(tr("Company"), d.company ?? '', (v) => ws.updateFromPanel((x) => { x.company = v; }, tr("Company"))),
      this.field(tr("Checked by"), d.checkedBy ?? '', (v) => ws.updateFromPanel((x) => { x.checkedBy = v; }, tr("Checked by"))),
      this.field(tr("Processed by"), d.processedBy ?? '', (v) => ws.updateFromPanel((x) => { x.processedBy = v; }, tr("Processed by"))),
      this.field(tr("Standardized by"), d.standardizedBy ?? '', (v) => ws.updateFromPanel((x) => { x.standardizedBy = v; }, tr("Standardized by"))),
      this.field(tr("Approved by"), d.approvedBy ?? '', (v) => ws.updateFromPanel((x) => { x.approvedBy = v; }, tr("Approved by"))),
      this.field(tr("STAGE"), d.stage ?? '', (v) => ws.updateFromPanel((x) => { x.stage = v; }, tr("STAGE"))),
      this.field(tr("WEIGHT (kg)"), d.weight ?? '', (v) => ws.updateFromPanel((x) => { x.weight = v; }, tr("WEIGHT (kg)"))),
      this.field(tr("DWG NO"), d.number ?? '', (v) => ws.updateFromPanel((x) => { x.number = v; }, tr("DWG NO"))),
      this.field(tr("REV"), d.revision ?? '', (v) => ws.updateFromPanel((x) => { x.revision = v; }, tr("REV"))),
      checkbox(tr("Show title block"), d.showTitleBlock !== false, (v) => ws.updateFromPanel((x) => { x.showTitleBlock = v; }, tr("Title block"))),
    ]);
  }

  private changeSection(d: NonNullable<DrawingWorkspace['doc']>) {
    const ws = this.ws;
    return section(tr("Change records"), [
      checkbox(tr("Insert change table"), d.showRevisionTable === true, (v) => ws.updateFromPanel((x) => { x.showRevisionTable = v; }, tr("Change table"))),
      ...[0, 1].map((i) => {
        const row = d.changeRows?.[i] ?? {};
        const set = (key: keyof DrawingChangeRow, value: string) => ws.updateFromPanel((x) => {
          const rows = [...(x.changeRows ?? [])];
          while (rows.length <= i) rows.push({});
          rows[i] = { ...(rows[i] ?? {}), [key]: value };
          x.changeRows = rows;
        }, tr("Change record"));
        const cells = [
          this.field(`${tr("MARK")} ${i + 2}`, row.mark ?? '', (v) => set('mark', v)),
          this.field(`${tr("COUNT")} ${i + 2}`, row.count ?? '', (v) => set('count', v)),
          this.field(`${tr("ZONE")} ${i + 2}`, row.zone ?? '', (v) => set('zone', v)),
          this.field(`${tr("CHANGE NO")} ${i + 2}`, row.fileNo ?? '', (v) => set('fileNo', v)),
          this.field(`${tr("SIGN")} ${i + 2}`, row.sign ?? '', (v) => set('sign', v)),
          this.field(`${tr("DATE")} ${i + 2}`, row.date ?? '', (v) => set('date', v)),
        ];
        return h('div', { style: { marginBottom: '8px' } },
          h('div', { class: 'field-label' }, tr("Row {0}", [String(i + 2)])),
          h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 8px' } }, ...cells));
      }),
    ]);
  }

  private symbolSection(d: NonNullable<DrawingWorkspace['doc']>) {
    const count = (d.dimensions ?? []).length + (d.centerlines ?? []).length + (d.roughness ?? []).length + (d.datums ?? []).length + (d.featureFrames ?? []).length + (d.callouts ?? []).length;
    return section(tr("Sketched Symbols"), [
      h('div', { class: 'field-label' }, tr("{0} annotations on this sheet.", [String(count)])),
      h('div', { class: 'field-label' }, tr("Add dimensions and symbols from the Annotate tab; nothing is added automatically with a view.")),
    ]);
  }

  /** Paper-space sketches on the sheet: list, delete and start a new one. */
  private sketchesSection(d: NonNullable<DrawingWorkspace['doc']>) {
    const ws = this.ws;
    const list = h('div', { class: 'relations-list' });
    const sketches = d.sketches ?? [];
    for (const [i, sk] of sketches.entries()) {
      const del = h('button', { class: 'icon-btn', type: 'button', 'aria-label': tr("Delete sketch {0}", [String(i + 1)]) }, icon('trash', 14));
      del.addEventListener('click', () => {
        ws.deleteSketch(sk.id);
      });
      list.append(h('div', { class: 'rel-btn', style: { cursor: 'default' } },
        h('span', { class: 'grow', style: { display: 'flex', alignItems: 'center', gap: '6px' } }, icon('sketch', 14), `${tr("Sketch {0}", [String(i + 1)])}`),
        h('span', { class: 'browser-sub' }, `${sk.entities.length}`),
        del,
      ));
    }
    if (!sketches.length) list.append(h('div', { class: 'field-label' }, tr("No sketches on this sheet yet.")));
    const add = h('button', { class: 'btn small', type: 'button' }, icon('plus', 14), tr("Create Sketch"));
    add.addEventListener('click', () => ws.startSketch('line'));
    return section(tr("Sketches"), [
      list,
      add,
      h('div', { class: 'field-label' }, tr("Draw lines, rectangles or circles on the sheet; Esc finishes the sketch.")),
    ]);
  }

  /** Free notes and leader text placed on the sheet. */
  private textsSection(d: NonNullable<DrawingWorkspace['doc']>) {
    const ws = this.ws;
    const style = resolveDrawingStyle(d.style);
    const list = h('div', { class: 'relations-list' });
    const texts = d.texts ?? [];
    for (const [i, note] of texts.entries()) {
      const body = h('textarea', {
        class: 'input', rows: '2', 'aria-label': tr("Text content {0}", [String(i + 1)]),
      }) as HTMLTextAreaElement;
      body.value = note.text;
      body.addEventListener('change', () => ws.updateFromPanel((doc) => {
        const target = (doc.texts ?? []).find((q) => q.id === note.id);
        if (target) target.text = body.value;
      }, tr("Edit text")));
      const height = h('input', {
        class: 'input', type: 'number', min: '1', max: '20', step: '0.5',
        'aria-label': tr("Text height {0}", [String(i + 1)]),
      }) as HTMLInputElement;
      height.value = String(note.height ?? style.textHeight);
      height.addEventListener('change', () => {
        const v = Number(height.value);
        if (!Number.isFinite(v)) return;
        ws.updateFromPanel((doc) => {
          const target = (doc.texts ?? []).find((q) => q.id === note.id);
          if (target) target.height = Math.max(1, Math.min(20, v));
        }, tr("Text height"));
      });
      const angle = h('input', {
        class: 'input', type: 'number', min: '-360', max: '360', step: '15',
        'aria-label': tr("Text angle {0}", [String(i + 1)]),
      }) as HTMLInputElement;
      angle.value = String(note.angle ?? 0);
      angle.addEventListener('change', () => {
        const v = Number(angle.value);
        if (!Number.isFinite(v)) return;
        ws.updateFromPanel((doc) => {
          const target = (doc.texts ?? []).find((q) => q.id === note.id);
          if (target) target.angle = Math.max(-360, Math.min(360, v));
        }, tr("Text angle"));
      });
      const del = h('button', { class: 'icon-btn', type: 'button', 'aria-label': tr("Delete text {0}", [String(i + 1)]) }, icon('trash', 14));
      del.addEventListener('click', () => ws.updateFromPanel((doc) => {
        doc.texts = (doc.texts ?? []).filter((q) => q.id !== note.id);
      }, tr("Delete text")));
      list.append(h('div', { class: 'rel-btn', style: { cursor: 'default', flexDirection: 'column', alignItems: 'stretch' } },
        h('div', { style: { display: 'flex', gap: '6px', alignItems: 'flex-start' } }, body, del),
        h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' } },
          h('div', {}, h('div', { class: 'field-label' }, tr("Height")), height),
          h('div', {}, h('div', { class: 'field-label' }, tr("Angle")), angle)),
        note.leader ? h('div', { class: 'field-label' }, tr("Leader text")) : null,
      ));
    }
    if (!texts.length) list.append(h('div', { class: 'field-label' }, tr("No text on this sheet yet.")));
    const add = h('button', { class: 'btn small', type: 'button' }, icon('text', 14), tr("Text"));
    add.addEventListener('click', () => ws.startText(false));
    const leader = h('button', { class: 'btn small', type: 'button' }, icon('text', 14), tr("Leader Text"));
    leader.addEventListener('click', () => ws.startText(true));
    return section(tr("Text"), [
      list,
      h('div', { class: 'row' }, add, leader),
      h('div', { class: 'field-label' }, tr("Click to place a note, then edit its wording; Esc cancels placement.")),
    ]);
  }

  private revisionsSection(d: NonNullable<DrawingWorkspace['doc']>) {
    const ws = this.ws;
    const list = h('div', { class: 'relations-list' });
    const clouds = d.revisions ?? [];
    for (const [i, cloud] of clouds.entries()) {
      const label = h('input', {
        class: 'input', value: cloud.label ?? d.revision ?? '', 'aria-label': tr("Revision cloud label {0}", [String(i + 1)]),
      }) as HTMLInputElement;
      label.addEventListener('change', () => ws.updateFromPanel((doc) => {
        const target = (doc.revisions ?? []).find((q) => q.id === cloud.id);
        if (target) target.label = label.value.trim() || undefined;
      }, tr("Revision cloud label")));
      const del = h('button', { class: 'icon-btn', type: 'button', 'aria-label': tr("Delete revision cloud {0}", [String(i + 1)]) }, icon('trash', 14));
      del.addEventListener('click', () => ws.updateFromPanel((doc) => {
        doc.revisions = (doc.revisions ?? []).filter((q) => q.id !== cloud.id);
      }, tr("Delete revision cloud")));
      list.append(h('div', { class: 'rel-btn', style: { cursor: 'default' } },
        label,
        h('span', { class: 'browser-sub' }, `${cloud.w.toFixed(0)} × ${cloud.h.toFixed(0)}`),
        del,
      ));
    }
    if (!clouds.length) list.append(h('div', { class: 'field-label' }, tr("No revision clouds on this sheet yet.")));
    const add = h('button', { class: 'btn small', type: 'button' }, icon('cloud', 14), tr("Revision Cloud"));
    add.addEventListener('click', () => ws.toggleRevisionCloud());
    return section(tr("Revision Clouds"), [list, add]);
  }

  private weldsSection(d: NonNullable<DrawingWorkspace['doc']>) {
    const ws = this.ws;
    const list = h('div', { class: 'relations-list' });
    const welds = d.welds ?? [];
    for (const [i, weld] of welds.entries()) {
      const type = selectField(tr("Weld type"), weld.type, [
        { value: 'fillet', label: tr("Fillet weld") },
        { value: 'square', label: tr("Square weld") },
        { value: 'groove', label: tr("Groove weld") },
        { value: 'butt', label: tr("Butt weld") },
      ], (v) => ws.updateFromPanel((doc) => {
        const target = (doc.welds ?? []).find((q) => q.id === weld.id);
        if (target) target.type = v as NonNullable<DrawingWeld['type']>;
      }, tr("Weld type")));
      const size = h('input', {
        class: 'input', type: 'number', min: '0.1', max: '100', step: '0.5',
        'aria-label': tr("Weld size {0}", [String(i + 1)]),
      }) as HTMLInputElement;
      size.value = String(weld.size ?? 5);
      size.addEventListener('change', () => {
        const v = Number(size.value);
        if (!Number.isFinite(v)) return;
        ws.updateFromPanel((doc) => {
          const target = (doc.welds ?? []).find((q) => q.id === weld.id);
          if (target) target.size = Math.max(0.1, Math.min(100, v));
        }, tr("Weld size"));
      });
      const length = h('input', {
        class: 'input', type: 'number', min: '0', step: '1',
        'aria-label': tr("Weld length {0}", [String(i + 1)]),
        placeholder: tr("Optional"),
      }) as HTMLInputElement;
      length.value = weld.length != null ? String(weld.length) : '';
      length.addEventListener('change', () => {
        const v = Number(length.value);
        ws.updateFromPanel((doc) => {
          const target = (doc.welds ?? []).find((q) => q.id === weld.id);
          if (target) target.length = Number.isFinite(v) && v > 0 ? v : undefined;
        }, tr("Weld length"));
      });
      const del = h('button', { class: 'icon-btn', type: 'button', 'aria-label': tr("Delete weld symbol {0}", [String(i + 1)]) }, icon('trash', 14));
      del.addEventListener('click', () => ws.updateFromPanel((doc) => {
        doc.welds = (doc.welds ?? []).filter((q) => q.id !== weld.id);
      }, tr("Delete weld symbol")));
      list.append(h('div', { class: 'rel-btn', style: { cursor: 'default', flexDirection: 'column', alignItems: 'stretch' } },
        h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
          h('span', { class: 'grow field-label' }, tr("Weld {0}", [String(i + 1)])), del),
        type,
        h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' } },
          h('div', {}, h('div', { class: 'field-label' }, tr("Weld size")), size),
          h('div', {}, h('div', { class: 'field-label' }, tr("Weld length")), length)),
      ));
    }
    if (!welds.length) list.append(h('div', { class: 'field-label' }, tr("No weld symbols on this sheet yet.")));
    const add = h('button', { class: 'btn small', type: 'button' }, icon('smartDimension', 14), tr("Weld Symbol"));
    add.addEventListener('click', () => ws.toggleWeldTool());
    return section(tr("Weld Symbols"), [list, add]);
  }

  /** Sheet tabs: switch between sheets, add one or delete an extra one. */
  /** Sheet-wide standard style: lettering, arrow, text height, gap and line width. */
  private styleSection(d: NonNullable<DrawingWorkspace['doc']>): HTMLElement {
    const ws = this.ws;
    const style = resolveDrawingStyle(d.style);
    const set = <K extends keyof NonNullable<DrawingDoc['style']>>(key: K, value: NonNullable<DrawingDoc['style']>[K], label: string) => {
      ws.updateFromPanel((doc) => {
        doc.style = { ...(doc.style ?? {}), [key]: value };
      }, label);
    };
    const measure = (label: string, key: 'arrowSize' | 'textHeight' | 'lineGap' | 'lineWidth', value: number, min: number, max: number) => {
      const input = h('input', {
        class: 'input', type: 'number', step: '0.01', min: String(min), max: String(max),
        value: String(Number(value.toFixed(3))), 'aria-label': label,
      }) as HTMLInputElement;
      input.addEventListener('change', () => {
        const n = Number(input.value);
        if (!Number.isFinite(n) || n < min || n > max) {
          this.app.setStatus(tr("Enter a value between {0} and {1} mm.", [String(min), String(max)]));
          input.value = String(Number(value.toFixed(3)));
          return;
        }
        set(key, n, label);
      });
      return h('div', {}, h('div', { class: 'field-label' }, `${label} (mm)`), input);
    };
    const font = selectField<DrawingFont>(tr("Lettering"), style.font, [
      { value: 'gb', label: tr("GB long imitation Song") },
      { value: 'sans', label: tr("Sans-serif") },
    ], (v) => set('font', v, tr("Lettering")));
    const reset = h('button', { class: 'btn small', type: 'button' }, icon('reset', 14), tr("Reset standard style"));
    reset.addEventListener('click', () => ws.updateFromPanel((doc) => { doc.style = undefined; }, tr("Reset standard style")));
    return section(tr("Standard style"), [
      font,
      measure(tr("Arrow size"), 'arrowSize', style.arrowSize, 1, 6),
      measure(tr("Text height"), 'textHeight', style.textHeight, 1.5, 8),
      measure(tr("Line gap"), 'lineGap', style.lineGap, 0.2, 4),
      measure(tr("Line width"), 'lineWidth', style.lineWidth, 0.09, 0.7),
      reset,
    ]);
  }

  /** Manual dimensions on the sheet, with delete buttons and the add command. */
  private dimensionsSection(d: NonNullable<DrawingWorkspace['doc']>): HTMLElement {
    const ws = this.ws;
    const app = this.app;
    const u = UNIT_SYSTEMS[app.store.doc.units];
    const tools = h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '4px' } });
    const tool = (label: string, mode: DimensionMode) => {
      const b = h('button', { class: 'btn small', type: 'button' }, icon('smartDimension', 14), label);
      b.addEventListener('click', () => ws.toggleDimensionTool(mode));
      tools.append(b);
    };
    tool(tr("Linear"), 'aligned');
    tool(tr("Horizontal"), 'horizontal');
    tool(tr("Vertical"), 'vertical');
    tool(tr("Angular"), 'angular');
    tool(tr("Diameter"), 'diameter');
    tool(tr("Radius"), 'radius');
    const tidy = h('button', { class: 'btn small', type: 'button' }, icon('centerline', 14), tr("Tidy dimensions"));
    tidy.addEventListener('click', () => ws.tidyDimensions());
    const list = h('div', { class: 'dimension-list' });
    const dims = d.dimensions ?? [];
    const selected = dims.find((q) => q.id === ws.selectedDimension) ?? null;
    const standardViews = d.views.filter((v) => v.dims && v.kind !== 'isometric');
    if (!dims.length && !standardViews.length) list.append(h('div', { class: 'field-label' }, tr("Pick two points for a linear dimension, or a circular edge for a diameter or radius.")));
    for (const dim of dims) {
      const view = d.views.find((q) => q.id === dim.view);
      const kind = dim.kind ?? 'aligned';
      const angular = kind === 'angular' && dim.lines
        ? dimensionAngleDegrees(dim.lines[0].a, dim.lines[0].b, dim.lines[1].a, dim.lines[1].b, dim.sector ?? 0)
        : NaN;
      const span = kind === 'horizontal'
        ? Math.abs(dim.b[0] - dim.a[0])
        : kind === 'vertical'
          ? Math.abs(dim.b[1] - dim.a[1])
          : Math.hypot(dim.b[0] - dim.a[0], dim.b[1] - dim.a[1]);
      const value = formatNumber((kind === 'diameter' ? span * 2 : span) / u.scale, app.store.doc.decimals);
      const prefix = kind === 'diameter' ? 'Ø' : kind === 'radius' ? 'R' : '';
      const shown = Number.isFinite(angular) ? `${formatNumber(angular, 1)}°` : dimensionValueLabel(value, dim, prefix);
      const unit = kind === 'angular' ? '' : ` ${u.length}`;
      const tol = toleranceSuffix(dim.tolerance, (mm) => formatNumber(mm / u.scale, Math.max(app.store.doc.decimals, 3)));
      const edit = h('button', {
        class: `icon-btn${selected?.id === dim.id ? ' primary' : ''}`, type: 'button',
        'aria-label': tr("Edit dimension"), title: tr("Edit dimension"),
      }, icon('settings', 14));
      edit.addEventListener('click', () => {
        ws.selectDimension(ws.selectedDimension === dim.id ? null : dim.id);
      });
      const del = h('button', { class: 'icon-btn', type: 'button', 'aria-label': tr("Delete dimension") }, icon('trash', 14));
      del.addEventListener('click', () => {
        if (ws.selectedDimension === dim.id) ws.selectedDimension = null;
        ws.updateFromPanel((doc) => {
          doc.dimensions = (doc.dimensions ?? []).filter((q) => q.id !== dim.id);
        }, tr("Delete dimension"));
      });
      list.append(h('div', { class: 'rel-btn', style: { cursor: 'default' } },
        icon('smartDimension', 14),
        h('span', { class: 'grow' }, `${view ? VIEW_LABELS[view.kind] : tr("View")} · ${shown}${tol}${unit}`),
        edit,
        del));
    }
    // Standard overall dimensions belong to views: list them so they can be edited from the panel too.
    for (const v of standardViews) {
      for (const axis of ['width', 'height'] as const) {
        const format = v.dimFormats?.[axis];
        const measured = ws.standardDimensionValue(v.id, axis) ?? tr("Measured");
        const active = ws.selectedStandardDim?.view === v.id && ws.selectedStandardDim.axis === axis;
        const label = axis === 'width' ? tr("Width") : tr("Height");
        const tol = toleranceSuffix(format?.tolerance, (mm) => formatNumber(mm / u.scale, Math.max(app.store.doc.decimals, 3)));
        const shown = format?.text?.trim() || measured;
        const edit = h('button', {
          class: `icon-btn${active ? ' primary' : ''}`, type: 'button',
          'aria-label': tr("Edit standard dimension"), title: tr("Edit standard dimension"),
        }, icon('settings', 14));
        edit.addEventListener('click', () => {
          ws.selectStandardDimension(active ? null : v.id, axis);
        });
        list.append(h('div', { class: 'rel-btn', style: { cursor: 'default' } },
          icon('smartDimension', 14),
          h('span', { class: 'grow' }, `${VIEW_LABELS[v.kind]} · ${tr("Standard dimension")} · ${label} · ${format?.prefix ?? ''}${shown}${tol} ${u.length}`),
          edit));
      }
    }
    let editor: HTMLElement | null = null;
    if (selected) {
      editor = h('div', { class: 'dimension-tolerance' },
        h('div', { class: 'field-label' }, tr("Dimension properties")),
        this.dimensionFormatEditor(
          { text: selected.text, prefix: selected.prefix, tolerance: selected.tolerance },
          (format) => ws.updateFromPanel((doc) => {
            const target = (doc.dimensions ?? []).find((q) => q.id === selected.id);
            if (!target) return;
            target.text = format?.text;
            target.prefix = format?.prefix;
            target.tolerance = format?.tolerance;
          }, tr("Edit dimension")),
        ));
    } else if (ws.selectedStandardDim) {
      const view = d.views.find((v) => v.id === ws.selectedStandardDim!.view);
      const axis = ws.selectedStandardDim.axis;
      if (view) {
        editor = h('div', { class: 'dimension-tolerance' },
          h('div', { class: 'field-label' }, `${VIEW_LABELS[view.kind]} · ${tr("Standard dimension")} · ${axis === 'width' ? tr("Width") : tr("Height")}`),
          this.dimensionFormatEditor(view.dimFormats?.[axis], (format) => ws.updateFromPanel((doc) => {
            const target = doc.views.find((q) => q.id === view.id);
            if (!target) return;
            const formats = { ...(target.dimFormats ?? {}) };
            if (format) formats[axis] = format;
            else delete formats[axis];
            target.dimFormats = Object.keys(formats).length ? formats : undefined;
          }, tr("Edit standard dimension"))));
      }
    }
    return section(tr("Dimensions"), [tools, tidy, list, ...(editor ? [editor] : [])]);
  }

  /**
   * Shared editor for a dimension's text override, symbol prefix and tolerance.
   * A blank text keeps the measured value; `apply` receives undefined when
   * every field is cleared.
   */
  private dimensionFormatEditor(format: DrawingDimensionFormat | undefined, apply: (format: DrawingDimensionFormat | undefined) => void): HTMLElement {
    const app = this.app;
    const ws = this.ws;
    const u = UNIT_SYSTEMS[app.store.doc.units];
    const cached = format?.tolerance ?? {};
    const field = (label: string, value: string, maxlength?: string) => {
      const input = h('input', { class: 'input', value, 'aria-label': label, ...(maxlength ? { maxlength } : {}) }) as HTMLInputElement;
      input.addEventListener('focus', () => ws.beginPanelEdit(tr("Edit dimension")));
      input.addEventListener('input', () => commit(true));
      input.addEventListener('change', () => { commit(); ws.endPanelEdit(); });
      input.addEventListener('blur', () => ws.endPanelEdit());
      return input;
    };
    const fit = field(tr("Fit class"), cached.fit ?? '', '24');
    const text = field(tr("Dimension text"), format?.text ?? '', '60');
    const upper = field(tr("Upper deviation"), cached.upper == null ? '' : formatNumber(cached.upper / u.scale, Math.max(app.store.doc.decimals, 3)));
    const lower = field(tr("Lower deviation"), cached.lower == null ? '' : formatNumber(cached.lower / u.scale, Math.max(app.store.doc.decimals, 3)));
    const prefix = h('select', { class: 'input', 'aria-label': tr("Dimension symbol") }) as HTMLSelectElement;
    prefix.append(h('option', { value: '' }, tr("No symbol")));
    for (const code of ['Ø', 'R', 'SR', '□', 'M', 'C', 'E', '°']) {
      prefix.append(h('option', { value: code }, code));
    }
    prefix.value = format?.prefix ?? '';
    prefix.addEventListener('change', () => commit());
    const mmText = (mm: number) => formatNumber(mm / u.scale, Math.max(app.store.doc.decimals, 3));
    const preset = h('select', { class: 'input', 'aria-label': tr("Tolerance preset") }) as HTMLSelectElement;
    const fitOnly = cached.fit && cached.upper == null && cached.lower == null;
    const cachedUpper = cached.upper;
    const cachedLower = cached.lower;
    const symmetricPreset = cachedUpper != null && cachedLower != null && Math.abs(cachedUpper + cachedLower) < 1e-9
      ? [0.02, 0.05, 0.1].find((mm) => Math.abs(Math.abs(cachedUpper) - mm) < 1e-9)
      : undefined;
    const currentPreset = symmetricPreset != null ? `sym:${symmetricPreset}` : fitOnly ? `fit:${cached.fit}` : '';
    preset.append(h('option', { value: '' }, tr("Custom")));
    for (const mm of [0.02, 0.05, 0.1]) {
      preset.append(h('option', { value: `sym:${mm}` }, `±${mmText(mm)} ${u.length}`));
    }
    for (const code of ['H7', 'H8', 'g6', 'f7']) {
      preset.append(h('option', { value: `fit:${code}` }, code));
    }
    preset.value = currentPreset;
    const parse = (value: string): number | null | undefined => {
      const s = value.trim();
      if (!s) return null;
      const n = Number(s);
      return Number.isFinite(n) ? n * u.scale : undefined;
    };
    const commit = (live = false) => {
      const fitText = fit.value.trim();
      const high = parse(upper.value);
      const low = parse(lower.value);
      if (high === undefined || low === undefined) {
        if (!live) app.setStatus(tr("Enter a number for the tolerance."));
        return;
      }
      let a = high, b = low;
      if (a != null && b != null && a < b) { const t = a; a = b; b = t; }
      const next: DrawingDimensionFormat = {};
      if (text.value.trim()) next.text = text.value.trim();
      if (prefix.value) next.prefix = prefix.value;
      if (fitText || a != null || b != null) {
        next.tolerance = { ...(a != null ? { upper: a } : {}), ...(b != null ? { lower: b } : {}), ...(fitText ? { fit: fitText } : {}) };
      }
      apply(Object.keys(next).length ? next : undefined);
      if (!live) ws.refreshPanel();
    };
    preset.addEventListener('change', () => {
      const key = preset.value;
      if (!key) return;
      if (key.startsWith('sym:')) {
        const mm = Number(key.slice(4));
        fit.value = '';
        upper.value = mmText(mm);
        lower.value = mmText(-mm);
      } else {
        fit.value = key.slice(4);
        upper.value = '';
        lower.value = '';
      }
      commit();
    });
    const clear = h('button', { class: 'btn small', type: 'button' }, icon('trash', 14), tr("Clear tolerance"));
    clear.addEventListener('click', () => {
      const next = format ? { ...format } : undefined;
      if (next) delete next.tolerance;
      apply(next && Object.keys(next).length ? next : undefined);
      fit.value = '';
      upper.value = '';
      lower.value = '';
      ws.refreshPanel();
    });
    return h('div', {},
      h('div', {}, h('div', { class: 'field-label' }, tr("Dimension text (blank = measured)")), text),
      h('div', {}, h('div', { class: 'field-label' }, tr("Dimension symbol")), prefix),
      h('div', {}, h('div', { class: 'field-label' }, tr("Tolerance preset")), preset),
      h('div', {}, h('div', { class: 'field-label' }, tr("Fit class")), fit),
      h('div', {}, h('div', { class: 'field-label' }, tr("Upper deviation")), upper),
      h('div', {}, h('div', { class: 'field-label' }, tr("Lower deviation")), lower),
      clear);
  }

  /** GB/T 131 surface-roughness symbols, with an editor for the selected one. */
  /** Manually placed centrelines and centre marks, with their tools. */
  private centerlinesSection(d: NonNullable<DrawingWorkspace['doc']>): HTMLElement {
    const ws = this.ws;
    const line = h('button', { class: 'btn small', type: 'button' }, icon('centerline', 14), tr("Centreline"));
    line.addEventListener('click', () => ws.toggleCenterTool('line'));
    const mark = h('button', { class: 'btn small', type: 'button' }, icon('origin', 14), tr("Centre mark"));
    mark.addEventListener('click', () => ws.toggleCenterTool('mark'));
    const symmetry = h('button', { class: 'btn small', type: 'button' }, icon('centerline', 14), tr("Symmetry centreline"));
    symmetry.addEventListener('click', () => ws.toggleCenterTool('symmetry'));
    const circular = h('button', { class: 'btn small', type: 'button' }, icon('circle', 14), tr("Circular centreline"));
    circular.addEventListener('click', () => ws.toggleCenterTool('circular'));
    const list = h('div', { class: 'centerline-list' });
    const lines = d.centerlines ?? [];
    if (!lines.length) list.append(h('div', { class: 'field-label' }, tr("Use a centreline between two points, a symmetry centreline between parallel edges, or a centre mark or circular centreline on a circular edge.")));
    for (const c of lines) {
      const view = d.views.find((q) => q.id === c.view);
      const kind = c.kind === 'mark' ? tr("Centre mark")
        : c.kind === 'symmetry' ? tr("Symmetry centreline")
          : c.kind === 'circular' ? tr("Circular centreline") : tr("Centreline");
      const del = h('button', { class: 'icon-btn', type: 'button', 'aria-label': tr("Delete centreline") }, icon('trash', 14));
      del.addEventListener('click', () => ws.updateFromPanel((x) => {
        x.centerlines = (x.centerlines ?? []).filter((q) => q.id !== c.id);
      }, tr("Delete centreline")));
      list.append(h('div', { class: `rel-btn${ws.selectedCenterline === c.id ? ' on' : ''}`, style: { cursor: 'default' } },
        h('div', { class: 'grow' }, `${kind} · ${view ? VIEW_LABELS[view.kind] : c.view}`), del));
    }
    return section(tr("Centrelines"), [h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '4px' } }, line, mark, symmetry, circular), list]);
  }

  private roughnessSection(d: NonNullable<DrawingWorkspace['doc']>): HTMLElement {
    const ws = this.ws;
    const app = this.app;
    const u = UNIT_SYSTEMS[app.store.doc.units];
    const inch = u.length === 'in';
    const display = (um: number) => String(Number((um / (inch ? 0.0254 : 1)).toFixed(2)));
    const unit = inch ? 'µin' : 'µm';
    const add = h('button', { class: 'btn small', type: 'button' }, icon('smartDimension', 14), tr("Surface roughness"));
    add.addEventListener('click', () => ws.toggleRoughnessTool());
    const list = h('div', { class: 'dimension-list' });
    const items = d.roughness ?? [];
    const selected = items.find((q) => q.id === ws.selectedRoughness) ?? null;
    if (!items.length) list.append(h('div', { class: 'field-label' }, tr("Place a GB/T 131 surface-roughness symbol on a projected edge.")));
    for (const r of items) {
      const view = d.views.find((q) => q.id === r.view);
      const edit = h('button', {
        class: `icon-btn${selected?.id === r.id ? ' primary' : ''}`, type: 'button',
        'aria-label': tr("Edit surface roughness"), title: tr("Surface roughness"),
      }, icon('settings', 14));
      edit.addEventListener('click', () => ws.selectRoughness(ws.selectedRoughness === r.id ? null : r.id));
      const del = h('button', { class: 'icon-btn', type: 'button', 'aria-label': tr("Delete surface roughness") }, icon('trash', 14));
      del.addEventListener('click', () => {
        if (ws.selectedRoughness === r.id) ws.selectedRoughness = null;
        ws.updateFromPanel((doc) => {
          doc.roughness = (doc.roughness ?? []).filter((q) => q.id !== r.id);
        }, tr("Delete surface roughness"));
      });
      list.append(h('div', { class: 'rel-btn', style: { cursor: 'default' } },
        icon('smartDimension', 14),
        h('span', { class: 'grow' }, `${view ? VIEW_LABELS[view.kind] : tr("View")} · ${r.parameter} ${display(r.value)} ${unit}`),
        edit,
        del));
    }
    let editor: HTMLElement | null = null;
    if (selected) {
      const parameter = h('select', { class: 'input', 'aria-label': tr("Roughness parameter") }) as HTMLSelectElement;
      for (const p of ['Ra', 'Rz'] as const) parameter.append(h('option', { value: p }, p));
      parameter.value = selected.parameter;
      const value = h('input', {
        class: 'input', type: 'number', step: '0.1', min: '0.001', value: display(selected.value),
        'aria-label': tr("Roughness value"),
      }) as HTMLInputElement;
      const symbol = h('select', { class: 'input', 'aria-label': tr("Surface symbol") }) as HTMLSelectElement;
      for (const [key, label] of [['basic', tr("Basic symbol")], ['material', tr("Removal required")], ['prohibited', tr("Removal prohibited")]] as [DrawingRoughnessSymbol, string][]) {
        symbol.append(h('option', { value: key }, label));
      }
      symbol.value = selected.symbol;
      const offset = h('input', {
        class: 'input', type: 'number', step: '1', value: String(ws.displayedLeaderOffset(selected.p, selected.end, selected.offset)),
        'aria-label': tr("Leader length"),
      }) as HTMLInputElement;
      const commit = () => {
        const v = Number(value.value) * (inch ? 0.0254 : 1);
        if (!Number.isFinite(v) || v <= 0) {
          app.setStatus(tr("Enter a roughness value greater than zero."));
          return;
        }
        const leader = Number(offset.value);
        if (!Number.isFinite(leader) || leader === 0) {
          app.setStatus(tr("Enter a non-zero leader length."));
          return;
        }
        ws.updateFromPanel((doc) => {
          const target = (doc.roughness ?? []).find((q) => q.id === selected.id);
          if (!target) return;
          target.parameter = parameter.value === 'Rz' ? 'Rz' : 'Ra';
          target.symbol = symbol.value as DrawingRoughnessSymbol;
          target.value = v;
          target.offset = leader;
          target.end = ws.leaderEndForOffset(target.p, target.end, leader);
        }, tr("Edit surface roughness"));
      };
      parameter.addEventListener('change', commit);
      value.addEventListener('change', commit);
      symbol.addEventListener('change', commit);
      offset.addEventListener('change', commit);
      editor = h('div', { class: 'dimension-tolerance' },
        h('div', { class: 'field-label' }, tr("Surface roughness")),
        h('div', {}, h('div', { class: 'field-label' }, tr("Roughness parameter")), parameter),
        h('div', {}, h('div', { class: 'field-label' }, `${tr("Roughness value")} (${unit})`), value),
        h('div', {}, h('div', { class: 'field-label' }, tr("Surface symbol")), symbol),
        h('div', {}, h('div', { class: 'field-label' }, tr("Leader length")), offset));
    }
    return section(tr("Surface Finish"), [add, list, ...(editor ? [editor] : [])]);
  }


  /** Datum feature symbols, with an editor for the selected one. */
  private datumSection(d: NonNullable<DrawingWorkspace['doc']>): HTMLElement {
    const ws = this.ws;
    const app = this.app;
    const add = h('button', { class: 'btn small', type: 'button' }, icon('smartDimension', 14), tr("Datum symbol"));
    add.addEventListener('click', () => ws.toggleDatumTool());
    const list = h('div', { class: 'dimension-list' });
    const items = d.datums ?? [];
    const selected = items.find((q) => q.id === ws.selectedDatum) ?? null;
    if (!items.length) list.append(h('div', { class: 'field-label' }, tr("Place a datum feature symbol on a projected edge.")));
    for (const s of items) {
      const view = d.views.find((q) => q.id === s.view);
      const edit = h('button', {
        class: `icon-btn${selected?.id === s.id ? ' primary' : ''}`, type: 'button',
        'aria-label': tr("Edit datum"), title: tr("Datum"),
      }, icon('settings', 14));
      edit.addEventListener('click', () => ws.selectDatum(ws.selectedDatum === s.id ? null : s.id));
      const del = h('button', { class: 'icon-btn', type: 'button', 'aria-label': tr("Delete datum") }, icon('trash', 14));
      del.addEventListener('click', () => {
        if (ws.selectedDatum === s.id) ws.selectedDatum = null;
        ws.updateFromPanel((doc) => { doc.datums = (doc.datums ?? []).filter((q) => q.id !== s.id); }, tr("Delete datum"));
      });
      list.append(h('div', { class: 'rel-btn', style: { cursor: 'default' } },
        icon('smartDimension', 14),
        h('span', { class: 'grow' }, `${view ? VIEW_LABELS[view.kind] : tr("View")} · ${s.label}`),
        edit,
        del));
    }
    let editor: HTMLElement | null = null;
    if (selected) {
      const label = h('input', { class: 'input', maxlength: '3', value: selected.label, 'aria-label': tr("Datum letter") }) as HTMLInputElement;
      const offset = h('input', { class: 'input', type: 'number', step: '1', value: String(ws.displayedLeaderOffset(selected.p, selected.end, selected.offset)), 'aria-label': tr("Leader length") }) as HTMLInputElement;
      const commit = () => {
        const text = label.value.trim().toUpperCase();
        if (!/^[A-Z0-9]{1,3}$/.test(text)) { app.setStatus(tr("Enter a datum letter (A-Z or 0-9, up to 3 characters).")); return; }
        const leader = Number(offset.value);
        if (!Number.isFinite(leader) || leader === 0) { app.setStatus(tr("Enter a non-zero leader length.")); return; }
        label.value = text;
        ws.updateFromPanel((doc) => {
          const target = (doc.datums ?? []).find((q) => q.id === selected.id);
          if (target) { target.label = text; target.offset = leader; target.end = ws.leaderEndForOffset(target.p, target.end, leader); }
        }, tr("Edit datum"));
      };
      label.addEventListener('change', commit);
      offset.addEventListener('change', commit);
      editor = h('div', { class: 'dimension-tolerance' },
        h('div', { class: 'field-label' }, tr("Datum")),
        h('div', {}, h('div', { class: 'field-label' }, tr("Datum letter")), label),
        h('div', {}, h('div', { class: 'field-label' }, tr("Leader length")), offset));
    }
    return section(tr("Datums"), [add, list, ...(editor ? [editor] : [])]);
  }

  /** Feature-control frames, with an editor for the selected one. */
  private featureFrameSection(d: NonNullable<DrawingWorkspace['doc']>): HTMLElement {
    const ws = this.ws;
    const app = this.app;
    const u = UNIT_SYSTEMS[app.store.doc.units];
    const labels: [DrawingGdtSymbol, string][] = [
      ['straightness', tr("Straightness")], ['flatness', tr("Flatness")], ['circularity', tr("Circularity")],
      ['cylindricity', tr("Cylindricity")], ['perpendicularity', tr("Perpendicularity")], ['parallelism', tr("Parallelism")],
      ['position', tr("Position tolerance")], ['concentricity', tr("Concentricity")],
    ];
    const add = h('button', { class: 'btn small', type: 'button' }, icon('smartDimension', 14), tr("Feature control frame"));
    add.addEventListener('click', () => ws.toggleFrameTool());
    const list = h('div', { class: 'dimension-list' });
    const items = d.featureFrames ?? [];
    const selected = items.find((q) => q.id === ws.selectedFrame) ?? null;
    if (!items.length) list.append(h('div', { class: 'field-label' }, tr("Place a feature-control frame on a projected edge.")));
    for (const f of items) {
      const view = d.views.find((q) => q.id === f.view);
      const name = labels.find(([key]) => key === f.symbol)?.[1] ?? f.symbol;
      const tol = `${f.diameter ? 'Ø' : ''}${formatNumber(f.tolerance / u.scale, app.store.doc.decimals)}`;
      const edit = h('button', {
        class: `icon-btn${selected?.id === f.id ? ' primary' : ''}`, type: 'button',
        'aria-label': tr("Edit feature control frame"), title: tr("Feature control frame"),
      }, icon('settings', 14));
      edit.addEventListener('click', () => ws.selectFrame(ws.selectedFrame === f.id ? null : f.id));
      const del = h('button', { class: 'icon-btn', type: 'button', 'aria-label': tr("Delete feature control frame") }, icon('trash', 14));
      del.addEventListener('click', () => {
        if (ws.selectedFrame === f.id) ws.selectedFrame = null;
        ws.updateFromPanel((doc) => { doc.featureFrames = (doc.featureFrames ?? []).filter((q) => q.id !== f.id); }, tr("Delete feature control frame"));
      });
      list.append(h('div', { class: 'rel-btn', style: { cursor: 'default' } },
        icon('smartDimension', 14),
        h('span', { class: 'grow' }, `${view ? VIEW_LABELS[view.kind] : tr("View")} · ${name} ${tol} ${u.length}`),
        edit,
        del));
    }
    let editor: HTMLElement | null = null;
    if (selected) {
      const modifierOptions: [DrawingGdtModifier | '', string][] = [
        ['', tr("None")], ['maximum', tr("Maximum material requirement")],
        ['minimum', tr("Least material requirement")], ['protrusion', tr("Projected tolerance zone")],
      ];
      const datumModifierOptions: [DrawingDatumModifier | '', string][] = [
        ['', tr("None")], ['maximum', tr("Maximum material requirement")], ['minimum', tr("Least material requirement")],
      ];
      const makeSelect = (aria: string, options: [string, string][], value: string) => {
        const el = h('select', { class: 'input', 'aria-label': aria }) as HTMLSelectElement;
        for (const [key, label] of options) el.append(h('option', { value: key }, label));
        el.value = value;
        return el;
      };
      const symbol = makeSelect(tr("Geometric characteristic"), labels, selected.symbol);
      const tolerance = h('input', {
        class: 'input', type: 'number', step: '0.01', min: '0.001',
        value: formatNumber(selected.tolerance / u.scale, Math.max(app.store.doc.decimals, 2)),
        'aria-label': tr("Tolerance value"),
      }) as HTMLInputElement;
      const diameter = h('input', { type: 'checkbox' }) as HTMLInputElement;
      diameter.checked = !!selected.diameter;
      const modifier = makeSelect(tr("Material condition"), modifierOptions, selected.modifier ?? '');
      const datum = h('input', { class: 'input', maxlength: '11', value: selected.datum ?? '', 'aria-label': tr("Datum references") }) as HTMLInputElement;
      const datumModifier = makeSelect(tr("Datum modifier"), datumModifierOptions, selected.datumModifier ?? '');
      const offset = h('input', { class: 'input', type: 'number', step: '1', value: String(ws.displayedLeaderOffset(selected.p, selected.end, selected.offset)), 'aria-label': tr("Leader length") }) as HTMLInputElement;
      const commit = () => {
        const value = Number(tolerance.value) * u.scale;
        if (!Number.isFinite(value) || value <= 0) { app.setStatus(tr("Enter a tolerance value greater than zero.")); return; }
        const leader = Number(offset.value);
        if (!Number.isFinite(leader) || leader === 0) { app.setStatus(tr("Enter a non-zero leader length.")); return; }
        const refs = datum.value.split('|').map((s) => s.trim().toUpperCase()).filter(Boolean);
        if (refs.some((s) => !/^[A-Z0-9]{1,3}$/.test(s))) { app.setStatus(tr("Use datum letters separated by |, e.g. A|B.")); return; }
        ws.updateFromPanel((doc) => {
          const target = (doc.featureFrames ?? []).find((q) => q.id === selected.id);
          if (!target) return;
          target.symbol = symbol.value as DrawingGdtSymbol;
          target.tolerance = value;
          target.diameter = diameter.checked;
          target.modifier = (modifier.value || undefined) as DrawingGdtModifier | undefined;
          target.datum = refs.join('|') || undefined;
          target.datumModifier = (datumModifier.value || undefined) as DrawingDatumModifier | undefined;
          target.offset = leader;
          target.end = ws.leaderEndForOffset(target.p, target.end, leader);
        }, tr("Edit feature control frame"));
      };
      symbol.addEventListener('change', commit);
      tolerance.addEventListener('change', commit);
      diameter.addEventListener('change', commit);
      modifier.addEventListener('change', commit);
      datum.addEventListener('change', commit);
      datumModifier.addEventListener('change', commit);
      offset.addEventListener('change', commit);

      const composite = h('input', { type: 'checkbox' }) as HTMLInputElement;
      composite.checked = !!selected.rows?.length;
      const setComposite = () => {
        ws.update((doc) => {
          const target = (doc.featureFrames ?? []).find((q) => q.id === selected.id);
          if (!target) return;
          if (!composite.checked) { target.rows = undefined; return; }
          const row: DrawingFeatureRow = {
            tolerance: 0.1, diameter: target.diameter, datum: target.datum, modifier: target.modifier,
            datumModifier: target.datumModifier,
          };
          target.rows = [target.rows?.[0] ?? row];
        }, tr("Composite feature control frame"));
      };
      composite.addEventListener('change', setComposite);

      const extra = selected.rows?.[0];
      let rowEditor: HTMLElement | null = null;
      if (extra) {
        const rowTolerance = h('input', {
          class: 'input', type: 'number', step: '0.01', min: '0.001',
          value: formatNumber(extra.tolerance / u.scale, Math.max(app.store.doc.decimals, 2)),
          'aria-label': tr("Second row tolerance"),
        }) as HTMLInputElement;
        const rowDiameter = h('input', { type: 'checkbox' }) as HTMLInputElement;
        rowDiameter.checked = !!extra.diameter;
        const rowModifier = makeSelect(tr("Second row material condition"), modifierOptions, extra.modifier ?? '');
        const rowDatum = h('input', { class: 'input', maxlength: '11', value: extra.datum ?? '', 'aria-label': tr("Second row datums") }) as HTMLInputElement;
        const rowDatumModifier = makeSelect(tr("Second row datum modifier"), datumModifierOptions, extra.datumModifier ?? '');
        const commitRow = () => {
          const value = Number(rowTolerance.value) * u.scale;
          if (!Number.isFinite(value) || value <= 0) { app.setStatus(tr("Enter a tolerance value greater than zero.")); return; }
          const refs = rowDatum.value.split('|').map((s) => s.trim().toUpperCase()).filter(Boolean);
          if (refs.some((s) => !/^[A-Z0-9]{1,3}$/.test(s))) { app.setStatus(tr("Use datum letters separated by |, e.g. A|B.")); return; }
          ws.updateFromPanel((doc) => {
            const target = (doc.featureFrames ?? []).find((q) => q.id === selected.id);
            const row = target?.rows?.[0];
            if (!row) return;
            row.tolerance = value;
            row.diameter = rowDiameter.checked;
            row.modifier = (rowModifier.value || undefined) as DrawingGdtModifier | undefined;
            row.datum = refs.join('|') || undefined;
            row.datumModifier = (rowDatumModifier.value || undefined) as DrawingDatumModifier | undefined;
          }, tr("Edit feature control frame"));
        };
        rowTolerance.addEventListener('change', commitRow);
        rowDiameter.addEventListener('change', commitRow);
        rowModifier.addEventListener('change', commitRow);
        rowDatum.addEventListener('change', commitRow);
        rowDatumModifier.addEventListener('change', commitRow);
        rowEditor = h('div', { class: 'dimension-tolerance' },
          h('div', { class: 'field-label' }, tr("Second row")),
          h('div', {}, h('div', { class: 'field-label' }, `${tr("Second row tolerance")} (${u.length})`), rowTolerance),
          h('label', { class: 'check' }, rowDiameter, h('span', {}, tr("Cylindrical tolerance zone"))),
          h('div', {}, h('div', { class: 'field-label' }, tr("Material condition")), rowModifier),
          h('div', {}, h('div', { class: 'field-label' }, tr("Second row datums")), rowDatum),
          h('div', {}, h('div', { class: 'field-label' }, tr("Second row datum modifier")), rowDatumModifier));
      }

      editor = h('div', { class: 'dimension-tolerance' },
        h('div', { class: 'field-label' }, tr("Feature control frame")),
        h('div', {}, h('div', { class: 'field-label' }, tr("Geometric characteristic")), symbol),
        h('div', {}, h('div', { class: 'field-label' }, `${tr("Tolerance value")} (${u.length})`), tolerance),
        h('label', { class: 'check' }, diameter, h('span', {}, tr("Cylindrical tolerance zone"))),
        h('div', {}, h('div', { class: 'field-label' }, tr("Material condition")), modifier),
        h('div', {}, h('div', { class: 'field-label' }, tr("Datum references")), datum),
        h('div', {}, h('div', { class: 'field-label' }, tr("Datum modifier")), datumModifier),
        h('div', {}, h('div', { class: 'field-label' }, tr("Leader length")), offset),
        h('label', { class: 'check' }, composite, h('span', {}, tr("Composite frame (second row)"))),
        ...(rowEditor ? [rowEditor] : []));
    }
    return section(tr("Feature Control Frame"), [add, list, ...(editor ? [editor] : [])]);
  }

  private calloutsSection(d: NonNullable<DrawingWorkspace['doc']>): HTMLElement {
    const ws = this.ws;
    const add = h('button', { class: 'btn small', type: 'button' }, icon('smartDimension', 14), tr("Callout"));
    add.addEventListener('click', () => ws.toggleCalloutTool());
    const list = h('div', { class: 'callout-list' });
    const callouts = d.callouts ?? [];
    if (!callouts.length) list.append(h('div', { class: 'field-label' }, tr("Use the Callout button, then click a point in a view.")));
    for (const c of callouts) {
      const input = h('input', { class: 'input', value: c.text, 'aria-label': tr("Callout text") }) as HTMLInputElement;
      input.addEventListener('change', () => ws.updateFromPanel((doc) => {
        const target = (doc.callouts ?? []).find((q) => q.id === c.id);
        if (target) target.text = input.value;
      }, tr("Edit callout")));
      const del = h('button', { class: 'icon-btn', type: 'button', 'aria-label': tr("Delete callout") }, icon('trash', 14));
      del.addEventListener('click', () => ws.updateFromPanel((doc) => {
        doc.callouts = (doc.callouts ?? []).filter((q) => q.id !== c.id);
      }, tr("Delete callout")));
      list.append(h('div', { class: 'rel-btn', style: { cursor: 'default' } }, h('div', { class: 'grow' }, input), del));
    }
    return section(tr("Callouts"), [add, list]);
  }

  private viewRow(v: DrawingView): HTMLElement {
    const ws = this.ws;
    const del = h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Delete ${VIEW_LABELS[v.kind]} view` }, icon('trash', 14));
    del.addEventListener('click', () => { ws.selected = v.id; ws.deleteSelected(); });
    const style = selectField<DrawingViewDisplayStyle>(tr("Display style"), viewDisplayStyle(v), [
      { value: 'hidden', label: tr("Visible with hidden edges") },
      { value: 'visible', label: tr("Visible") },
      { value: 'wireframe', label: tr("Wireframe") },
      { value: 'shaded', label: tr("Shaded") },
      { value: 'shadedEdges', label: tr("Shaded with edges") },
    ], (value) => ws.updateFromPanel((d) => {
      const x = d.views.find((q) => q.id === v.id);
      if (x) { x.displayStyle = value; x.hidden = value === 'hidden'; }
    }, tr("Display style")));
    style.querySelector('select')?.setAttribute('aria-label', `Display style in ${VIEW_LABELS[v.kind]} view`);
    const dims = h('input', { type: 'checkbox', 'aria-label': `Dimensions in ${VIEW_LABELS[v.kind]} view` }) as HTMLInputElement;
    dims.checked = v.dims;
    dims.addEventListener('change', () => ws.updateFromPanel((d) => { const x = d.views.find((q) => q.id === v.id); if (x) x.dims = dims.checked; }, 'Dimensions'));
    const holes = h('input', { type: 'checkbox', 'aria-label': `Hole callouts in ${VIEW_LABELS[v.kind]} view` }) as HTMLInputElement;
    holes.checked = v.holes === true;
    holes.addEventListener('change', () => ws.updateFromPanel((d) => { const x = d.views.find((q) => q.id === v.id); if (x) x.holes = holes.checked; }, 'Hole callouts'));
    const name = h('button', {
      class: 'grow', type: 'button', 'aria-pressed': String(ws.selected === v.id), title: tr("Select the view; arrow keys then move it"),
      style: { background: 'none', border: '0', padding: '0', textAlign: 'left' },
    }, VIEW_LABELS[v.kind]);
    name.addEventListener('click', () => ws.select(v.id));
    const row = h('div', { class: `rel-btn${ws.selected === v.id ? ' on' : ''}`, style: { cursor: 'default' } },
      name,
      h('label', { class: 'check', title: tr("Overall dimensions") }, dims, h('span', { class: 'field-label' }, tr("Dims"))),
      h('label', { class: 'check', title: tr("Hole callouts") }, holes, h('span', { class: 'field-label' }, tr("Holes"))),
      del);
    // Only the selected view opens its own controls, so the list stays short.
    const extra = ws.selected === v.id ? h('div', { class: 'rel-extra' }) : null;
    if (extra) extra.append(style);
    if (extra) {
      const rotation = selectField<string>(tr("Rotation"), String(v.rotation ?? 0), ['0', '90', '180', '270'].map((value) => ({ value, label: `${value}°` })), (value) => {
        ws.updateFromPanel((x) => {
          const q = x.views.find((r) => r.id === v.id);
          if (!q) return;
          const next = Number(value) as 0 | 90 | 180 | 270;
          if (next) q.rotation = next;
          else delete q.rotation;
        }, tr("Rotation"));
        ws.refreshPanel();
      });
      extra.append(rotation);
    }
    if (extra && v.parent) {
      const parent = ws.doc?.views.find((q) => q.id === v.parent);
      if (parent) extra.append(h('div', { class: 'field-label' }, tr("Projected from {0}; it follows the base view.", [`${tr("View")} ${VIEW_LABELS[parent.kind]}`])));
      const broken = checkbox(tr("Break alignment"), v.breakAlignment === true, (value) => ws.updateFromPanel((x) => {
        const q = x.views.find((r) => r.id === v.id);
        if (!q) return;
        q.breakAlignment = value;
        // Re-attaching lines the view back up with its base immediately, as Fusion does.
        if (!value && q.parent) {
          const p = x.views.find((r) => r.id === q.parent);
          if (p && (q.projection === 'left' || q.projection === 'right')) q.y = p.y;
          else if (p) q.x = p.x;
        }
      }, tr("Break alignment")));
      extra.append(broken);
      if (v.breakAlignment) extra.append(h('div', { class: 'field-label' }, tr("The view no longer follows or lines up with its base view.")));
    }
    if (extra && v.kind !== 'detail') {
      const addBreak = h('button', { class: 'btn small', type: 'button' }, icon('sectionView', 14), tr("Break view"));
      addBreak.addEventListener('click', () => ws.startBreakView(v.id));
      const parts = [h('div', { class: 'field-label' }, tr("Break view")), addBreak];
      for (const [i, br] of (v.breaks ?? []).entries()) {
        const orientation = selectField<string>(tr("Orientation"), br.orientation, [
          { value: 'horizontal', label: tr("Horizontal") },
          { value: 'vertical', label: tr("Vertical") },
        ], (value) => ws.updateFromPanel((x) => {
          const q = x.views.find((r) => r.id === v.id);
          const b = q?.breaks?.[i];
          if (b) b.orientation = value === 'vertical' ? 'vertical' : 'horizontal';
        }, tr("Break orientation")));
        const start = numberField({ label: tr("Break start"), value: br.start, kind: 'length', ctx: this.app.unitContext(), onChange: (value) => { if (typeof value === 'number') ws.updateFromPanel((x) => { const b = x.views.find((r) => r.id === v.id)?.breaks?.[i]; if (b) b.start = value; }, tr("Break start")); } });
        const end = numberField({ label: tr("Break end"), value: br.end, kind: 'length', ctx: this.app.unitContext(), onChange: (value) => { if (typeof value === 'number') ws.updateFromPanel((x) => { const b = x.views.find((r) => r.id === v.id)?.breaks?.[i]; if (b) b.end = value; }, tr("Break end")); } });
        const gap = numberField({ label: tr("Break gap"), value: br.gap, kind: 'length', ctx: this.app.unitContext(), min: 0, onChange: (value) => { if (typeof value === 'number') ws.updateFromPanel((x) => { const b = x.views.find((r) => r.id === v.id)?.breaks?.[i]; if (b) b.gap = Math.max(0, value); }, tr("Break gap")); } });
        const remove = h('button', { class: 'icon-btn', type: 'button', 'aria-label': tr("Delete break") }, icon('trash', 14));
        remove.addEventListener('click', () => ws.updateFromPanel((x) => {
          const q = x.views.find((r) => r.id === v.id);
          if (q?.breaks) q.breaks = q.breaks.filter((_, j) => j !== i);
        }, tr("Delete break")));
        parts.push(h('div', { class: 'rel-extra' },
          h('div', {}, orientation),
          h('div', {}, start),
          h('div', {}, end),
          h('div', {}, gap),
          h('div', { class: 'row' }, remove)));
      }
      extra.append(...parts);
      const addBk = h('button', { class: 'btn small', type: 'button' }, icon('drawingBreakView', 14), tr("Breakout view"));
      addBk.addEventListener('click', () => { ws.selected = v.id; ws.toggleBreakoutTool(); });
      const rows: HTMLElement[] = [];
      for (const [i, bo] of (v.breakouts ?? []).entries()) {
        const remove = h('button', { class: 'icon-btn', type: 'button', 'aria-label': tr("Delete breakout") }, icon('trash', 14));
        remove.addEventListener('click', () => ws.updateFromPanel((x) => {
          const q = x.views.find((r) => r.id === v.id);
          if (q?.breakouts) q.breakouts = q.breakouts.filter((_, j) => j !== i);
        }, tr("Delete breakout")));
        rows.push(h('div', { class: 'rel-btn', style: { cursor: 'default' } },
          h('div', { class: 'grow' }, `${tr("Breakout {0}", [String(i + 1)])} · ${bo.w.toFixed(1)} × ${bo.h.toFixed(1)}`), remove));
      }
      extra.append(h('div', { class: 'field-label' }, tr("Breakout view")), addBk, ...rows);
    }
    if (extra && v.kind === 'detail' && v.detail) {
      const det = v.detail;
      const sources = ws.doc?.views.filter((q) => q.kind !== 'detail') ?? [];
      const source = selectField<string>(tr("Detail source"), det.source, sources.map((q) => ({ value: q.id, label: VIEW_LABELS[q.kind] })), (value) => ws.updateFromPanel((x) => {
        const q = x.views.find((r) => r.id === v.id);
        if (q?.detail) q.detail.source = value;
      }, tr("Detail source")));
      const centerX = numberField({ label: tr("Centre X"), value: det.x, kind: 'length', ctx: this.app.unitContext(), onChange: (value) => { if (typeof value === 'number') ws.updateFromPanel((x) => { const q = x.views.find((r) => r.id === v.id); if (q?.detail) q.detail.x = value; }, tr("Detail centre")); } });
      const centerY = numberField({ label: tr("Centre Y"), value: det.y, kind: 'length', ctx: this.app.unitContext(), onChange: (value) => { if (typeof value === 'number') ws.updateFromPanel((x) => { const q = x.views.find((r) => r.id === v.id); if (q?.detail) q.detail.y = value; }, tr("Detail centre")); } });
      const radius = numberField({ label: tr("Detail radius"), value: det.radius, kind: 'length', ctx: this.app.unitContext(), min: 0.1, onChange: (value) => { if (typeof value === 'number') ws.updateFromPanel((x) => { const q = x.views.find((r) => r.id === v.id); if (q?.detail) q.detail.radius = Math.max(0.1, value); }, tr("Detail radius")); } });
      const magnification = selectField<string>(tr("Magnification"), String(det.scale), ['1.5', '2', '3', '4', '5'].map((value) => ({ value, label: scaleLabel(Number(value)) })), (value) => ws.updateFromPanel((x) => {
        const q = x.views.find((r) => r.id === v.id);
        if (q?.detail) q.detail.scale = Number(value);
      }, tr("Magnification")));
      const pick = h('button', { class: 'btn small', type: 'button' }, icon('zoomArea', 14), tr("Pick detail window"));
      pick.addEventListener('click', () => ws.startDetailPick(v.id));
      const showWindow = checkbox(tr("Show window"), v.showWindow !== false, (value) => ws.updateFromPanel((x) => {
        const q = x.views.find((r) => r.id === v.id);
        if (q) q.showWindow = value;
      }, tr("Show window")));
      extra.append(source, centerX, centerY, radius, magnification, showWindow, pick);
    }
    if (extra && v.kind === 'section') {
      const sec = v.section ?? { axis: 'x' as SectionAxis, offset: 0, flip: false };
      const sources = ws.doc?.views.filter((q) => q.kind !== 'section' && q.kind !== 'detail') ?? [];
      const source = selectField<string>(tr("Section source"), sec.source ?? '', [
        { value: '', label: tr("None") },
        ...sources.map((q) => ({ value: q.id, label: VIEW_LABELS[q.kind] })),
      ], (value) => ws.updateFromPanel((x) => {
        const q = x.views.find((r) => r.id === v.id);
        if (!q?.section) return;
        if (value) q.section.source = value;
        else delete q.section.source;
      }, tr("Section source")));
      const axis = selectField<SectionAxis>(tr("Cut along"), sec.axis, [
        { value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' },
      ], (value) => ws.updateFromPanel((x) => {
        const q = x.views.find((r) => r.id === v.id);
        if (q?.section) {
          q.section = {
            axis: value, offset: q.section.offset, flip: q.section.flip,
            ...(q.section.source ? { source: q.section.source } : {}),
          };
        }
      }, tr("Section axis")));
      const arbitrary = sec.angle != null && sec.at != null;
      const angleInput = h('input', { class: 'input', value: arbitrary ? String(Number(sec.angle!.toFixed(1))) : '', 'aria-label': tr("Section angle") }) as HTMLInputElement;
      angleInput.addEventListener('change', () => {
        const value = Number(angleInput.value);
        if (Number.isFinite(value)) ws.setSectionLineAngle(v.id, value);
      });
      const angleRow = h('div', { class: 'rel-field' },
        h('div', { class: 'field-label' }, tr("Section angle")), angleInput);
      const offsetInput = h('input', { class: 'input', value: String(sec.offset), 'aria-label': tr("Section offset") }) as HTMLInputElement;
      offsetInput.addEventListener('change', () => {
        const value = Number(offsetInput.value);
        if (!Number.isFinite(value)) return;
        ws.updateFromPanel((x) => {
          const q = x.views.find((r) => r.id === v.id);
          if (!q?.section) return;
          const delta = value - q.section.offset;
          q.section.offset = value;
          if (q.section.at && q.section.arrow) {
            q.section.at = [
              q.section.at[0] + q.section.arrow[0] * delta,
              q.section.at[1] + q.section.arrow[1] * delta,
            ];
          }
        }, tr("Section offset"));
      });
      const offsetRow = h('div', { class: 'rel-field' },
        h('div', { class: 'field-label' }, tr("Section offset")), offsetInput);
      const flip = checkbox(tr("Look from the other side"), !!sec.flip, (value) => ws.updateFromPanel((x) => { const q = x.views.find((r) => r.id === v.id); if (q?.section) q.section.flip = value; }, tr("Section side")));
      const depthMode = selectField<string>(tr("Section depth"), sec.depthMode ?? 'full', [
        { value: 'full', label: tr("Full") },
        { value: 'cutOnly', label: tr("Cut only") },
        { value: 'distance', label: tr("Distance") },
      ], (value) => ws.updateFromPanel((x) => {
        const q = x.views.find((r) => r.id === v.id);
        if (!q?.section) return;
        if (value === 'full') {
          delete q.section.depthMode;
          delete q.section.depth;
        } else {
          q.section.depthMode = value as 'cutOnly' | 'distance';
          if (value === 'distance' && q.section.depth == null) q.section.depth = 20;
        }
      }, tr("Section depth")));
      const depthValue = sec.depthMode === 'distance'
        ? numberField({ label: tr("Depth"), value: sec.depth ?? 20, kind: 'length', ctx: this.app.unitContext(), min: 0.1, onChange: (value) => { if (typeof value === 'number') ws.updateFromPanel((x) => { const q = x.views.find((r) => r.id === v.id); if (q?.section) q.section.depth = Math.max(0.1, value); }, tr("Section depth value")); } })
        : null;
      extra.append(source, ...(arbitrary ? [angleRow] : [axis]), offsetRow, depthMode, ...(depthValue ? [depthValue] : []), flip,
        h('div', { class: 'field-label' }, tr("Drag the cutting line on the source view to move the section.")));
    }
    if (extra) {
      const labelInput = h('input', { class: 'input', value: v.label ?? '', 'aria-label': tr("View label"), placeholder: tr("Automatic") }) as HTMLInputElement;
      labelInput.addEventListener('change', () => ws.updateFromPanel((x) => {
        const q = x.views.find((r) => r.id === v.id);
        if (!q) return;
        const text = labelInput.value.trim();
        if (text) q.label = text;
        else delete q.label;
      }, tr("View label")));
      const showLabel = checkbox(tr("Show label"), viewHasLabel(v), (value) => ws.updateFromPanel((x) => {
        const q = x.views.find((r) => r.id === v.id);
        if (q) q.showLabel = value;
      }, tr("Show label")));
      extra.append(h('div', {}, h('div', { class: 'field-label' }, tr("View label")), labelInput), showLabel);
      const scaleSel = h('select', { class: 'input', 'aria-label': tr("View scale") }) as HTMLSelectElement;
      scaleSel.append(h('option', { value: '' }, tr("Sheet scale")));
      for (const sc of STANDARD_SCALES) scaleSel.append(h('option', { value: String(sc) }, scaleLabel(sc)));
      if (v.scale != null && !STANDARD_SCALES.some((sc) => String(sc) === String(v.scale))) {
        scaleSel.append(h('option', { value: String(v.scale) }, scaleLabel(v.scale)));
      }
      scaleSel.value = v.scale == null ? '' : String(v.scale);
      scaleSel.addEventListener('change', () => {
        ws.setViewScale(v.id, scaleSel.value === '' ? null : Number(scaleSel.value));
      });
      const customScale = h('input', {
        class: 'input', value: v.scale == null ? '' : scaleLabel(v.scale),
        'aria-label': tr("Custom scale"), placeholder: '1:2.5',
      }) as HTMLInputElement;
      customScale.addEventListener('change', () => {
        const text = customScale.value.trim();
        if (!text) { ws.setViewScale(v.id, null); return; }
        const value = parseScaleLabel(text);
        if (value == null || value < 0.01 || value > 100) {
          this.app.setStatus(tr("Enter a scale such as 1:2.5 or 2:1."));
          customScale.value = v.scale == null ? '' : scaleLabel(v.scale);
          return;
        }
        ws.setViewScale(v.id, value);
      });
      const centers = checkbox(tr("Center marks"), v.centers !== false, (value) => ws.updateFromPanel((x) => {
        const q = x.views.find((r) => r.id === v.id);
        if (q) q.centers = value;
      }, tr("Center marks")));
      extra.append(centers);
      if (this.app.store.doc.kind === 'assembly') {
        const balloons = checkbox(tr("Balloons"), !!v.balloons, (value) => ws.updateFromPanel((x) => {
          const q = x.views.find((r) => r.id === v.id);
          if (q) q.balloons = value;
        }, tr("Balloons")));
        extra.append(balloons);
      }
      extra.append(
        h('div', { class: 'rel-field' }, h('div', { class: 'field-label' }, tr("View scale")), scaleSel),
        h('div', { class: 'rel-field' }, h('div', { class: 'field-label' }, tr("Custom scale")), customScale),
      );
      row.append(extra);
    }
    return row;
  }
}


