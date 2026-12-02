// FeatureManager design tree: part, material, default planes, origin and the
// feature history with absorbed sketches, error badges, rename, context
// menus, keyboard navigation and a draggable rollback bar.

import { isAssembly } from '../model/document';
import type { Feature, Id } from '../model/types';
import { consumedSketches, featureIcon } from '../model/features';
import { BASE_PLANE_NAMES } from '../model/planes';
import { UNIT_SYSTEMS } from '../model/units';
import type { BasePlane } from '../model/types';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import type { App } from './app';
import type { SelItem } from './selection';
import type { ViewName } from '../render/camera';
import { tr } from '../i18n';

const MATE_LABELS = {
  coincident: tr('Coincident'),
  distance: tr('Distance'),
  angle: tr('Angle'),
  parallel: tr('Parallel'),
  perpendicular: tr('Perpendicular'),
  flush: tr('Flush'),
} as const;

const JOINT_LABELS = {
  rigid: tr('Rigid'),
  revolute: tr('Revolute'),
  prismatic: tr('Slider'),
  cylindrical: tr('Cylindrical'),
  planar: tr('Planar'),
  ball: tr('Ball'),
  pinSlot: tr('Pin-Slot'),
} as const;

interface Row {
  key: string;
  item: SelItem | null;
  label: string;
  icon: string;
  depth: number;
  feature?: Feature;
  children?: boolean;
  expanded?: boolean;
  muted?: string;
  action?: () => void;
  /** Group header, or a read-only line such as a unit or a body. */
  role?: 'section' | 'info' | 'body' | 'feature' | 'sketch' | 'view' | 'ref';
  /** Row visibility toggle: shown only where hiding means something. */
  eye?: { on: boolean; toggle: () => void };
}

export class FeatureTree {
  el: HTMLElement;
  private list: HTMLElement;
  private filter = '';
  private expanded = new Set<Id>();
  /** Section headers keep their own open/closed state, separate from features. */
  private sections = new Map<string, boolean>();
  private focusKey: string | null = null;
  private renaming: Id | null = null;
  private renameEl: HTMLInputElement | null = null;
  private rendering = false;
  private draggingBar = false;

  constructor(private app: App, flyout = false) {
    const filterInput = h('input', { type: 'search', placeholder: tr("Filter"), 'aria-label': tr("Filter the design tree") }) as HTMLInputElement;
    filterInput.addEventListener('input', () => { this.filter = filterInput.value.trim().toLowerCase(); this.render(); });
    this.list = h('div', { class: 'tree', role: 'tree', 'aria-label': tr("Design tree"), 'aria-multiselectable': 'true' });
    this.list.addEventListener('keydown', (e) => this.onKey(e));
    if (flyout) this.list.setAttribute('aria-label', tr('Design tree (flyout)'));
    this.el = flyout ? h('div', {}, this.list) : h('div', {}, h('div', { class: 'tree-filter' }, icon('search', 14), filterInput), this.list);
  }

  /** Section headers start opened; the user's choice wins afterwards. */
  private open(key: string): boolean {
    return this.sections.get(key) ?? true;
  }

  private section(key: string, label: string, icon: string, count?: number): Row {
    return {
      key,
      item: null,
      label: count == null ? label : `${label} (${count})`,
      icon,
      depth: 1,
      children: true,
      expanded: !!this.filter || this.open(key),
      role: 'section',
    };
  }

  private featureRow(f: Feature, depth: number, role: 'feature' | 'sketch', kids = 0): Row {
    const doc = this.app.store.doc;
    const consumed = doc.features.some((x) => consumedSketches(x).includes(f.id));
    const on = f.hidden === true ? false : f.hidden === false ? true : !(f.type === 'sketch' && consumed);
    return {
      key: f.id,
      item: { kind: 'feature', id: f.id },
      label: f.name,
      icon: featureIcon(f),
      depth,
      feature: f,
      role,
      children: kids > 0,
      expanded: this.expanded.has(f.id) || !!this.filter,
      eye: { on, toggle: () => this.app.toggleHidden([f.id]) },
    };
  }

  /** Keeps matches and their ancestor rows; the part row is always kept. */
  private filtered(rows: Row[]): Row[] {
    if (!this.filter) return rows;
    const kept = new Set<number>();
    rows.forEach((r, i) => {
      if (`${r.label} ${r.muted ?? ''}`.toLowerCase().includes(this.filter)) kept.add(i);
    });
    for (const i of kept) {
      let depth = rows[i].depth;
      for (let j = i - 1; j >= 0 && depth > 0; j--) {
        if (rows[j].depth < depth) { kept.add(j); depth = rows[j].depth; }
      }
    }
    return rows.filter((_, i) => kept.has(i));
  }

  private rows(): Row[] {
    const app = this.app;
    const doc = app.store.doc;
    const rows: Row[] = [];
    const unit = UNIT_SYSTEMS[doc.units];
    rows.push({ key: 'part', item: null, label: doc.name, icon: 'part', depth: 0 });
    if (isAssembly(doc)) {
      for (const c of doc.components ?? []) {
        const configuration = c.configuration ? c.part.configurations?.find((cfg) => cfg.id === c.configuration) : null;
        rows.push({
          key: c.id,
          item: { kind: 'component', id: c.id },
          label: c.name,
          muted: `${configuration ? ` · ${configuration.name}` : ''}${c.fixed ? ` · ${tr("Fixed")}` : ''}${c.visible ? ` (${c.part.name})` : ` (${c.part.name}) · ${tr("Hidden")}`}`,
          icon: 'part',
          depth: 1,
        });
      }
      for (const mate of doc.mates ?? []) {
        rows.push({
          key: mate.id,
          item: { kind: 'assemblyMate', id: mate.id },
          label: mate.name,
          muted: ` · ${MATE_LABELS[mate.type]} · ${doc.components?.find((c) => c.id === mate.a)?.name ?? mate.a} ↔ ${doc.components?.find((c) => c.id === mate.b)?.name ?? mate.b}`,
          icon: 'relation',
          depth: 1,
        });
      }
      for (const joint of doc.joints ?? []) {
        rows.push({
          key: joint.id,
          item: { kind: 'assemblyJoint', id: joint.id },
          label: joint.name,
          muted: ` · ${JOINT_LABELS[joint.type]} · ${doc.components?.find((c) => c.id === joint.component)?.name ?? joint.component}`,
          icon: joint.type === 'revolute' ? 'revolve' : 'linearPattern',
          depth: 1,
        });
      }
      rows.push({ key: 'origin', item: { kind: 'origin' }, label: tr("Origin"), icon: 'origin', depth: 1 });
      return this.filtered(rows);
    }

    // 文档设置：单位、精度、参数、材料和设计属性。
    rows.push(this.section('sec:settings', tr('Document Settings'), 'settings'));
    if (this.filter || this.open('sec:settings')) {
      const zeros = (n: number) => `0.${'0'.repeat(Math.max(0, n))}`;
      rows.push({
        key: 'info:units', item: null, label: tr('Units'), icon: 'ruler', depth: 2, role: 'info',
        muted: `: ${unit.length}`, action: () => app.commands.run('properties'),
      });
      rows.push({
        key: 'info:precision', item: null, label: tr('Precision'), icon: 'smartDimension', depth: 2, role: 'info',
        muted: `: ${zeros(doc.decimals)} ${unit.length}, 0.0°`, action: () => app.commands.run('properties'),
      });
      rows.push({
        key: 'info:parameters', item: null, label: `${tr('Parameters')} (${doc.variables.length})`, icon: 'equations', depth: 2, role: 'info',
        action: () => app.commands.run('parameters'),
      });
      const activeConfig = doc.configurations?.find((c) => c.id === doc.activeConfiguration);
      if (doc.configurations?.length || doc.activeConfiguration) {
        rows.push({
          key: 'info:configurations', item: null, label: `${tr('Configurations')} (${doc.configurations?.length ?? 0})`, icon: 'files', depth: 2, role: 'info',
          muted: `: ${activeConfig?.name ?? tr('Base')}`, action: () => app.commands.run('configurations'),
        });
      }
      rows.push({
        key: 'info:material', item: null, label: tr('Material'), icon: 'material', depth: 2, role: 'info',
        muted: doc.material ? `: ${doc.material.name}` : `:${tr(' <not specified>')}`,
        action: () => app.commands.run('material'),
      });
      rows.push({
        key: 'info:properties', item: null, label: tr('Design Properties'), icon: 'file', depth: 2, role: 'info',
        action: () => app.commands.run('properties'),
      });
    }

    // 命名视图：点击即用相机对正。
    rows.push(this.section('sec:views', tr('Named Views'), 'camera'));
    if (this.filter || this.open('sec:views')) {
      const views: [ViewName, string, string][] = [
        ['top', tr('Top'), 'viewTop'],
        ['front', tr('Front'), 'viewFront'],
        ['right', tr('Right'), 'viewRight'],
        ['trimetric', tr('Home'), 'viewIso'],
      ];
      for (const [name, label, icon] of views) {
        rows.push({ key: `view:${name}`, item: null, label, icon, depth: 2, role: 'view', action: () => app.viewport.setView(name) });
      }
    }

    // 原点：原点、三根轴和三个基准面，都可点选。
    rows.push(this.section('sec:origin', tr('Origin'), 'origin'));
    if (this.filter || this.open('sec:origin')) {
      rows.push({
        key: 'ref:origin', item: { kind: 'origin' }, label: 'O', icon: 'origin', depth: 2, role: 'ref',
        eye: { on: app.settings.showOrigin, toggle: () => app.changeSettings({ showOrigin: !app.settings.showOrigin }) },
      });
      for (const axis of ['x', 'y', 'z'] as const) {
        rows.push({ key: `ref:axis:${axis}`, item: { kind: 'axis', axis }, label: axis.toUpperCase(), icon: 'axis', depth: 2, role: 'ref' });
      }
      const planes: [string, BasePlane][] = [['XY', 'top'], ['XZ', 'front'], ['YZ', 'right']];
      for (const [label, k] of planes) {
        rows.push({
          key: `plane:${k}`, item: { kind: 'plane', ref: { kind: 'base', plane: k } }, label, icon: 'plane', depth: 2, role: 'ref',
          muted: ` · ${BASE_PLANE_NAMES[k]}`,
          eye: { on: app.settings.showPlanes, toggle: () => app.changeSettings({ showPlanes: !app.settings.showPlanes }) },
        });
      }
    }

    // 实体与草图按类型分组，特征保持建模顺序。
    const consumedBy = new Map<Id, Id>();
    for (const f of doc.features) for (const s of consumedSketches(f)) if (!consumedBy.has(s)) consumedBy.set(s, f.id);
    const freeSketches = doc.features.filter((f) => f.type === 'sketch' && !consumedBy.has(f.id));
    const solids = doc.features.filter((f) => f.type !== 'sketch');

    rows.push(this.section('sec:bodies', tr('Bodies'), 'part', Math.max(1, app.bodyCount)));
    if (this.filter || this.open('sec:bodies')) {
      for (let i = 0; i < Math.max(1, app.bodyCount); i++) {
        rows.push({ key: `body:${i}`, item: null, label: `${tr('Body')}${i + 1}`, icon: 'part', depth: 2, role: 'body' });
      }
    }

    rows.push(this.section('sec:sketches', tr('Sketches'), 'sketch', freeSketches.length));
    if (this.filter || this.open('sec:sketches')) {
      for (const f of freeSketches) rows.push(this.featureRow(f, 2, 'sketch'));
    }

    rows.push(this.section('sec:features', tr('Features'), 'tree', solids.length));
    if (this.filter || this.open('sec:features')) {
      for (const f of solids) {
        const kids = consumedSketches(f)
          .map((id) => doc.features.find((x) => x.id === id))
          .filter((x): x is Feature => !!x && x.type === 'sketch' && doc.features.indexOf(x) < doc.features.indexOf(f));
        rows.push(this.featureRow(f, 2, 'feature', kids.length));
        if (this.expanded.has(f.id) || this.filter) for (const k of kids) rows.push(this.featureRow(k, 3, 'sketch'));
      }
    }
    return this.filtered(rows);
  }

  render() {
    const app = this.app;
    const doc = app.store.doc;
    const built = app.store.builtCount;
    const rows = this.rows();
    const sel = app.selection;
    // Rows are rebuilt; keyboard focus inside the tree moves to the new rows.
    const active = document.activeElement;
    const hadFocus = !!active && this.list.contains(active);
    const barFocused = hadFocus && active.classList.contains('rollback-bar');
    const tabKey = this.focusKey && rows.some((r) => r.key === this.focusKey) ? this.focusKey : 'part';
    this.rendering = true;
    this.list.textContent = '';
    this.rendering = false;
    let rollbackPlaced = false;
    let featuresEl: HTMLElement | null = null;
    let lastFeatureEl: HTMLElement | null = null;
    const editingId = app.editingFeatureId;
    for (const r of rows) {
      const f = r.feature;
      const index = f ? doc.features.indexOf(f) : -1;
      // Rollback bar sits after the last built top-level feature.
      if (f && r.role === 'feature' && !rollbackPlaced && index >= built) {
        this.list.append(this.rollbackBar());
        rollbackPlaced = true;
      }
      const selected = r.item ? sel.has(r.item) : false;
      const componentId = r.item?.kind === 'component' ? r.item.id : null;
      const status = f ? app.featureStatus(f.id) : componentId ? app.featureStatus(componentId) : null;
      // Only a row that names a feature or component can be the one being edited;
      // comparing two undefined ids used to flag every section and info row.
      const editing = !!editingId && (editingId === f?.id || editingId === componentId);
      const el = h('div', {
        class: `ti${r.role === 'section' ? ' section' : ''}${r.role === 'info' ? ' info' : ''}${r.role === 'body' ? ' body' : ''}${f?.suppressed || status?.suppressed ? ' suppressed' : ''}${f && index >= built ? ' rolled' : ''}${status && !status.ok ? ' error' : ''}${editing ? ' editing' : ''}`,
        role: 'treeitem',
        tabindex: r.key === tabKey ? '0' : '-1',
        'aria-selected': r.item ? String(selected) : null,
        'aria-level': String(r.depth + 1),
        'aria-expanded': r.children ? String(!!r.expanded) : null,
        'data-key': r.key,
        'data-role': r.role ?? null,
        // Explicit name: the eye button would otherwise join the row's name.
        'aria-label': `${r.label}${r.muted ?? ''}`,
        style: { paddingLeft: `${4 + r.depth * 12}px` },
      });
      // Expansion is announced through aria-expanded and done with the arrow keys.
      const twisty = h('span', { class: r.children ? 'twisty' : 'twisty empty', 'aria-hidden': 'true' }, r.children ? icon(r.expanded ? 'chevronDown' : 'chevronRight', 12) : null);
      twisty.addEventListener('click', (e) => { e.stopPropagation(); this.toggle(r.key); });
      el.append(twisty, icon(r.icon, 16));
      if (this.renaming && this.renaming === f?.id) el.append(this.renameInput(f));
      else el.append(h('span', { class: 'label' }, r.label, r.muted ? h('span', { class: 'muted' }, r.muted) : null));
      if (r.eye) {
        const eye = h('button', {
          class: `ti-eye${r.eye.on ? '' : ' off'}`,
          type: 'button',
          title: r.eye.on ? tr('Hide') : tr('Show'),
          'aria-label': r.eye.on ? tr('Hide') : tr('Show'),
        }, icon(r.eye.on ? 'eye' : 'eyeOff', 14));
        eye.addEventListener('click', (e) => {
          e.stopPropagation();
          r.eye!.toggle();
          // Settings-driven eyes (planes, origin) do not change the document,
          // so nothing else would repaint the icon.
          this.render();
        });
        el.append(eye);
      }
      if (status && !status.ok) {
        const b = h('span', { class: 'badge', title: status.error ?? tr("Error") }, icon('error', 14));
        el.append(b);
        el.setAttribute('aria-description', `Error: ${status.error ?? ''}`);
      } else if (f && app.featureWarning(f.id)) {
        el.append(h('span', { class: 'badge warn', title: app.featureWarning(f.id)! }, icon('warning', 14)));
      }
      el.addEventListener('click', (e) => {
        if (r.role === 'section') { this.toggle(r.key); return; }
        this.onClick(r, e);
      });
      el.addEventListener('dblclick', () => this.onDouble(r));
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (r.item && !sel.has(r.item)) sel.set([r.item]);
        if (f) app.openFeatureMenu(f.id, e.clientX, e.clientY);
        else if (componentId) app.openComponentMenu(componentId, e.clientX, e.clientY);
        else if (r.item?.kind === 'assemblyMate') app.openMateMenu(r.item.id, e.clientX, e.clientY);
        else if (r.item?.kind === 'assemblyJoint') app.openJointMenu(r.item.id, e.clientX, e.clientY);
        else if (r.item) app.openReferenceMenu(r.item, e.clientX, e.clientY);
      });
      el.addEventListener('pointerenter', () => { if (r.item) sel.setHover(r.item); });
      el.addEventListener('pointerleave', () => { if (r.item) sel.setHover(null); });
      el.addEventListener('focus', () => { this.focusKey = r.key; });
      this.list.append(el);
      if (r.key === 'sec:features') featuresEl = el;
      if (r.role === 'feature') lastFeatureEl = el;
    }
    // No feature rows to sit before (collapsed section or empty model): the
    // bar still marks the end of the feature list.
    if (!rollbackPlaced && !isAssembly(doc)) {
      const anchor: HTMLElement | null = lastFeatureEl ?? featuresEl;
      if (anchor) anchor.after(this.rollbackBar());
    }
    if (hadFocus) {
      const target = this.renaming && this.renameEl?.isConnected ? this.renameEl
        : barFocused ? this.list.querySelector<HTMLElement>('.rollback-bar')
        : this.list.querySelector<HTMLElement>(`[data-key="${CSS.escape(tabKey)}"]`);
      target?.focus({ preventScroll: true });
    }
  }

  private rollbackBar(): HTMLElement {
    const bar = h('div', { class: 'rollback-bar', role: 'treeitem', tabindex: '-1', 'aria-level': '2', 'aria-label': tr("Rollback bar. Drag up or down, or press Shift with the arrow keys, to roll the model back.") });
    bar.addEventListener('keydown', (e) => {
      if (!e.shiftKey) return;
      if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); this.app.setRollback(this.app.store.builtCount - 1); this.focusBar(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); this.app.setRollback(this.app.store.builtCount + 1); this.focusBar(); }
    });
    if (this.draggingBar) bar.classList.add('dragging');
    bar.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      bar.setPointerCapture(e.pointerId);
      bar.classList.add('dragging');
      this.draggingBar = true;
      // One undo step for the whole drag.
      this.app.store.beginBatch('Rollback', () => {
        this.draggingBar = false;
        this.list.querySelector('.rollback-bar')?.classList.remove('dragging');
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
      });
      // Every roll re-renders the tree and replaces this bar, so the drag
      // follows the pointer on the window rather than on the bar.
      const move = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return;
        // Find the feature row under the pointer.
        const items = [...this.list.querySelectorAll<HTMLElement>('.ti[data-role="feature"]')].filter((x) => this.app.store.feature(x.dataset.key!));
        let idx = this.app.store.doc.features.length;
        for (const it of items) {
          const r = it.getBoundingClientRect();
          if (ev.clientY < r.top + r.height / 2) { idx = this.app.store.indexOf(it.dataset.key!); break; }
        }
        if (idx !== this.app.store.builtCount) this.app.setRollback(idx);
      };
      const up = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return;
        this.app.store.endBatch();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
    return bar;
  }

  private focusBar() {
    requestAnimationFrame(() => this.list.querySelector<HTMLElement>('.rollback-bar')?.focus());
  }

  private renameInput(f: Feature): HTMLInputElement {
    // Re-renders during a rename (rebuilds, selection) keep the text typed so far.
    if (this.renameEl?.dataset.id === f.id) return this.renameEl;
    const input = h('input', { class: 'rename', value: f.name, 'aria-label': tr("Feature name"), 'data-id': f.id }) as HTMLInputElement;
    this.renameEl = input;
    const finish = (save: boolean) => {
      if (this.renaming !== f.id) return;
      this.renaming = null;
      this.renameEl = null;
      const name = input.value.trim();
      if (save && name && name !== f.name) this.app.renameFeature(f.id, name);
      else this.render();
      this.focus(f.id);
    };
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => { if (!this.rendering && input.isConnected) finish(true); });
    input.addEventListener('click', (e) => e.stopPropagation());
    requestAnimationFrame(() => { if (document.activeElement !== input) { input.focus(); input.select(); } });
    return input;
  }

  startRename(id: Id) {
    this.renaming = id;
    this.renameEl = null;
    this.render();
    const input = this.renameEl as HTMLInputElement | null;
    if (input?.isConnected) { input.focus(); input.select(); }
  }

  private toggle(key: string) {
    if (key.startsWith('sec:')) {
      this.sections.set(key, !this.open(key));
      this.render();
      return;
    }
    if (this.expanded.has(key)) this.expanded.delete(key);
    else this.expanded.add(key);
    this.render();
  }

  private onClick(r: Row, e: MouseEvent) {
    this.focusKey = r.key;
    if (r.action) { r.action(); return; }
    if (!r.item) return;
    const app = this.app;
    if (app.panel && app.panel.onPick(r.item, true)) { this.render(); return; }
    if (e.ctrlKey || e.metaKey || e.shiftKey) app.selection.toggle(r.item);
    else app.selection.set([r.item]);
  }

  private onDouble(r: Row) {
    if (r.role === 'section') return;
    if (r.feature) this.app.editFeature(r.feature.id);
    else if (r.item?.kind === 'component') this.app.editComponentPart(r.item.id);
    else if (r.item?.kind === 'assemblyMate') this.app.openMate(r.item.id);
    else if (r.item?.kind === 'assemblyJoint') this.app.openJoint(r.item.id);
    else if (r.key === 'part') this.app.commands.run('properties');
  }

  /**
   * The features a row's Delete or context-menu command acts on: the whole
   * selection when the row is part of it (as in a file manager), else the row.
   */
  targets(id: Id): Id[] {
    const sel = this.app.selection.ofKind('feature').map((x) => x.id);
    return sel.includes(id) ? sel : [id];
  }

  focus(key: string) {
    this.focusKey = key;
    requestAnimationFrame(() => this.list.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus());
  }

  private onKey(e: KeyboardEvent) {
    const items = [...this.list.querySelectorAll<HTMLElement>('.ti, .rollback-bar')];
    const cur = items.findIndex((x) => x === document.activeElement);
    if (cur < 0) return;
    const key = items[cur].dataset.key ?? '';
    const go = (i: number) => {
      const t = items[Math.max(0, Math.min(items.length - 1, i))];
      this.focusKey = t.dataset.key!;
      items.forEach((x) => x.setAttribute('tabindex', x === t ? '0' : '-1'));
      t.focus();
    };
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); go(cur + 1); break;
      case 'ArrowUp': e.preventDefault(); go(cur - 1); break;
      case 'Home': e.preventDefault(); go(0); break;
      case 'End': e.preventDefault(); go(items.length - 1); break;
      case 'ArrowRight':
        if (items[cur].getAttribute('aria-expanded') === 'false') { e.preventDefault(); this.toggle(key); this.focus(key); }
        break;
      case 'ArrowLeft':
        if (items[cur].getAttribute('aria-expanded') === 'true') { e.preventDefault(); this.toggle(key); this.focus(key); }
        break;
      // These re-render the rows, so the app-wide shortcut handler would see a
      // detached target and treat the key as a global shortcut (Space opening
      // the view menu, Enter closing the panel just opened).
      case 'Enter':
        e.preventDefault();
        e.stopPropagation();
        if (this.app.store.feature(key)) this.app.editFeature(key);
        else if (this.app.component(key)) this.app.openComponent(key);
        else if (this.app.store.doc.mates?.some((m) => m.id === key)) this.app.openMate(key);
        else if (this.app.store.doc.joints?.some((j) => j.id === key)) this.app.openJoint(key);
        // Sections, named views and the settings lines act like a click.
        else items[cur].click();
        break;
      case ' ':
        e.preventDefault();
        e.stopPropagation();
        items[cur].click();
        break;
      // The keyboard context menu: browsers on macOS never fire contextmenu for Shift+F10.
      case 'F10':
        if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          e.stopPropagation();
          const r = items[cur].getBoundingClientRect();
          items[cur].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 24, clientY: r.bottom }));
        }
        break;
      case 'F2':
        if (this.app.store.feature(key)) { e.preventDefault(); e.stopPropagation(); this.startRename(key); }
        else if (this.app.component(key)) { e.preventDefault(); e.stopPropagation(); this.app.openComponent(key); }
        else if (this.app.store.doc.mates?.some((m) => m.id === key)) { e.preventDefault(); e.stopPropagation(); this.app.openMate(key); }
        else if (this.app.store.doc.joints?.some((j) => j.id === key)) { e.preventDefault(); e.stopPropagation(); this.app.openJoint(key); }
        break;
      case 'Delete':
      case 'Backspace':
        if (this.app.store.feature(key)) { e.preventDefault(); e.stopPropagation(); void this.app.deleteFeatures(this.targets(key)); }
        else if (this.app.component(key)) { e.preventDefault(); e.stopPropagation(); this.app.deleteComponents([key]); }
        else if (this.app.store.doc.mates?.some((m) => m.id === key)) { e.preventDefault(); e.stopPropagation(); this.app.deleteMate(key); }
        else if (this.app.store.doc.joints?.some((j) => j.id === key)) { e.preventDefault(); e.stopPropagation(); this.app.deleteJoint(key); }
        break;
    }
  }
}
