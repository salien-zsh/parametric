// Dialogs and tool panels: equations, material, part properties, options,
// mass properties, keyboard shortcuts, about, measure, section view, and the
// sketch Offset / Mirror / Convert Entities tools.

import type { Vec3 } from '../math/vec';
import type { MassProperties } from '../kernel/protocol';
import { dist, dot, normalize, sub } from '../math/vec';
import { evaluateVariables, referencedNames, renameReferences, reservedName, variableReferenceChanges } from '../model/expr';
import { changeUnits, mapExpressions } from '../model/document';
import type { MaterialRef, SkDimension, UnitSystem, Variable } from '../model/types';
import { UNIT_SYSTEMS, formatNumber } from '../model/units';
import { BASE_FRAMES } from '../model/planes';
import { MATERIALS } from '../model/materials';
import { uniqueId } from '../model/ids';
import { mirrorAxisDirection, mirrorEntities, offsetCurves, pickMirrorAxis } from '../sketch/ops';
import { SketchIndex } from '../sketch/geom';
import { desktopAPI } from '../platform/desktop-api';
import { h, formatShortcut, isMac, nextDomId } from '../ui/dom';
import { icon } from '../ui/icons';
import { showDialog, toast } from '../ui/overlay';
import type { App } from './app';
import { PropertyPanel, SelectionBox, type SelBoxItem, checkbox, numberField, section, segmented, settleNumberFields, retireNumberFields } from './pm';
import { type SelItem, remapItem } from './selection';
import type { MeasureTarget } from '../kernel/protocol';
import { REPO_URL } from './shell';
import { convertTool, projectModelItems } from './sketch/constrain';
import { tr } from '../i18n';

// ---------- equations ----------

export async function equationsDialog(app: App) {
  const signal = app.documentSignal;
  const doc = app.store.doc;
  const rows: Variable[] = structuredClone(doc.variables);
  const tbody = h('tbody');
  const err = h('div', { class: 'field-label', role: 'alert', style: { color: 'var(--danger)' } });
  // Dimensions and feature values that refer to each variable.
  const dimUses = new Map<string, number>();
  mapExpressions({ ...doc, variables: [] }, (src) => {
    for (const n of new Set(referencedNames(src.replace(/^=/, '')))) dimUses.set(n, (dimUses.get(n) ?? 0) + 1);
    return src;
  });
  const originalNames = new Map(doc.variables.map((v) => [v.id, v.name]));
  // Retain deleted IDs too: a new row must never look like a renamed old row.
  const variableIds = new Set(originalNames.keys());
  // The rows are built once (and again when one is added or deleted); an edit
  // only updates the cells it affects, so the field being left keeps its place
  // in the tab order (rebuilding them sent keyboard focus out of the dialog).
  const cells = new Map<Variable, { expr: HTMLInputElement; result: HTMLElement; del: HTMLElement }>();
  // The name the other equations use for each row, while its typed name is not usable yet.
  const linked = new Map<Variable, string>();
  const refresh = () => {
    const { values, errors } = evaluateVariables(rows);
    for (const v of rows) {
      const c = cells.get(v)!;
      if (c.expr.value !== v.expr) c.expr.value = v.expr;
      c.expr.setAttribute('aria-label', `Value or expression of ${v.name || 'variable'}`);
      c.del.setAttribute('aria-label', `Delete ${v.name}`);
      const val = values.get(v.name);
      const e = errors.get(v.name);
      c.result.textContent = e ? e : val !== undefined ? formatNumber(val, 4) : '';
      c.result.style.color = e ? 'var(--danger)' : '';
      // The error is told to assistive tech on the field, not by colour alone.
      if (e) c.expr.setAttribute('aria-invalid', 'true');
      else c.expr.removeAttribute('aria-invalid');
    }
  };
  const draw = () => {
    tbody.textContent = '';
    cells.clear();
    rows.forEach((v, i) => {
      if (!linked.has(v)) linked.set(v, v.name);
      const name = h('input', { class: 'input', value: v.name, 'aria-label': `Name of variable ${i + 1}`, spellcheck: 'false' }) as HTMLInputElement;
      const expr = h('input', { class: 'input', value: v.expr, spellcheck: 'false' }) as HTMLInputElement;
      name.addEventListener('change', () => {
        // Other equations follow a renamed variable (dimensions and features do on OK).
        // Not from or onto a name another variable has too: its equations would be merged into this one's for good.
        // They follow from the name they still use, so a slip (an invalid or taken name) fixed later keeps them.
        const was = linked.get(v)!;
        v.name = name.value.trim();
        const renamed = new Map([[was, v.name]]);
        const shared = rows.some((r) => r !== v && (r.name === was || r.name === v.name || linked.get(r) === v.name));
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(v.name) && !shared) {
          for (const r of rows) if (r !== v) r.expr = renameReferences(r.expr, renamed);
          linked.set(v, v.name);
        }
        refresh();
      });
      expr.addEventListener('change', () => { v.expr = expr.value.trim(); refresh(); });
      const result = h('td', { class: 'num', id: nextDomId('eq-result') });
      expr.setAttribute('aria-describedby', result.id);
      const del = h('button', { class: 'icon-btn', type: 'button' }, icon('trash', 16));
      del.addEventListener('click', () => {
        rows.splice(i, 1);
        draw();
        // Focus stays in the table: on the row that moved up, else the one above, else Add variable.
        const next = tbody.querySelectorAll<HTMLButtonElement>('button')[Math.min(i, rows.length - 1)];
        (next ?? add).focus();
      });
      cells.set(v, { expr, result, del });
      tbody.append(h('tr', {},
        h('td', {}, name), h('td', {}, expr), result,
        h('td', { class: 'num' }, String(dimUses.get(originalNames.get(v.id) ?? v.name) ?? 0)),
        h('td', {}, del)));
    });
    refresh();
  };
  const add = h('button', { class: 'btn small', type: 'button' }, icon('plus', 14), tr("Add variable"));
  add.addEventListener('click', () => {
    let n = rows.length + 1;
    while (rows.some((r) => r.name === `Var${n}`)) n++;
    rows.push({ id: uniqueId('v', variableIds), name: `Var${n}`, expr: '10' });
    draw();
    (tbody.querySelector('tr:last-child input') as HTMLInputElement | null)?.focus();
  });
  draw();
  const v = await showDialog({
    title: tr("Equations and Global Variables"), signal,
    wide: true,
    body: [
      h('p', {}, `Define named values, then type "=" and a name (for example =Width/2) in any dimension or feature value to link it. Values use the part's units (${UNIT_SYSTEMS[doc.units].length}, degrees).`),
      h('table', { class: 'table' }, h('thead', {}, h('tr', {}, h('th', {}, tr("Name")), h('th', {}, tr("Value / Equation")), h('th', {}, tr("Evaluates to")), h('th', {}, tr("Used by")), h('th', {}, h('span', { class: 'sr-only' }, tr("Delete"))))), tbody),
      add, err,
    ],
    buttons: [{ label: tr("Cancel"), value: 'cancel' }, { label: tr("OK"), value: 'ok', primary: true }],
    onAction: (a) => {
      if (a !== 'ok') return;
      const names = rows.map((r) => r.name);
      const bad = names.find((n) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(n));
      if (bad !== undefined) { err.textContent = `"${bad}" is not a valid name. Use letters, digits and underscores, starting with a letter.`; return false; }
      // Checked for new and renamed variables only, so a part saved with such a name still opens here.
      const taken = rows.find((r) => originalNames.get(r.id) !== r.name && reservedName(r.name));
      if (taken) { err.textContent = `"${taken.name}" is a constant, unit or function name. Choose another name.`; return false; }
      if (new Set(names).size !== names.length) { err.textContent = tr("Variable names must be unique."); return false; }
      const { errors } = evaluateVariables(rows);
      if (errors.size) { err.textContent = `Fix the errors first: ${[...errors].map(([k, m]) => `${k}: ${m}`).join('; ')}`; return false; }
    },
  });
  if (v === 'ok' && !signal.aborted) {
    const renamed = new Map<string, string | number>();
    for (const r of rows) {
      const was = originalNames.get(r.id);
      if (was !== undefined && was !== r.name) renamed.set(was, r.name);
    }
    // A deleted variable's dimensions and feature values keep its value instead
    // of failing on an unknown name (unless a variable of that name remains).
    const before = evaluateVariables(doc.variables).values;
    for (const [id, was] of originalNames) {
      const value = before.get(was);
      if (rows.some((r) => r.id === id || r.name === was) || value === undefined) continue;
      renamed.set(was, value);
    }
    app.store.change(tr("Edit equations"), (d) => {
      d.variables = [];
      if (renamed.size) mapExpressions(d, (src) => renameReferences(src, renamed));
      d.variables = rows;
    });
    app.sketchEditor?.resolve();
  }
}

// ---------- material ----------


export async function materialDialog(app: App) {
  const signal = app.documentSignal;
  const cur = app.store.doc.material;
  const preset = cur && MATERIALS.find((m) => m.name === cur.name && m.density === cur.density);
  const select = h('select', { class: 'input', 'aria-label': tr("Material") }) as HTMLSelectElement;
  select.append(h('option', { value: '' }, tr("Not specified")));
  for (const m of MATERIALS) {
    const o = h('option', { value: m.name }, `${m.name}  (${m.density} kg/m³)`) as HTMLOptionElement;
    if (preset === m) o.selected = true;
    select.append(o);
  }
  select.append(h('option', { value: '__custom' }, tr("Custom...")));
  const customName = h('input', { class: 'input', value: cur && !preset ? cur.name : tr("Custom material"), 'aria-label': tr("Custom material name") }) as HTMLInputElement;
  const customDensity = h('input', { class: 'input', type: 'number', min: '0', step: 'any', value: String(cur?.density ?? 1000), 'aria-label': tr("Density in kg per cubic metre") }) as HTMLInputElement;
  const custom = h('div', { class: 'grid-form' }, h('label', {}, tr("Name")), customName, h('label', {}, 'Density (kg/m³)'), customDensity);
  if (cur && !preset) select.value = '__custom';
  const error = h('div', { id: nextDomId('density-error'), class: 'field-label', role: 'alert', style: { color: 'var(--danger)' } });
  customDensity.setAttribute('aria-describedby', error.id);
  const validate = () => {
    const density = Number(customDensity.value);
    const valid = select.value !== '__custom' || (Number.isFinite(density) && density > 0);
    error.textContent = valid ? '' : tr("Enter a finite, positive density.");
    if (valid) customDensity.removeAttribute('aria-invalid');
    else customDensity.setAttribute('aria-invalid', 'true');
    return valid;
  };
  customDensity.addEventListener('input', () => { if (error.textContent) validate(); });
  const sync = () => {
    custom.hidden = select.value !== '__custom';
    if (custom.hidden) validate();
  };
  select.addEventListener('change', sync);
  sync();
  const v = await showDialog({
    title: tr("Material"), signal,
    body: [h('p', {}, tr("The material sets the density used for mass properties.")), select, custom, error],
    buttons: [{ label: tr("Cancel"), value: 'cancel' }, { label: tr("Apply"), value: 'ok', primary: true }],
    onAction: (action) => {
      if (action === 'ok' && !validate()) { customDensity.focus(); return false; }
    },
  });
  if (v !== 'ok' || signal.aborted) return;
  let m: MaterialRef | null = null;
  if (select.value === '__custom') {
    const d = Number(customDensity.value);
    m = { name: customName.value.trim() || tr("Custom material"), density: d };
  } else if (select.value) m = MATERIALS.find((x) => x.name === select.value) ?? null;
  app.store.change(tr("Edit material"), (doc) => { doc.material = m; });
}

// ---------- part properties ----------

export async function propertiesDialog(app: App) {
  const signal = app.documentSignal;
  const doc = app.store.doc;
  const name = h('input', { class: 'input', value: doc.name, 'aria-label': tr("Part name") }) as HTMLInputElement;
  const units = h('select', { class: 'input', 'aria-label': tr("Unit system") }) as HTMLSelectElement;
  for (const u of Object.values(UNIT_SYSTEMS)) {
    const o = h('option', { value: u.id }, u.label) as HTMLOptionElement;
    if (u.id === doc.units) o.selected = true;
    units.append(o);
  }
  const decimals = h('input', { class: 'input', type: 'number', min: '0', max: '6', value: String(doc.decimals), 'aria-label': tr("Decimal places") }) as HTMLInputElement;
  const v = await showDialog({
    title: tr("Part Properties"), signal,
    body: [h('div', { class: 'grid-form' }, h('label', {}, tr("Name")), name, h('label', {}, tr("Units")), units, h('label', {}, tr("Decimal places")), decimals),
      h('p', { class: 'field-label' }, tr("Changing units only changes how values are shown. The geometry keeps its size."))],
    buttons: [{ label: tr("Cancel"), value: 'cancel' }, { label: tr("OK"), value: 'ok', primary: true }],
  });
  if (v !== 'ok' || signal.aborted) return;
  let unlinked: string[] = [];
  app.store.change(tr("Part properties"), (d) => {
    d.name = name.value.trim() || d.name;
    // Expressions are written in the part's units: they are converted so the geometry keeps its size.
    unlinked = changeUnits(d, units.value as UnitSystem);
    d.decimals = Math.max(0, Math.min(6, Math.round(Number(decimals.value) || 0)));
  });
  if (unlinked.length) toast({ kind: 'warning', title: tr("Some equations were replaced by their values"), message: `These could not be converted to the new units and keep their size as plain numbers: ${unlinked.join(', ')}.`, timeout: 9000 });
  app.sketchEditor?.render();
}

// ---------- mass properties ----------

export async function massPropertiesDialog(app: App) {
  let replaced = false;
  const off = app.store.on((reason) => { if (reason === 'load') replaced = true; });
  let mp: MassProperties | null = null;
  try {
    for (;;) {
      await app.whenBuilt();
      if (replaced) return;
      if (!app.bbox) { toast({ kind: 'warning', message: tr("There is no solid body yet.") }); return; }
      const version = app.buildVersion;
      mp = await app.kernel.massProperties().catch((e) => {
        if (!replaced) toast({ kind: 'error', message: (e as Error).message });
        return null;
      });
      if (!mp) return;
      // An edit can arrive while the kernel is calculating. Recalculate for
      // its rebuilt body; never report the old body against a new document.
      await app.whenBuilt();
      if (replaced) return;
      if (version === app.buildVersion) break;
    }
  } finally {
    off();
  }
  const doc = app.store.doc;
  const u = UNIT_SYSTEMS[doc.units];
  const L = u.length;
  const s = u.scale;
  const dec = Math.max(2, doc.decimals);
  const fmt = (v: number, d = dec) => formatNumber(v, d);
  const isAssembly = doc.kind === 'assembly';
  const comps = isAssembly
    ? await app.kernel.componentMassProperties().catch((e) => {
      if (!replaced) toast({ kind: 'error', message: (e as Error).message });
      return [];
    })
    : [];
  const densityOf = (density: number | undefined) => density ?? 1000;
  const componentMass = (volume: number, density: number) => (volume * 1e-9 * density) / u.massScale;
  const compsWithMass = comps.map((c) => {
    const component = doc.components?.find((x) => x.id === c.id);
    const density = densityOf(component?.part.material?.density);
    return { ...c, component, density, mass: componentMass(c.volume, density) };
  });
  const totalMass = isAssembly
    ? compsWithMass.reduce((sum, c) => sum + c.mass, 0)
    : componentMass(mp.volume, densityOf(doc.material?.density));
  // With mixed materials the geometric centroid is not the centre of mass.
  const weighted = compsWithMass.reduce((sum, c) => sum + c.volume * c.density, 0);
  const center = isAssembly && weighted > 0
    ? compsWithMass
      .reduce<[number, number, number]>((sum, c) => [
        sum[0] + c.center[0] * c.volume * c.density,
        sum[1] + c.center[1] * c.volume * c.density,
        sum[2] + c.center[2] * c.volume * c.density,
      ], [0, 0, 0])
      .map((v) => v / weighted)
    : mp.center;
  const density = doc.material?.density ?? 1000;
  // Inertia per unit density (mm^5) to mass units * length^2.
  const inertiaScale = (density * 1e-9) / u.massScale / (s * s);
  const tensor = mp.inertia.map((x) => x * inertiaScale);
  const principal = mp.principal.moments.map((x) => x * inertiaScale);
  const rows: [string, string][] = isAssembly
    ? [
      [tr("Components"), String(compsWithMass.length)],
      [tr("Mass"), `${fmt(totalMass)} ${u.mass}`],
      [tr("Volume"), `${fmt(mp.volume / s ** 3)} ${L}³`],
      [tr("Surface area"), `${fmt(mp.area / s ** 2)} ${L}²`],
      [tr("Center of mass"), center.map((c) => fmt(c / s)).join(', ') + ` ${L}`],
    ]
    : [
      [tr("Material"), doc.material ? `${doc.material.name} (${density} kg/m³)` : `Not specified (using ${density} kg/m³)`],
      [tr("Mass"), `${fmt(totalMass)} ${u.mass}`],
      [tr("Volume"), `${fmt(mp.volume / s ** 3)} ${L}³`],
      [tr("Surface area"), `${fmt(mp.area / s ** 2)} ${L}²`],
      [tr("Center of mass"), center.map((c) => fmt(c / s)).join(', ') + ` ${L}`],
    ];
  const t = (i: number) => fmt(tensor[i], 3);
  const componentText = compsWithMass.map((c) => {
    const config = c.component?.configuration ? c.component.part.configurations?.find((cfg) => cfg.id === c.component?.configuration)?.name : null;
    const material = c.component?.part.material?.name ?? tr("Not specified");
    return `${c.component?.name ?? c.id} (${config ?? tr("Base")}, ${material}): ${fmt(c.mass)} ${u.mass}`;
  });
  const text = (isAssembly
    ? [
      `Mass properties of ${doc.name}`,
      ...rows.map(([k, v]) => `${k}: ${v}`),
      tr("Visible components:"),
      ...componentText,
    ]
    : [
      `Mass properties of ${doc.name}`,
      ...rows.map(([k, v]) => `${k}: ${v}`),
      `Moments of inertia about the center of mass (${u.mass}·${L}²):`,
      `Ixx ${t(0)}  Ixy ${t(1)}  Ixz ${t(2)}`,
      `Iyx ${t(3)}  Iyy ${t(4)}  Iyz ${t(5)}`,
      `Izx ${t(6)}  Izy ${t(7)}  Izz ${t(8)}`,
      `Principal moments: ${principal.map((x) => fmt(x, 3)).join(', ')}`,
    ]).join('\n');
  const copy = h('button', { class: 'btn small', type: 'button' }, icon('copy', 14), tr("Copy"));
  const copyError = h('div', { class: 'field-label', role: 'alert', hidden: true, style: { color: 'var(--danger)' } },
    tr("Could not copy to the clipboard. Try again, or select and copy the report text manually."));
  copy.addEventListener('click', async () => {
    copy.disabled = true;
    copyError.hidden = true;
    try {
      if (!navigator.clipboard?.writeText) throw new Error(tr("Clipboard unavailable"));
      await navigator.clipboard.writeText(text);
      toast({ message: tr("Copied to the clipboard"), timeout: 1800 });
    } catch {
      copyError.hidden = false;
    } finally {
      copy.disabled = false;
    }
  });
  let stopWatching = () => {};
  await showDialog({
    title: tr("Mass Properties"),
    onReady: (close) => { stopWatching = app.store.on((reason) => { if (reason !== 'saved') close(null); }); },
    wide: true,
    body: [
      h('table', { class: 'table' }, h('tbody', {}, rows.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', { class: 'num' }, v))))),
      ...(isAssembly ? [
        h('div', { class: 'field-label' }, tr("Visible components only; quantities include each occurrence's configuration.")),
        compsWithMass.length
          ? h('table', { class: 'table' },
            h('thead', {}, h('tr', {},
              h('th', {}, tr("Component")), h('th', {}, tr("Configuration")), h('th', {}, tr("Material")),
              h('th', { class: 'num' }, tr("Volume")), h('th', { class: 'num' }, tr("Mass")))),
            h('tbody', {}, compsWithMass.map((c) => {
              const config = c.component?.configuration ? c.component.part.configurations?.find((cfg) => cfg.id === c.component?.configuration)?.name : null;
              return h('tr', {},
                h('td', {}, c.component?.name ?? c.id),
                h('td', {}, config ?? tr("Base")),
                h('td', {}, `${c.component?.part.material?.name ?? tr("Not specified")} · ${c.density} kg/m³`),
                h('td', { class: 'num' }, `${fmt(c.volume / s ** 3)} ${L}³`),
                h('td', { class: 'num' }, `${fmt(c.mass)} ${u.mass}`));
            })))
          : h('p', { class: 'field-label' }, tr("No visible solid components.")),
      ] : [
        h('div', { class: 'field-label' }, `Moments of inertia about the center of mass, aligned with the part axes (${u.mass}·${L}²)`),
        h('table', { class: 'table' }, h('tbody', {},
          [0, 1, 2].map((r) => h('tr', {}, [0, 1, 2].map((c) => h('td', { class: 'num' }, `I${'xyz'[r]}${'xyz'[c]} = ${t(r * 3 + c)}`)))))),
        h('div', { class: 'field-label' }, `Principal moments: ${principal.map((x) => fmt(x, 3)).join(', ')}`),
      ]),
      copy, copyError,
    ],
    buttons: [{ label: tr("Close"), value: 'ok', primary: true }],
  }).finally(() => stopWatching());
}

// ---------- shortcuts ----------

export async function shortcutsDialog(app: App) {
  const grid = h('div', { class: 'shortcut-grid' });
  const add = (label: string, keys: string) => grid.append(h('span', {}, label), h('span', {}, h('span', { class: 'kbd-key' }, keys)));
  grid.append(h('h3', {}, tr("Mouse and touch")));
  add(tr("Rotate view"), tr("Middle drag, right drag or left drag on the model"));
  add(tr("Pan"), tr('Ctrl + middle drag, Shift + right drag'));
  add(tr("Zoom at cursor"), tr("Wheel, Shift + middle drag, pinch"));
  add(tr("Pan and zoom on touch"), tr("Two fingers"));
  add(tr("Context menu"), tr("Right click or long press"));
  grid.append(h('h3', {}, tr("Commands")));
  // Commands with a second shortcut (Redo, Keyboard Shortcuts) are one row.
  const keys = new Map<string, string[]>();
  for (const c of app.commands.all().filter((x) => x.shortcut)) keys.set(c.label, [...(keys.get(c.label) ?? []), formatShortcut(c.shortcut)]);
  for (const [label, k] of [...keys].sort((a, b) => a[0].localeCompare(b[0]))) add(label, k.join(', '));
  grid.append(h('h3', {}, tr("View")));
  add(tr("Rotate 15 degrees"), tr("Arrow keys"));
  add(tr("Rotate 90 degrees"), tr('Shift + Arrow keys'));
  add(tr("Roll"), 'Alt + Left/Right');
  add(tr("Pan"), `${isMac ? '⌘' : 'Ctrl'} + Arrow keys`);
  add(tr("Cancel or clear selection"), tr("Esc"));
  grid.append(h('h3', {}, tr("Keyboard navigation")));
  add(tr("Next or previous area (menu bar, CommandManager, design tree, graphics area, task pane, status bar, notifications)"), tr("F6, Shift + F6"));
  add(tr("Rename the feature in the design tree"), 'F2');
  add(tr("Context menu of the feature in the design tree"), 'Shift + F10');
  await showDialog({ title: tr("Keyboard Shortcuts"), wide: true, body: grid, buttons: [{ label: tr("Close"), value: 'ok', primary: true }] });
}

export async function aboutDialog() {
  // On the desktop the native About (and its menu row) are gone, so the dialog
  // names the installed version itself.
  const desk = desktopAPI();
  const info = desk ? await desk.info().catch(() => null) : null;
  await showDialog({
    title: tr("About Parametric"),
    body: [
      h('p', {}, tr("Parametric is an open-source, browser-based 3D CAD application for feature-based part modeling: constrained sketches, extrudes, revolves, fillets, shells, patterns and more, on the OpenCascade geometry kernel.")),
      ...(info?.version ? [h('p', { class: 'pm-note' }, tr("Version {0}", [info.version]))] : []),
      h('p', {}, tr("This is an early alpha. Please do not rely on it for production designs yet, and keep copies of important parts.")),
      h('p', {}, h('a', { href: REPO_URL, target: '_blank', rel: 'noopener noreferrer' }, tr("Source code on GitHub")), ' · ',
        h('a', { href: './licenses/THIRD_PARTY_NOTICES.txt', target: '_blank', rel: 'noopener' }, tr("Third-party notices"))),
    ],
    buttons: [{ label: tr("Close"), value: 'ok', primary: true }],
  });
}

// ---------- measure ----------

export class MeasurePanel extends PropertyPanel {
  title = tr("Measure");
  icon = 'measure';
  confirm = false;
  private out = h('div', { class: 'sec-body' });
  private box!: SelectionBox;

  constructor(private app: App) {
    super();
  }

  render(): HTMLElement[] {
    const app = this.app;
    this.box = new SelectionBox(this, tr("Entities"), { face: true, edge: true, vertex: true, plane: true }, (it) => this.convert(it), (items) => {
      if (items.length > 2) this.box.setItems(items.slice(-2));
      void this.measure();
    }, { placeholder: tr("Select one or two faces, edges, vertices or planes"), icon: 'measure' });
    const pre = app.selection.items.map((it) => this.convert(it)).filter((x): x is SelBoxItem => !!x).slice(0, 2);
    if (pre.length) { this.box.setItems(pre); void this.measure(); }
    return [section(tr("Selections"), [this.box.el]), h('section', { class: 'pm-section' }, this.out)];
  }

  private convert(it: SelItem): SelBoxItem | null {
    const app = this.app;
    switch (it.kind) {
      case 'face': return { item: it, data: it, label: `Face <${it.index + 1}> (${app.faces[it.index]?.type})` };
      case 'edge': return { item: it, data: it, label: `Edge <${it.index + 1}> (${app.edges[it.index]?.type})` };
      case 'vertex': {
        // Picking toggles by label: each vertex needs its own, or a second vertex would remove the first.
        const u = UNIT_SYSTEMS[app.store.doc.units];
        return { item: it, data: it, label: `Vertex (${it.p.map((c) => formatNumber(c / u.scale, app.store.doc.decimals)).join(', ')})` };
      }
      case 'plane': return { item: it, data: it, label: it.ref.kind === 'base' ? `${it.ref.plane[0].toUpperCase()}${it.ref.plane.slice(1)} Plane` : app.store.feature(it.ref.id)?.name ?? tr("Plane") };
      default: return null;
    }
  }

  /** The part changed under the panel (e.g. Redo): keep what still exists and measure it again. */
  onBuild() {
    if (!this.box) return;
    const items = this.box.items
      .map((b) => remapItem(b.data as SelItem, this.app.faces, this.app.edges))
      .map((it) => (it ? this.convert(it) : null))
      .filter((x): x is SelBoxItem => !!x);
    this.box.setItems(items);
    void this.measure();
  }

  private seq = 0;

  private async measure() {
    const app = this.app;
    const seq = ++this.seq;
    const u = UNIT_SYSTEMS[app.store.doc.units];
    const dec = Math.max(2, app.store.doc.decimals);
    const L = (v: number) => `${formatNumber(v / u.scale, dec)} ${u.length}`;
    const A = (v: number) => `${formatNumber(v / u.scale ** 2, dec)} ${u.length}²`;
    const items = this.box.items.map((i) => i.data as SelItem);
    const lines: [string, string][] = [];
    const normalOf = (it: SelItem): Vec3 | null => {
      if (it.kind === 'face') return app.faces[it.index]?.normal ?? null;
      if (it.kind === 'plane') return app.frameOfPlane(it.ref)?.n ?? null;
      return null;
    };
    const dirOf = (it: SelItem): Vec3 | null => (it.kind === 'edge' ? app.edges[it.index]?.dir ?? null : null);
    for (const it of items) {
      if (it.kind === 'edge') {
        const e = app.edges[it.index];
        if (!e) continue;
        lines.push([tr("Edge length"), L(e.length)]);
        if (e.radius) lines.push([tr("Radius"), L(e.radius)], [tr("Diameter"), L(e.radius * 2)]);
        if (e.center) lines.push([tr("Center"), e.center.map((c) => formatNumber(c / u.scale, dec)).join(', ')]);
      } else if (it.kind === 'face') {
        const f = app.faces[it.index];
        if (!f) continue;
        lines.push([tr("Face area"), A(f.area)]);
        if (f.radius) lines.push([tr("Radius"), L(f.radius)], [tr("Diameter"), L(f.radius * 2)]);
      } else if (it.kind === 'vertex') {
        lines.push(['X, Y, Z', it.p.map((c) => formatNumber(c / u.scale, dec)).join(', ')]);
      }
    }
    if (items.length === 2) {
      const [a, b] = items;
      const na = normalOf(a), nb = normalOf(b);
      const da = dirOf(a), db = dirOf(b);
      const va = na ?? da, vb = nb ?? db;
      if (va && vb) {
        const c = Math.min(1, Math.abs(dot(normalize(va), normalize(vb))));
        // Between an edge and a face or plane, the angle is to the surface, not to its normal.
        const mixed = !na !== !nb;
        const ang = ((mixed ? Math.asin(c) : Math.acos(c)) * 180) / Math.PI;
        lines.push([tr("Angle"), `${formatNumber(ang, 2)}°`]);
      }
      const target = (it: SelItem): MeasureTarget | null => (it.kind === 'face' ? { kind: 'face', index: it.index } : it.kind === 'edge' ? { kind: 'edge', index: it.index } : it.kind === 'vertex' ? { kind: 'vertex', p: it.p } : null);
      const ta = target(a), tb = target(b);
      if (a.kind === 'plane' || b.kind === 'plane') {
        // No leader: the previous pair's would otherwise stay drawn.
        this.showLeader(null, null);
        const pl = a.kind === 'plane' ? a : b;
        const other = a.kind === 'plane' ? b : a;
        const fr = pl.kind === 'plane' ? app.frameOfPlane(pl.ref) : null;
        // One point stands for the whole entity only when it is parallel to the
        // plane; a tilted face, plane or edge is at no single distance from it.
        const cos = (v: Vec3 | null | undefined) => (fr && v ? Math.abs(dot(normalize(v), fr.n)) : NaN);
        const alongNormal = (v: Vec3 | null | undefined) => cos(v) > 1 - 1e-6;
        const e = other.kind === 'edge' ? app.edges[other.index] : null;
        const f = other.kind === 'face' ? app.faces[other.index] : null;
        const op = other.kind === 'plane' ? app.frameOfPlane(other.ref) : null;
        const p = other.kind === 'vertex' ? other.p
          : f ? (alongNormal(f.normal) ? f.center : null)
          : e ? (cos(e.dir) < 1e-6 || alongNormal(e.axis) ? e.mid : null)
          : op && alongNormal(op.n) ? op.o : null;
        if (fr && p) lines.push([tr("Normal distance"), L(Math.abs(dot(sub(p, fr.o), fr.n)))]);
      } else if (ta && tb) {
        try {
          const r = await app.kernel.measure(ta, tb);
          // The selection changed while the kernel measured: a newer result is shown.
          if (seq !== this.seq) return;
          lines.push([tr("Distance"), L(r.distance)]);
          const d = sub(r.p2, r.p1);
          lines.push([tr("dX, dY, dZ"), d.map((x) => formatNumber(Math.abs(x) / u.scale, dec)).join(', ')]);
          this.showLeader(r.p1, r.p2);
        } catch (e) {
          if (seq !== this.seq) return;
          this.showLeader(null, null);
          lines.push([tr("Distance"), (e as Error).message]);
        }
      }
    } else this.showLeader(null, null);
    this.out.textContent = '';
    if (!lines.length) this.out.append(h('div', { class: 'field-label' }, tr("Select entities to measure.")));
    else this.out.append(h('table', { class: 'table' }, h('tbody', {}, lines.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', { class: 'num' }, v))))));
  }

  private showLeader(a: Vec3 | null, b: Vec3 | null) {
    const r = this.app.renderer;
    if (!a || !b || dist(a, b) < 1e-9) { r.setLines('measure', null); r.setPoints('measure', null); return; }
    r.setLines('measure', { positions: new Float32Array([...a, ...b]), colors: new Uint8Array([240, 130, 30, 255]), width: 2, depth: 'always', order: 20 });
    r.setPoints('measure', { positions: new Float32Array([...a, ...b]), colors: new Uint8Array([240, 130, 30, 255, 240, 130, 30, 255]), sizeStyle: new Float32Array([7, 1, 7, 1]), depth: 'always', order: 20 });
  }

  ok() { return true; }

  dispose() {
    // A measurement still running must not draw its leader after the panel closed.
    this.seq++;
    this.showLeader(null, null);
  }
}

/** Tools store physical numeric lengths, so context changes only replace their fields. */
abstract class NumericToolPanel extends PropertyPanel {
  private units: UnitSystem;
  private variables: Variable[];

  constructor(protected app: App) {
    super();
    this.units = app.store.doc.units;
    this.variables = structuredClone(app.store.doc.variables);
  }

  syncExpressions(): string[] | null {
    const units = this.app.store.doc.units, variables = this.variables;
    this.variables = structuredClone(this.app.store.doc.variables);
    if (units === this.units && !variableReferenceChanges(variables, this.variables).size) return null;
    const previous = this.units;
    this.units = units;
    // Settle pending input with its old units and names before the app remounts the panel.
    // Pass the evaluated number so callbacks cannot reinterpret an expression in the new units.
    const values = evaluateVariables(variables).values;
    settleNumberFields(this.el, { units: previous, decimals: this.app.store.doc.decimals, variables: () => values }, (_value, num) => num);
    return [];
  }
}

// ---------- section view ----------

export class SectionPanel extends NumericToolPanel {
  title = tr("Section View");
  icon = 'sectionView';
  private normal: Vec3 = [0, 0, 1];
  private offset = 0;
  private flip = false;
  private base: 'front' | 'top' | 'right' | 'custom' = 'front';
  /** The plane the panel started from (the active section or a selected plane or face). */
  private custom: { normal: Vec3; offset: number; label: string } | null = null;
  private originalSection: App['renderer']['section'];

  constructor(app: App) {
    super(app);
    this.originalSection = app.renderer.section;
    if (app.renderer.section) this.custom = { ...app.renderer.section, label: tr("Current") };
    else {
      const ref = app.selectedPlaneRef();
      const fr = ref ? app.frameOfPlane(ref) : null;
      if (fr) this.custom = { normal: fr.n, offset: dot(fr.o, fr.n), label: tr("Selected") };
      else if (app.bbox) this.offset = (app.bbox.min[2] + app.bbox.max[2]) / 2;
    }
    if (this.custom) {
      this.normal = this.custom.normal;
      this.offset = this.custom.offset;
      // A plane parallel to a base plane is that base plane at an offset.
      const k = (['front', 'top', 'right'] as const).find((b) => BASE_FRAMES[b].n.every((v, i) => Math.abs(v - this.custom!.normal[i]) < 1e-9));
      if (k) { this.base = k; this.custom = null; } else this.base = 'custom';
    }
  }

  private apply() {
    const n: Vec3 = this.flip ? [-this.normal[0], -this.normal[1], -this.normal[2]] : this.normal;
    this.app.renderer.section = { normal: n, offset: this.flip ? -this.offset : this.offset };
    this.app.renderer.requestRender();
  }

  render(): HTMLElement[] {
    // Mount after the previous panel cancels, so its cleanup cannot clear this plane.
    this.apply();
    const app = this.app;
    const offset = numberField({ label: tr("Offset"), icon: 'ruler', value: this.offset, kind: 'length', ctx: app.unitContext(), onChange: (v) => { this.offset = app.store.evalParam(v, 'length'); this.apply(); }, onLive: (v) => { this.offset = v; this.apply(); } });
    const custom = this.custom;
    const plane = segmented(tr("Section plane"), this.base, [
      { value: 'front' as const, label: tr("Front") }, { value: 'top' as const, label: tr("Top") }, { value: 'right' as const, label: tr("Right") },
      ...(custom ? [{ value: 'custom' as const, label: custom.label }] : []),
    ], (v) => {
      this.base = v;
      if (v === 'custom') {
        if (custom) { this.normal = custom.normal; this.offset = custom.offset; }
        this.apply();
        app.refreshPanel();
        return;
      }
      this.normal = BASE_FRAMES[v].n;
      const b = app.bbox;
      const axis = v === 'front' ? 2 : v === 'top' ? 1 : 0;
      this.offset = b ? (b.min[axis] + b.max[axis]) / 2 : 0;
      this.apply();
      app.refreshPanel();
    });
    return [section(tr("Section Plane"), [
      plane,
      offset,
      checkbox(tr("Flip side"), this.flip, (v) => { this.flip = v; this.apply(); }),
      h('p', { class: 'field-label' }, tr("Select a plane or planar face before starting to cut along it. Press OK to keep the section active; run Section View again to turn it off.")),
    ])];
  }

  ok() { return true; }

  cancel() {
    // Detaching a focused field can fire change before it leaves the document.
    retireNumberFields(this.el);
    this.app.renderer.section = this.originalSection;
    this.app.renderer.requestRender();
  }
}

// ---------- sketch tools with panels ----------

export class OffsetPanel extends NumericToolPanel {
  title = tr("Offset Entities");
  icon = 'offset';
  private distance: number;
  private reverse = false;

  constructor(app: App) {
    super(app);
    this.distance = app.typicalSize() / 5;
    this.helpText = tr("Select a chain of sketch curves before starting, then set the distance.");
  }

  render(): HTMLElement[] {
    const ids = this.app.sketchEditor?.selectedIds() ?? [];
    return [section(tr("Parameters"), [
      numberField({ label: tr("Offset distance"), icon: 'ruler', value: this.distance, kind: 'length', ctx: this.app.unitContext(), min: 1e-6, onChange: (v) => { this.distance = this.app.store.evalParam(v, 'length'); } }),
      checkbox(tr("Reverse (inward)"), this.reverse, (v) => { this.reverse = v; }),
      h('div', { class: 'field-label' }, `${ids.length} entities selected`),
    ])];
  }

  ok() {
    const ed = this.app.sketchEditor;
    if (!ed) return true;
    const ids = ed.selectedIds();
    if (!ids.length) { this.setMessage('error', tr("Select sketch curves to offset first.")); return false; }
    let created: string[] = [];
    ed.edit(tr("Offset entities"), (sk, newId) => { created = offsetCurves(sk, ids, this.reverse ? -this.distance : this.distance, newId); });
    if (!created.length) toast({ kind: 'warning', message: tr("Nothing could be offset with that distance.") });
    return true;
  }
}

export function mirrorSketchEntities(app: App) {
  const ed = app.sketchEditor;
  if (!ed) return;
  const ids = ed.selectedIds();
  const sk = ed.sketch;
  // The mirror line is the selected centerline, or the last selected line.
  const pick = pickMirrorAxis(sk, ids);
  if (pick && 'error' in pick) { toast({ kind: 'warning', message: pick.error }); return; }
  const axis = pick?.axis;
  if (!axis || ids.length < 2) { toast({ kind: 'warning', message: tr("Select the entities to mirror and a line (ideally a centerline) to mirror about.") }); return; }
  if (!mirrorAxisDirection(new SketchIndex(sk.entities), axis)) { toast({ kind: 'warning', message: tr("Choose a mirror axis with distinct endpoints.") }); return; }
  ed.edit(tr("Mirror entities"), (s2, newId) => { mirrorEntities(s2, ids.filter((x) => x !== axis), axis, newId); });
}

/**
 * Convert Entities: projects the selected model edges, faces and vertices into
 * the sketch, linked to the model. With nothing selected, pick them one by one.
 */
export function convertEntities(app: App) {
  const ed = app.sketchEditor;
  if (!ed) return;
  if (ed.tool?.id === 'convertEntities') { ed.setTool(null); return; }
  const items = app.selection.items.filter((it) => it.kind === 'edge' || it.kind === 'face' || it.kind === 'vertex');
  if (!items.length) { ed.setTool(convertTool(ed)); return; }
  projectModelItems(ed, items);
  app.selection.clear();
}

export function dimensionValueText(app: App, d: SkDimension): string {
  const u = UNIT_SYSTEMS[app.store.doc.units];
  return d.type === 'angle' ? `${d.value}°` : typeof d.value === 'string' ? d.value : `${formatNumber(d.value / u.scale, app.store.doc.decimals)} ${u.length}`;
}
