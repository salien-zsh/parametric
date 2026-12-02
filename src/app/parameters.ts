// Fusion-style parameter table: user parameters, feature parameters and sketch
// dimensions in one grouped, filterable table with import and export.

import type { Feature, Id, Param, SketchFeature, Variable } from '../model/types';
import { isDimension } from '../model/types';
import { getPath, PARAM_FIELDS, setPath, type ParamKind } from '../model/features';
import { evaluate, evaluateVariables, renameReferences, reservedName, type Lookup } from '../model/expr';
import { mapExpressions } from '../model/document';
import { UNIT_SYSTEMS, formatNumber } from '../model/units';
import { uniqueId } from '../model/ids';
import { download, pickDeviceFile } from '../platform/files';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { showDialog, toast } from '../ui/overlay';
import type { App } from './app';
import { tr } from '../i18n';

type Unit = 'length' | 'angle' | 'number';

interface FeatureRow {
  feature: Feature;
  path: string;
  label: string;
  kind: ParamKind;
  name: string;
  expr: string;
}

interface SketchRow {
  sketch: SketchFeature;
  dimId: Id;
  name: string;
  expr: string;
  kind: 'length' | 'angle';
}

interface Snapshot {
  variables: Variable[];
  feature: Map<string, Param>;
  dims: Map<string, Param>;
}

const unitLabel = (unit: Unit, lengthUnit: string) => unit === 'length' ? lengthUnit : unit === 'angle' ? '°' : '';

/** 30.000000 -> "30", 25.400000 -> "25.4": keeps editable expressions readable. */
function compactNumber(value: number, digits: number): string {
  return String(Number(formatNumber(value, digits)));
}

function csvEscape(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

function parseUnit(value: string): Unit | undefined {
  const v = value.trim().toLowerCase();
  if (['length', 'mm', 'in', 'cm', 'm', '长度'].includes(v)) return 'length';
  if (['angle', 'deg', '°', '角度'].includes(v)) return 'angle';
  if (['number', 'none', '—', '-', '无'].includes(v)) return 'number';
  return undefined;
}

/** Parameter table: user parameters grouped separately from feature and sketch values. */
export async function parametersDialog(app: App) {
  const signal = app.documentSignal;
  const doc = app.store.doc;
  const lengthUnit = UNIT_SYSTEMS[doc.units].length;
  const scale = UNIT_SYSTEMS[doc.units].scale;
  const rows: Variable[] = structuredClone(doc.variables);
  const originalNames = new Map(doc.variables.map((v) => [v.id, v.name]));
  const originalValues = evaluateVariables(doc.variables).values;
  const variableIds = new Set(originalNames.keys());
  const snapshot: Snapshot = {
    variables: structuredClone(doc.variables),
    feature: new Map(),
    dims: new Map(),
  };

  // Feature parameters, numbered d1..dn within each feature like a CAD table.
  const featureGroups: { feature: Feature; rows: FeatureRow[] }[] = [];
  for (const f of doc.features) {
    const fields = PARAM_FIELDS[f.type];
    if (!fields?.length) continue;
    const group: FeatureRow[] = [];
    fields.forEach((field) => {
      const value = getPath(f, field.path);
      if (value === undefined || value === null) return;
      snapshot.feature.set(`${f.id}|${field.path}`, value as Param);
      const expr = typeof value === 'number' ? compactNumber(field.kind === 'length' ? value / scale : value, 6) : String(value);
      group.push({ feature: f, path: field.path, label: field.label, kind: field.kind, name: `d${group.length + 1}`, expr });
    });
    if (group.length) featureGroups.push({ feature: f, rows: group });
  }

  // Sketch dimensions, using their D1/D2 names.
  const sketchGroups: { sketch: SketchFeature; rows: SketchRow[] }[] = [];
  for (const f of doc.features) {
    if (f.type !== 'sketch') continue;
    const group: SketchRow[] = [];
    for (const c of f.constraints) {
      if (!isDimension(c)) continue;
      snapshot.dims.set(`${f.id}|${c.id}`, c.value);
      const kind = c.type === 'angle' ? 'angle' : 'length';
      const expr = typeof c.value === 'number' ? compactNumber(c.value / (kind === 'length' ? scale : 1), 6) : String(c.value);
      group.push({ sketch: f, dimId: c.id, name: c.name, expr, kind });
    }
    if (group.length) sketchGroups.push({ sketch: f, rows: group });
  }

  const filter = h('input', { class: 'input params-filter', type: 'search', placeholder: tr("Filter"), 'aria-label': tr("Filter parameters") }) as HTMLInputElement;
  const applyNow = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
  const tbody = h('tbody');
  const err = h('div', { class: 'field-label', role: 'alert', style: { color: 'var(--danger)' } });
  const cells = new Map<Variable, { expr: HTMLInputElement; result: HTMLElement; row: HTMLTableRowElement }>();
  let liveApplied = false;

  const valuesNow = () => evaluateVariables(rows).values;
  const lookup: Lookup = (name) => valuesNow().get(name);

  const buildRenames = (): Map<string, string | number> => {
    const renamed = new Map<string, string | number>();
    for (const r of rows) {
      const was = originalNames.get(r.id);
      if (was !== undefined && was !== r.name) renamed.set(was, r.name);
    }
    for (const [id, was] of originalNames) {
      const value = originalValues.get(was);
      if (rows.some((r) => r.id === id || r.name === was) || value === undefined) continue;
      renamed.set(was, value);
    }
    return renamed;
  };

  const evalDisplay = (expr: string, kind: Unit): string => {
    const s = expr.trim();
    if (!s) return '';
    try {
      const v = evaluate(s.replace(/^=/, ''), { kind: kind === 'length' ? 'length' : kind === 'angle' ? 'angle' : 'none', lookup });
      if (!Number.isFinite(v)) return '';
      return `${formatNumber(kind === 'length' ? v / scale : v, 4)}${unitLabel(kind, lengthUnit) ? ` ${unitLabel(kind, lengthUnit)}` : ''}`;
    } catch { return ''; }
  };

  const matches = (text: string) => {
    const q = filter.value.trim().toLowerCase();
    return !q || text.toLowerCase().includes(q);
  };

  /** Writes the staged rows into the document (used for the live-apply option). */
  const commitFeatureAndDims = (d = app.store.doc) => {
    for (const g of featureGroups) {
      const target = d.features.find((f) => f.id === g.feature.id);
      if (!target) continue;
      for (const r of g.rows) {
        try {
          const value = r.expr.trim().startsWith('=') ? r.expr.trim() : evaluate(r.expr.trim(), {
            kind: r.kind === 'length' ? 'length' : r.kind === 'angle' ? 'angle' : 'none',
            bareScale: r.kind === 'length' ? scale : 1,
            lookup,
          });
          if (Number.isFinite(value as number) || typeof value === 'string') setPath(target, r.path, r.kind === 'count' ? Math.round(value as number) : value);
        } catch { /* invalid text stays unapplied until OK explains it */ }
      }
    }
    for (const g of sketchGroups) {
      const target = d.features.find((f) => f.id === g.sketch.id);
      if (target?.type !== 'sketch') continue;
      for (const r of g.rows) {
        const dim = target.constraints.find((c) => c.id === r.dimId);
        if (!dim || !isDimension(dim)) continue;
        try {
          const value = r.expr.trim().startsWith('=') ? r.expr.trim() : evaluate(r.expr.trim(), {
            kind: r.kind === 'length' ? 'length' : 'angle', bareScale: r.kind === 'length' ? scale : 1, lookup,
          });
          if (Number.isFinite(value as number) || typeof value === 'string') dim.value = value as Param;
        } catch { /* see above */ }
      }
    }
  };

  const applyLive = () => {
    if (!applyNow.checked) return;
    const { errors } = evaluateVariables(rows);
    if (errors.size) return;
    app.store.change(tr("Edit parameters"), (d) => {
      d.variables = structuredClone(rows);
      commitFeatureAndDims(d);
    });
    liveApplied = true;
    app.sketchEditor?.resolve();
  };

  const refresh = () => {
    const { values, errors } = evaluateVariables(rows);
    for (const v of rows) {
      const c = cells.get(v);
      if (!c) continue;
      const val = values.get(v.name);
      const e = errors.get(v.name);
      c.result.textContent = e ? e : val !== undefined ? `${formatNumber(val, 4)}${unitLabel(v.unit ?? 'number', lengthUnit) ? ` ${unitLabel(v.unit ?? 'number', lengthUnit)}` : ''}` : '';
      c.result.classList.toggle('error', !!e);
      c.expr.setAttribute('aria-label', `Value or expression of ${v.name || 'variable'}`);
      if (e) c.expr.setAttribute('aria-invalid', 'true'); else c.expr.removeAttribute('aria-invalid');
    }
  };

  const tbodyAppendGroup = (title: string, count: number, rowsToShow: () => HTMLElement[]) => {
    const body = h('div', { class: 'params-group-body' });
    rowsToShow().forEach((r) => body.append(r));
    const head = h('tr', { class: 'params-group' },
      h('td', { colSpan: 6 },
        h('span', { class: 'params-chev' }, icon('chevronDown', 12)),
        h('span', {}, title),
        h('span', { class: 'params-count' }, String(count))));
    body.hidden = false;
    const wrap = h('tr', {}, h('td', { colSpan: 6, class: 'params-group-cell' }, h('div', { class: 'params-wrap' }, body)));
    head.addEventListener('click', () => {
      body.hidden = !body.hidden;
      head.querySelector('.params-chev')?.replaceChildren(icon(body.hidden ? 'chevronRight' : 'chevronDown', 12));
    });
    return [head, wrap];
  };

  const userRowsEl = () => {
    const shown = rows.filter((v) => matches(`${v.name} ${v.expr} ${v.comment ?? ''} ${v.unit ?? ''}`));
    const list: HTMLElement[] = [];
    if (!shown.length) list.push(h('tr', { class: 'params-empty' }, h('td', { colSpan: 6 }, filter.value.trim() ? tr("No matching rows.") : tr("No parameters yet."))));
    for (const v of shown) list.push(userRow(v));
    list.push(addRow());
    return list;
  };

  const userRow = (v: Variable): HTMLElement => {
    const name = h('input', { class: 'input params-input', value: v.name, spellcheck: 'false', 'aria-label': `Name of variable ${rows.indexOf(v) + 1}` }) as HTMLInputElement;
    const unit = h('select', { class: 'input params-unit', 'aria-label': tr("Unit of {0}", [v.name]) }) as HTMLSelectElement;
    for (const [value, label] of [['length', lengthUnit], ['angle', '°'], ['number', '—']] as const) unit.append(h('option', { value }, label));
    unit.value = v.unit ?? 'number';
    const expr = h('input', { class: 'input params-input', value: v.expr, spellcheck: 'false', 'aria-label': `Value or expression of ${v.name}` }) as HTMLInputElement;
    const result = h('td', { class: 'num params-value' });
    const comment = h('input', { class: 'input params-input', value: v.comment ?? '', 'aria-label': tr("Comment of {0}", [v.name]) }) as HTMLInputElement;
    const del = h('button', { class: 'icon-btn params-del', type: 'button', 'aria-label': tr("Delete {0}", [v.name]), title: tr("Delete") }, icon('more', 16));

    name.addEventListener('change', () => {
      v.name = name.value.trim();
      refresh();
      // Renames propagate through every expression on OK, so they are not applied live.
    });
    unit.addEventListener('change', () => { v.unit = unit.value as Unit; refresh(); applyLive(); });
    expr.addEventListener('change', () => { v.expr = expr.value.trim(); refresh(); applyLive(); });
    comment.addEventListener('change', () => { v.comment = comment.value.trim() || undefined; applyLive(); });
    del.addEventListener('click', () => {
      rows.splice(rows.indexOf(v), 1);
      draw();
      (tbody.querySelector('tr.params-user:last-of-type input') as HTMLInputElement | null)?.focus();
    });
    cells.set(v, { expr, result, row: h('tr', {}) as HTMLTableRowElement });
    const rowEl = h('tr', { class: 'params-row params-user' },
      h('td', {}, name), h('td', {}, unit), h('td', {}, expr), result, h('td', {}, comment), h('td', { class: 'params-actions' }, del));
    cells.get(v)!.row = rowEl as HTMLTableRowElement;
    return rowEl;
  };

  const addRow = () => {
    const add = h('button', { class: 'params-add', type: 'button' }, icon('plus', 13), tr("Add parameter"));
    add.addEventListener('click', () => {
      let n = rows.length + 1;
      while (rows.some((r) => r.name === `Var${n}`)) n++;
      rows.push({ id: uniqueId('v', variableIds), name: `Var${n}`, expr: '10', unit: 'length' });
      draw();
      (tbody.querySelector('tr.params-user:last-of-type input') as HTMLInputElement | null)?.focus();
    });
    return h('tr', { class: 'params-add-row' }, h('td', { colSpan: 6 }, add));
  };

  const featureRowEl = (r: FeatureRow): HTMLElement => {
    const expr = h('input', { class: 'input params-input', value: r.expr, spellcheck: 'false', 'aria-label': tr("Expression of {0}", [r.name]) }) as HTMLInputElement;
    const result = h('td', { class: 'num params-value' }, evalDisplay(r.expr, r.kind === 'count' ? 'number' : r.kind));
    expr.addEventListener('change', () => {
      r.expr = expr.value.trim();
      result.textContent = evalDisplay(r.expr, r.kind === 'count' ? 'number' : r.kind);
      applyLive();
    });
    return h('tr', { class: 'params-row' },
      h('td', { class: 'params-name' }, r.name), h('td', {}, r.kind === 'length' ? lengthUnit : r.kind === 'angle' ? '°' : ''),
      h('td', {}, expr), result, h('td', { class: 'params-comment' }, r.label), h('td'));
  };

  const sketchRowEl = (r: SketchRow) => {
    const expr = h('input', { class: 'input params-input', value: r.expr, spellcheck: 'false', 'aria-label': tr("Expression of {0}", [r.name]) }) as HTMLInputElement;
    const result = h('td', { class: 'num params-value' }, evalDisplay(r.expr, r.kind));
    expr.addEventListener('change', () => { r.expr = expr.value.trim(); result.textContent = evalDisplay(r.expr, r.kind); applyLive(); });
    return h('tr', { class: 'params-row' },
      h('td', { class: 'params-name' }, r.name), h('td', {}, r.kind === 'length' ? lengthUnit : '°'),
      h('td', {}, expr), result, h('td', { class: 'params-comment' }, tr("Sketch dimension")), h('td'));
  };

  const visible = (text: string) => matches(text);
  const draw = () => {
    tbody.textContent = '';
    cells.clear();
    const userPart = userRowsEl();
    tbody.append(...tbodyAppendGroup(tr("User parameters"), rows.filter((v) => matches(`${v.name} ${v.expr} ${v.comment ?? ''}`)).length || 0, () => userPart));
    for (const g of featureGroups) {
      const shown = g.rows.filter((r) => visible(`${r.name} ${r.expr} ${r.label} ${g.feature.name}`));
      tbody.append(...tbodyAppendGroup(g.feature.name, shown.length, () => shown.length
        ? shown.map(featureRowEl)
        : [h('tr', { class: 'params-empty' }, h('td', { colSpan: 6 }, tr("No matching rows.")))]));
    }
    for (const g of sketchGroups) {
      const shown = g.rows.filter((r) => visible(`${r.name} ${r.expr} ${g.sketch.name}`));
      tbody.append(...tbodyAppendGroup(g.sketch.name, shown.length, () => shown.length
        ? shown.map(sketchRowEl)
        : [h('tr', { class: 'params-empty' }, h('td', { colSpan: 6 }, tr("No matching rows.")))]));
    }
    if (!featureGroups.length && !sketchGroups.length) {
      tbody.append(h('tr', { class: 'params-empty' }, h('td', { colSpan: 6 }, tr("Feature and sketch parameters appear here once the model has some."))));
    }
    refresh();
  };
  filter.addEventListener('input', draw);

  const importBtn = h('button', { class: 'btn small', type: 'button' }, icon('upload', 14), tr("Import..."));
  importBtn.addEventListener('click', async () => {
    const file = await pickDeviceFile('.csv,.json,text/csv,application/json');
    if (!file) return;
    const text = await file.text();
    try {
      let incoming: Partial<Variable>[] = [];
      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed = JSON.parse(text) as unknown;
        const list = Array.isArray(parsed) ? parsed : (parsed as { parameters?: unknown }).parameters;
        if (!Array.isArray(list)) throw new Error(tr("This JSON file has no parameters list."));
        incoming = list as Partial<Variable>[];
      } else {
        const table = parseCsv(text);
        const head = table.shift() ?? [];
        const idx = (names: string[], fallback: number) => head.findIndex((h2) => names.includes(h2.trim().toLowerCase())) >= 0
          ? head.findIndex((h2) => names.includes(h2.trim().toLowerCase())) : fallback;
      const ni = idx(['name', '名称'], 0), ui = idx(['unit', '单位'], 1), ei = idx(['expression', 'expr', '表达式'], 2), ci = idx(['comment', '注释'], 4);
        incoming = table.map((r) => ({ name: r[ni], unit: parseUnit(r[ui] ?? ''), expr: r[ei], comment: r[ci] }));
      }
      let added = 0;
      for (const item of incoming) {
        const name = String(item.name ?? '').trim();
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || rows.some((r) => r.name === name)) continue;
        rows.push({ id: uniqueId('v', variableIds), name, expr: String(item.expr ?? '10'), unit: item.unit ?? 'number', comment: item.comment ? String(item.comment).slice(0, 200) : undefined });
        added++;
      }
      draw();
      toast({ kind: added ? 'info' : 'warning', message: added ? tr("Imported {0} parameter(s).", [added]) : tr("No new parameters to import.") });
    } catch (e) {
      toast({ kind: 'error', message: (e as Error).message });
    }
  });

  const exportCsv = h('button', { class: 'btn small', type: 'button' }, icon('download', 14), tr("Export CSV..."));
  exportCsv.addEventListener('click', () => {
    const values = valuesNow();
    const lines = [['name', 'unit', 'expression', 'value', 'comment'].join(',')];
    for (const v of rows) {
      lines.push([v.name, unitLabel(v.unit ?? 'number', lengthUnit), v.expr, `${values.get(v.name) ?? ''}`, v.comment ?? ''].map((s) => csvEscape(String(s))).join(','));
    }
    download(lines.join('\n'), `${doc.name || 'parameters'}-parameters.csv`, 'text/csv');
  });

  const exportJson = h('button', { class: 'btn small', type: 'button' }, icon('download', 14), tr("Export JSON..."));
  exportJson.addEventListener('click', () => {
    const values = valuesNow();
    const payload = {
      document: doc.name,
      units: doc.units,
      parameters: rows.map((v) => ({ name: v.name, unit: v.unit ?? 'number', expression: v.expr, value: values.get(v.name) ?? null, comment: v.comment ?? '' })),
      features: featureGroups.map((g) => ({ feature: g.feature.name, type: g.feature.type, parameters: g.rows.map((r) => ({ name: r.name, expression: r.expr, value: evalDisplay(r.expr, r.kind === 'count' ? 'number' : r.kind), label: r.label })) })),
      sketches: sketchGroups.map((g) => ({ sketch: g.sketch.name, dimensions: g.rows.map((r) => ({ name: r.name, expression: r.expr, value: evalDisplay(r.expr, r.kind) })) })),
    };
    download(JSON.stringify(payload, null, 2), `${doc.name || 'parameters'}-parameters.json`, 'application/json');
  });

  draw();
  const v = await showDialog({
    title: tr("Parameters"),
    signal,
    wide: true,
    className: 'params-dialog',
    body: [
      h('p', { class: 'params-hint' }, tr("Edit expressions and units. Changes apply when you press Enter or leave the field.")),
      h('label', { class: 'params-applynow' }, applyNow, h('span', {}, tr("Apply each change when leaving the field"))),
      h('div', { class: 'params-toolbar' },
        h('div', { class: 'params-search' }, icon('search', 14), filter),
        h('div', { class: 'params-files' }, importBtn, exportCsv, exportJson)),
      h('div', { class: 'params-table-wrap' }, h('table', { class: 'table params-table' },
        h('thead', {}, h('tr', {}, h('th', {}, tr("Name")), h('th', {}, tr("Unit")), h('th', {}, tr("Expression")), h('th', {}, tr("Value")), h('th', {}, tr("Comment")), h('th', { 'aria-label': tr("Row actions") }, ''))),
        tbody)),
      err,
    ],
    buttons: [{ label: tr("Cancel"), value: 'cancel' }, { label: tr("OK"), value: 'ok', primary: true }],
    onAction: (a) => {
      if (a === 'cancel') {
        if (liveApplied) { restoreSnapshot(app, snapshot, true); liveApplied = false; }
        return true;
      }
      if (a !== 'ok') return;
      const names = rows.map((r) => r.name);
      const bad = names.find((n) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(n));
      if (bad !== undefined) { err.textContent = tr("{0} is not a valid name. Use letters, digits and underscores, starting with a letter.", [bad]); return false; }
      const taken = rows.find((r) => originalNames.get(r.id) !== r.name && reservedName(r.name));
      if (taken) { err.textContent = tr("{0} is a constant, unit or function name. Choose another name.", [taken.name]); return false; }
      if (new Set(names).size !== names.length) { err.textContent = tr("Parameter names must be unique."); return false; }
      const renames = buildRenames();
      const preview = renames.size ? rows.map((r) => ({ ...r, expr: renameReferences(r.expr, renames) })) : rows;
      const { errors } = evaluateVariables(preview);
      if (errors.size) { err.textContent = tr("Fix the errors first: {0}", [[...errors].map(([k, m]) => `${k}: ${m}`).join('; ')]); return false; }
      return;
    },
  });
  if (v === 'ok' && !signal.aborted) {
    const renamed = buildRenames();
    if (renamed.size) {
      // Keep the staged expressions in step with the document-wide rename, because
      // the staged feature and sketch values are written back on OK.
      for (const r of rows) r.expr = renameReferences(r.expr, renamed);
      for (const g of featureGroups) for (const r of g.rows) r.expr = renameReferences(r.expr, renamed);
      for (const g of sketchGroups) for (const r of g.rows) r.expr = renameReferences(r.expr, renamed);
    }
    app.store.change(tr("Edit parameters"), (d) => {
      d.variables = [];
      if (renamed.size) mapExpressions(d, (src) => renameReferences(src, renamed));
      d.variables = rows;
      commitFeatureAndDims(d);
    });
    app.sketchEditor?.resolve();
  } else if (v === null) {
    // The close button puts back what an immediate apply wrote.
    if (liveApplied) restoreSnapshot(app, snapshot, true);
  }
}

/** Puts the document back to the state it had when the table opened. */
function restoreSnapshot(app: App, snapshot: Snapshot, apply: boolean) {
  if (!apply) return;
  app.store.change(tr("Revert parameters"), (d) => {
    d.variables = structuredClone(snapshot.variables);
    for (const [key, value] of snapshot.feature) {
      const [featureId, path] = key.split('|');
      const f = d.features.find((x) => x.id === featureId);
      if (f) setPath(f, path, value);
    }
    for (const [key, value] of snapshot.dims) {
      const [featureId, dimId] = key.split('|');
      const f = d.features.find((x) => x.id === featureId);
      if (f?.type !== 'sketch') continue;
      const dim = f.constraints.find((c) => c.id === dimId);
      if (dim && isDimension(dim)) dim.value = value;
    }
  });
  app.sketchEditor?.resolve();
}
