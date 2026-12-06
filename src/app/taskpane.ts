// Task pane (right side): the assistant, parts browser, appearance and
// getting-started help.

import { listParts, locationLabel, onPartsChanged, recentParts } from '../platform/files';
import { cloudAvailable, storageError } from '../platform/puter';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { attachTooltip } from '../ui/overlay';
import { selectTabs, tabKeys } from '../ui/tabs';
import type { App } from './app';
import type { FileOps } from './fileops';
import type { AssistantPanel } from '../assistant/panel';
import { tr } from '../i18n';

const SWATCHES = ['#b8c4d2', '#d0d3d8', '#8e9aa8', '#5d6b7c', '#3a4452', '#c9b28b', '#d48a4e', '#c45a4a', '#c9a33d', '#6aa36a', '#4f8fc0', '#7a6bc2'];

type PaneId = 'assistant' | 'files' | 'appearance' | 'help' | 'drawing';

export class TaskPane {
  private current: PaneId | null = null;
  /** The pane to restore when the drawing closes. */
  private previousPane: PaneId | null = null;
  private drawingTab: HTMLButtonElement;

  constructor(private app: App, private files: FileOps, private assistant: AssistantPanel) {
    const s = app.shell;
    const tabs: [PaneId, string, string][] = [['assistant', 'assistant', tr("Assistant")], ['drawing', 'settings', tr("Properties")], ['files', 'files', tr("Parts")], ['appearance', 'appearance', tr("Appearance")], ['help', 'help', tr("Getting started")]];
    for (const [id, ic, label] of tabs) {
      const b = h('button', { role: 'tab', type: 'button', 'aria-selected': 'false', 'aria-label': label, 'data-pane': id }, icon(ic, 18));
      attachTooltip(b, label);
      b.addEventListener('click', () => this.toggle(id));
      s.tpStrip.append(b);
    }
    this.drawingTab = s.tpStrip.querySelector<HTMLButtonElement>('[data-pane="drawing"]')!;
    this.drawingTab.hidden = true;
    // Opening a pane can move focus into it, so the arrow keys only move focus.
    tabKeys(s.tpStrip, { vertical: true, activate: false });
    app.openTaskPane = (id) => this.open(id as PaneId);
    app.toggleTaskPane = (id) => this.toggle(id as PaneId);
    app.taskPaneOpen = () => this.current;
    app.showDrawingTaskPane = (_panel, force) => this.showDrawing(force);
    app.hideDrawingTaskPane = () => this.hideDrawing();
    app.suspendDrawingTaskPane = () => this.suspendDrawing();
    app.resumeDrawingTaskPane = () => this.showDrawing(true);
    onPartsChanged(() => this.refreshFiles());
  }

  /** Opens the right-side properties palette while a drawing is active. */
  private showDrawing(force = false) {
    this.drawingTab.hidden = false;
    // A live drawing command owns the floating palette; the docked pane would be a duplicate.
    if (this.app.drawingPanel?.ws.commandFocus()) return;
    if (this.current === 'drawing') {
      this.renderDrawingBody();
      return;
    }
    // The palette opens with the drawing; after that the user's chosen pane
    // stays put until they pick a drawing object.
    if (!force && this.current !== null) return;
    this.previousPane = this.current;
    this.open('drawing', false);
  }

  private hideDrawing() {
    this.drawingTab.hidden = true;
    if (this.current !== 'drawing') return;
    this.current = null;
    this.app.shell.tpPanel.hidden = true;
    this.sync();
    this.app.viewport.resize();
    if (this.previousPane) this.open(this.previousPane, false);
    this.previousPane = null;
  }

  /** Hides the docked drawing pane without switching to another pane; a floating command card takes its place. */
  private suspendDrawing() {
    if (this.current !== 'drawing') return;
    this.current = null;
    this.app.shell.tpPanel.hidden = true;
    this.sync();
    this.app.viewport.resize();
  }

  private renderDrawingBody() {
    const panel = this.app.drawingPanel;
    const old = this.app.shell.tpPanel.querySelector<HTMLElement>('.tp-body');
    if (!panel || !old) return;
    const head = this.app.shell.tpPanel.querySelector<HTMLElement>('.tp-head .grow');
    if (head) head.textContent = panel.propertiesTitle();
    old.replaceChildren(...panel.renderProperties());
  }


  /** Lists the parts again after a save, rename or delete while Parts is open. */
  private refreshFiles() {
    if (this.current !== 'files') return;
    const old = this.app.shell.tpPanel.querySelector<HTMLElement>('.tp-body');
    if (!old) return;
    // Keyboard focus in the list stays on the same row (or the pane's first control).
    const buttons = () => [...this.app.shell.tpPanel.querySelectorAll<HTMLElement>('.tp-body button')];
    const focused = buttons().indexOf(document.activeElement as HTMLElement);
    const body = h('div', { class: 'tp-body' });
    old.replaceWith(body);
    void this.renderFiles(body).then(() => {
      if (focused < 0 || !body.isConnected) return;
      const now = buttons();
      now[Math.min(focused, now.length - 1)]?.focus({ preventScroll: true });
    });
  }

  toggle(id: PaneId) {
    if (this.current === id) this.close();
    else this.open(id);
  }

  close() {
    // Focus inside the pane would be lost with it: it goes to the pane's tab.
    const tab = this.app.shell.tpPanel.contains(document.activeElement) ? this.app.shell.tpStrip.querySelector<HTMLElement>(`[data-pane="${this.current}"]`) : null;
    this.current = null;
    this.app.shell.tpPanel.hidden = true;
    this.app.shell.tpPanel.classList.remove('wide');
    this.app.shell.tpPanel.classList.remove('drawing-props');
    this.sync();
    this.app.viewport.resize();
    tab?.focus();
  }

  open(id: PaneId, focus = true) {
    this.current = id;
    const p = this.app.shell.tpPanel;
    p.hidden = false;
    const dpanel = id === 'drawing' ? this.app.drawingPanel : null;
    const title = id === 'assistant' ? tr("Assistant") : id === 'drawing' ? (dpanel?.propertiesTitle() ?? tr("Drawing Properties")) : id === 'files' ? tr("Parts") : id === 'appearance' ? tr("Appearance") : tr("Getting Started");
    const close = h('button', { class: 'icon-btn', type: 'button', 'aria-label': tr("Close task pane") }, icon('close', 16));
    close.addEventListener('click', () => this.close());
    const head = h('div', { class: 'tp-head' }, h('span', { class: 'grow', role: 'heading', 'aria-level': '2' }, title), ...(id === 'assistant' ? this.assistant.headActions : []), close);
    p.classList.toggle('wide', id === 'assistant');
    p.classList.toggle('drawing-props', id === 'drawing');
    if (id === 'assistant') {
      p.replaceChildren(head, this.assistant.el);
      if (focus) this.assistant.focus();
      this.sync();
      this.app.viewport.resize();
      return;
    }
    const body = h('div', { class: 'tp-body' });
    p.replaceChildren(head, body);
    if (id === 'drawing') {
      const panel = this.app.drawingPanel;
      if (panel) body.append(...panel.renderProperties());
      else body.append(h('div', { class: 'pm-msg info' }, tr("Select a view or annotation to see its properties.")));
    } else if (id === 'files') void this.renderFiles(body);
    else if (id === 'appearance') this.renderAppearance(body);
    else renderHelp(body);
    this.sync();
    this.app.viewport.resize();
  }

  private sync() {
    selectTabs(this.app.shell.tpStrip, (b) => b.dataset.pane === this.current);
    this.app.shell.root.classList.toggle('assistant-open', this.current === 'assistant');
    this.app.commands.changed();
  }

  private async renderFiles(body: HTMLElement) {
    body.append(
      h('div', { class: 'row' },
        h('button', { class: 'btn small', type: 'button', onclick: () => this.app.commands.run('new') }, icon('new', 14), tr("New")),
        h('button', { class: 'btn small', type: 'button', onclick: () => this.app.commands.run('open') }, icon('open', 14), tr("Open"))),
    );
    const list = h('div', { class: 'file-list', role: 'list', 'aria-busy': 'true' }, h('div', { class: 'field-label' }, tr("Loading...")));
    body.append(h('div', { class: 'field-label' }, cloudAvailable() ? tr("Your parts") : tr("Parts in this browser")), list);
    try {
      let cloudError = '';
      const parts = await listParts((e) => { cloudError = storageError(e); });
      list.textContent = '';
      list.removeAttribute('aria-busy');
      if (cloudError) list.before(h('div', { class: 'field-label', role: 'alert' }, `Your cloud parts could not be listed: ${cloudError}`));
      // A list role needs list items: the empty message is shown without it.
      if (!parts.length) {
        list.removeAttribute('role');
        list.append(h('div', { class: 'field-label' }, cloudError ? tr("No parts saved in this browser.") : tr("No saved parts yet.")));
      }
      for (const p of parts.slice(0, 50)) {
        // Buttons keep their role; list items wrap them (as in the Open dialog).
        const b = h('button', { class: 'file-item', type: 'button' }, icon(p.location.type === 'cloud' ? 'cloud' : 'device', 16),
          h('span', { class: 'txt' }, h('span', { class: 'n' }, p.name), h('span', { class: 'meta' }, p.modified ? new Date(p.modified).toLocaleDateString() : locationLabel(p.location))));
        b.addEventListener('click', () => void this.files.openLocation(p.location, p.name));
        list.append(h('div', { class: 'file-row', role: 'listitem' }, b));
      }
    } catch (e) {
      list.removeAttribute('aria-busy');
      list.removeAttribute('role');
      list.textContent = storageError(e);
    }
  }

  private renderAppearance(body: HTMLElement) {
    const app = this.app;
    const cur = app.store.doc.color;
    const grid = h('div', { class: 'swatches', role: 'group', 'aria-label': tr("Part colour") });
    for (const c of SWATCHES) {
      const b = h('button', { class: 'swatch', type: 'button', style: { background: c }, 'aria-label': `Colour ${c}`, 'aria-pressed': String(c === cur) });
      b.addEventListener('click', () => {
        app.store.change('Appearance', (doc) => { doc.color = c; });
        app.applyModelColor();
        // Updated in place, so keyboard focus stays on the swatch.
        for (const x of grid.children) x.setAttribute('aria-pressed', String(x === b));
        custom.value = c;
      });
      grid.append(b);
    }
    const custom = h('input', { type: 'color', value: cur, 'aria-label': tr("Custom colour"), style: { width: '100%', height: '32px', border: '0', background: 'none' } }) as HTMLInputElement;
    custom.addEventListener('change', () => {
      app.store.change('Appearance', (doc) => { doc.color = custom.value; });
      app.applyModelColor();
    });
    body.append(h('div', { class: 'field-label' }, tr("Part colour")), grid, h('label', { class: 'field-label' }, tr("Custom colour")), custom);
  }
}

export function renderHelp(body: HTMLElement) {
  const steps: [string, string][] = [
    [tr("1. Sketch"), tr("Select a plane (Front, Top or Right) or a flat face and click Sketch. The view turns to face the plane.")],
    [tr("2. Draw"), tr("Use Line (L), Rectangle (R), Circle (C) and the other tools. Geometry snaps to points, midpoints and horizontal or vertical directions and adds matching constraints.")],
    [tr("3. Constrain"), tr("Use Smart Dimension (D) to set sizes, and the Constrain group of the Sketch tab (Coincident, Parallel, Tangent...) to fix how geometry relates. Convert Entities projects model edges into the sketch, linked to the model. Blue geometry can still move; black is fully defined; red conflicts.")],
    [tr("4. Build"), tr("Exit the sketch and use Extruded Boss, Revolved Boss or a Cut. Then add fillets, chamfers, holes, shells and patterns.")],
    [tr("5. Change"), tr("Double-click a feature in the design tree or a face in the model to edit it. Everything after it rebuilds.")],
    [tr("6. Save and share"), tr("Save to your Puter cloud (or this browser), or export STEP and STL files.")],
  ];
  for (const [t, d] of steps) body.append(h('div', {}, h('div', { style: { fontWeight: '600' } }, t), h('div', { class: 'field-label' }, d)));
  body.append(h('div', { class: 'field-label' }, tr("Navigate: middle or right drag to rotate, Ctrl + middle or Shift + right drag to pan, wheel to zoom, F to fit. Press F1 for all shortcuts.")));
}

export function recentItems(app: App, files: FileOps) {
  const list = recentParts();
  if (!list.length) return [{ label: tr("No recent parts"), disabled: true }];
  void app;
  return list.slice(0, 10).map((r) => ({ label: `${r.name}  (${locationLabel(r.location)})`, icon: r.location.type === 'cloud' ? 'cloud' : 'device', run: () => void files.openLocation(r.location, r.name) }));
}
