import type { DrawingDoc } from './types';

const sheets = new Set(['A4', 'A3', 'A2', 'A1', 'Letter', 'Tabloid']);
const frames = new Set(['gb', 'none']);
const dimensionKinds = new Set(['aligned', 'horizontal', 'vertical', 'diameter', 'radius', 'angular']);
const roughnessSymbols = new Set(['basic', 'material', 'prohibited']);
const roughnessParameters = new Set(['Ra', 'Rz']);
const gdtSymbols = new Set(['straightness', 'flatness', 'circularity', 'cylindricity', 'perpendicularity', 'parallelism', 'position', 'concentricity']);
const gdtModifiers = new Set(['maximum', 'minimum', 'protrusion']);
const datumModifiers = new Set(['maximum', 'minimum']);
const fonts = new Set(['gb', 'sans']);
const centerlineKinds = new Set(['line', 'mark', 'symmetry', 'circular']);
const kinds = new Set(['front', 'back', 'left', 'right', 'top', 'bottom', 'isometric', 'section', 'detail', 'auxiliary']);
const axes = new Set(['x', 'y', 'z']);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const optionalText = (v: unknown): boolean => v == null || (typeof v === 'string' && v.length <= 120);
const inRange = (v: unknown, lo: number, hi: number): boolean => v == null || (finite(v) && v >= lo && v <= hi);

/** Sheet style: a known font and four millimetre measures inside their ranges. */
function validStyle(style: Record<string, unknown>): boolean {
  if (style.font != null && !fonts.has(style.font as string)) return false;
  return inRange(style.arrowSize, 1, 6) && inRange(style.textHeight, 1.5, 8)
    && inRange(style.lineGap, 0.2, 4) && inRange(style.lineWidth, 0.09, 0.7);
}

/** One extra GB change-table row holds only short text fields. */
function validChangeRow(row: Record<string, unknown>): boolean {
  return ['mark', 'count', 'zone', 'fileNo', 'sign', 'date'].every((k) => optionalText(row[k]));
}

/** One toleranced row: size, optional Ø, modifiers and valid datum references. */
function validFeatureRow(row: Record<string, unknown>): boolean {
  if (!finite(row.tolerance) || row.tolerance <= 0) return false;
  if (row.diameter != null && typeof row.diameter !== 'boolean') return false;
  if (row.modifier != null && !gdtModifiers.has(row.modifier as string)) return false;
  if (row.datumModifier != null && !datumModifiers.has(row.datumModifier as string)) return false;
  if (row.datum != null && (typeof row.datum !== 'string' || row.datum.length > 12
    || row.datum.split('|').some((s) => !/^[A-Z0-9]{1,3}$/.test(s.trim())))) return false;
  return true;
}

/** Check the sheet and every view before a file can replace the open document. */
export function validDrawing(value: unknown, nested = false): value is DrawingDoc {
  if (!object(value) || (nested && value.sheets != null) || typeof value.sheet !== 'string' || !sheets.has(value.sheet)
    || typeof value.landscape !== 'boolean' || !finite(value.scale) || value.scale <= 0
    || typeof value.title !== 'string' || typeof value.drawnBy !== 'string' || typeof value.notes !== 'string'
    || (value.number != null && typeof value.number !== 'string')
    || (value.revision != null && typeof value.revision !== 'string')
    || (value.company != null && typeof value.company !== 'string')
    || !optionalText(value.checkedBy) || !optionalText(value.processedBy)
    || !optionalText(value.standardizedBy) || !optionalText(value.approvedBy)
    || !optionalText(value.stage) || !optionalText(value.weight)
    || (value.changeRows != null && (!Array.isArray(value.changeRows) || value.changeRows.length > 2
      || !value.changeRows.every((row) => object(row) && validChangeRow(row))))
    || (value.style != null && (!object(value.style) || !validStyle(value.style)))
    || (value.autoPlaceViews != null && typeof value.autoPlaceViews !== 'boolean')
    || (value.autoPlaceDimensions != null && typeof value.autoPlaceDimensions !== 'boolean')
    || (value.showBom != null && typeof value.showBom !== 'boolean')
    || (value.showTitleBlock != null && typeof value.showTitleBlock !== 'boolean')
    || (value.showRevisionTable != null && typeof value.showRevisionTable !== 'boolean')
    || (value.alignViews != null && typeof value.alignViews !== 'boolean')
    || (value.projectionAngle != null && !['first', 'third'].includes(value.projectionAngle as string))
    || (value.frame != null && (!frames.has(value.frame as string)))
    || !Array.isArray(value.views)) return false;
  if (value.centerlines != null) {
    if (!Array.isArray(value.centerlines)) return false;
    for (const c of value.centerlines) {
      if (!object(c) || typeof c.id !== 'string' || !c.id || typeof c.view !== 'string' || !c.view) return false;
      if (!Array.isArray(c.a) || c.a.length !== 2 || !c.a.every(finite)) return false;
      if (!Array.isArray(c.b) || c.b.length !== 2 || !c.b.every(finite)) return false;
      if (c.kind != null && !centerlineKinds.has(c.kind as string)) return false;
    }
  }
  if (value.callouts != null) {
    if (!Array.isArray(value.callouts)) return false;
    for (const c of value.callouts) {
      if (!object(c) || typeof c.id !== 'string' || !c.id || typeof c.view !== 'string' || !c.view) return false;
      if (typeof c.text !== 'string') return false;
      if (!Array.isArray(c.p) || c.p.length !== 2 || !c.p.every(finite)) return false;
    }
  }
  if (value.roughness != null) {
    if (!Array.isArray(value.roughness)) return false;
    for (const r of value.roughness) {
      if (!object(r) || typeof r.id !== 'string' || !r.id || typeof r.view !== 'string' || !r.view) return false;
      if (!Array.isArray(r.p) || r.p.length !== 2 || !r.p.every(finite)) return false;
      if (!finite(r.offset) || !roughnessSymbols.has(r.symbol as string) || !roughnessParameters.has(r.parameter as string)
        || !finite(r.value) || r.value <= 0) return false;
    }
  }
  if (value.datums != null) {
    if (!Array.isArray(value.datums)) return false;
    for (const s of value.datums) {
      if (!object(s) || typeof s.id !== 'string' || !s.id || typeof s.view !== 'string' || !s.view) return false;
      if (!Array.isArray(s.p) || s.p.length !== 2 || !s.p.every(finite)) return false;
      if (!finite(s.offset) || typeof s.label !== 'string' || !/^[A-Z0-9]{1,3}$/.test(s.label)) return false;
    }
  }
  if (value.featureFrames != null) {
    if (!Array.isArray(value.featureFrames)) return false;
    for (const f of value.featureFrames) {
      if (!object(f) || typeof f.id !== 'string' || !f.id || typeof f.view !== 'string' || !f.view) return false;
      if (!Array.isArray(f.p) || f.p.length !== 2 || !f.p.every(finite)) return false;
      if (!finite(f.offset) || !gdtSymbols.has(f.symbol as string)) return false;
      if (!validFeatureRow(f)) return false;
      if (f.rows != null) {
        if (!Array.isArray(f.rows) || !f.rows.length || f.rows.length > 2) return false;
        if (!f.rows.every((row) => object(row) && validFeatureRow(row))) return false;
      }
    }
  }
  if (value.dimensions != null) {
    if (!Array.isArray(value.dimensions)) return false;    for (const d of value.dimensions) {
      if (!d || typeof d !== 'object') return false;
      const dim = d as Record<string, unknown>;
      if (typeof dim.id !== 'string' || !dim.id || typeof dim.view !== 'string' || !dim.view) return false;
      const pair = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
      if (!pair(dim.a) || !pair(dim.b) || typeof dim.offset !== 'number' || !Number.isFinite(dim.offset)) return false;
      if (dim.kind != null && (!dimensionKinds.has(dim.kind as string))) return false;
      if (dim.kind === 'angular') {
        const lines = dim.lines;
        if (!Array.isArray(lines) || lines.length !== 2) return false;
        for (const line of lines) {
          if (!object(line)) return false;
          const l = line as Record<string, unknown>;
          if (!pair(l.a) || !pair(l.b)) return false;
          if (l.edge != null && (!object(l.edge) || typeof (l.edge as Record<string, unknown>).name !== 'string')) return false;
        }
        if (dim.sector != null && dim.sector !== 0 && dim.sector !== 1) return false;
      }
      if (!optionalText(dim.text)) return false;
      if (dim.tolerance != null) {
        if (!object(dim.tolerance)) return false;
        const tol = dim.tolerance as Record<string, unknown>;
        if (tol.upper != null && !finite(tol.upper)) return false;
        if (tol.lower != null && !finite(tol.lower)) return false;
        if (tol.fit != null && (typeof tol.fit !== 'string' || tol.fit.length > 24)) return false;
      }
    }
  }
  if (value.sketches != null) {
    if (!Array.isArray(value.sketches)) return false;
    for (const s of value.sketches) {
      if (!object(s) || typeof s.id !== 'string' || !s.id || !Array.isArray(s.entities) || s.entities.length > 10000) return false;
      for (const e of s.entities) {
        if (!object(e)) return false;
        if (e.kind === 'line' || e.kind === 'rectangle') {
          if (!Array.isArray(e.a) || e.a.length !== 2 || !e.a.every(finite)
            || !Array.isArray(e.b) || e.b.length !== 2 || !e.b.every(finite)) return false;
        } else if (e.kind === 'circle') {
          if (!Array.isArray(e.c) || e.c.length !== 2 || !e.c.every(finite) || !finite(e.r) || e.r <= 0) return false;
        } else return false;
      }
    }
  }
  if (value.texts != null) {
    if (!Array.isArray(value.texts)) return false;
    for (const t of value.texts) {
      if (!object(t) || typeof t.id !== 'string' || !t.id || !finite(t.x) || !finite(t.y)) return false;
      if (typeof t.text !== 'string' || t.text.length > 1000) return false;
      if (!inRange(t.height, 1, 20) || !inRange(t.angle, -360, 360)) return false;
      if (t.leader != null) {
        if (!object(t.leader) || typeof t.leader.view !== 'string' || !t.leader.view) return false;
        if (!Array.isArray(t.leader.p) || t.leader.p.length !== 2 || !t.leader.p.every(finite)) return false;
      }
    }
  }
  if (value.revisions != null) {
    if (!Array.isArray(value.revisions)) return false;
    for (const r of value.revisions) {
      if (!object(r) || typeof r.id !== 'string' || !r.id || !finite(r.x) || !finite(r.y)
        || !finite(r.w) || !finite(r.h) || r.w <= 0 || r.h <= 0) return false;
      if (r.label != null && (typeof r.label !== 'string' || r.label.length > 8)) return false;
    }
  }
  if (value.welds != null) {
    if (!Array.isArray(value.welds)) return false;
    for (const w of value.welds) {
      if (!object(w) || typeof w.id !== 'string' || !w.id || typeof w.view !== 'string' || !w.view) return false;
      if (!Array.isArray(w.p) || w.p.length !== 2 || !w.p.every(finite)) return false;
      if (!finite(w.offset) || !['fillet', 'square', 'groove', 'butt'].includes(w.type as string)) return false;
      if (!inRange(w.size, 0.1, 100) || (w.length != null && (!finite(w.length) || w.length <= 0))) return false;
    }
  }
  if (value.sheets != null) {
    if (!Array.isArray(value.sheets)) return false;
    for (const sheet of value.sheets) if (!validDrawing(sheet, true)) return false;
  }
  const ids = new Set<string>();
  for (const v of value.views) {
    if (!object(v) || typeof v.id !== 'string' || !v.id || ids.has(v.id)
      || typeof v.kind !== 'string' || !kinds.has(v.kind) || !finite(v.x) || !finite(v.y)
      || typeof v.hidden !== 'boolean' || typeof v.dims !== 'boolean') return false;
    if (v.scale != null && (!finite(v.scale) || v.scale <= 0)) return false;
    if (v.parent != null && (typeof v.parent !== 'string' || !v.parent)) return false;
    if (v.projection != null && (typeof v.projection !== 'string' || !['left', 'right', 'top', 'bottom'].includes(v.projection))) return false;
    if (v.breakAlignment != null && typeof v.breakAlignment !== 'boolean') return false;
    if (v.breaks != null && (!Array.isArray(v.breaks) || v.breaks.some((b, i) => !object(b)
      || (b.orientation !== 'horizontal' && b.orientation !== 'vertical')
      || (i > 0 && b.orientation !== (v.breaks as { orientation: string }[])[0].orientation)
      || !finite(b.start) || !finite(b.end) || !finite(b.gap)
      || b.end <= b.start || b.gap < 0 || b.gap >= b.end - b.start))) return false;
    if (v.centers != null && typeof v.centers !== 'boolean') return false;
    if (v.holes != null && typeof v.holes !== 'boolean') return false;
    if (v.balloons != null && typeof v.balloons !== 'boolean') return false;
    if (v.section != null && (!object(v.section) || typeof v.section.axis !== 'string' || !axes.has(v.section.axis)
      || !finite(v.section.offset) || (v.section.flip != null && typeof v.section.flip !== 'boolean')
      || (v.section.source != null && (typeof v.section.source !== 'string' || !v.section.source))
      || (v.section.angle != null && !finite(v.section.angle))
      || (v.section.at != null && (!Array.isArray(v.section.at) || v.section.at.length !== 2 || !v.section.at.every(finite)))
      || (v.section.arrow != null && (!Array.isArray(v.section.arrow) || v.section.arrow.length !== 2 || !v.section.arrow.every(finite)))
      || (v.section.normal != null && (!Array.isArray(v.section.normal) || v.section.normal.length !== 3 || !v.section.normal.every(finite)))
      || (v.section.line != null && (!Array.isArray(v.section.line) || v.section.line.length !== 3 || !v.section.line.every(finite)))
      || (v.section.depthMode != null && !['full', 'cutOnly', 'distance'].includes(v.section.depthMode as string))
      || (v.section.depth != null && (!finite(v.section.depth) || v.section.depth <= 0))
      || (v.section.depthMode === 'distance' && v.section.depth == null)
    )) return false;
    if (v.auxiliary != null && (!object(v.auxiliary) || !object(v.auxiliary.face) || typeof v.auxiliary.face.name !== 'string' || !v.auxiliary.face.name)) return false;
    if (v.detail != null && (!object(v.detail) || typeof v.detail.source !== 'string' || !v.detail.source
      || !finite(v.detail.x) || !finite(v.detail.y) || !finite(v.detail.radius) || v.detail.radius <= 0
      || !finite(v.detail.scale) || v.detail.scale <= 0)) return false;
    ids.add(v.id);
  }
  return true;
}
