// Fusion-style sketch palette: a floating strip inside the graphics area that
// appears while a sketch is being edited. It puts the common sketch commands
// and the display switches within reach, next to the geometry being drawn.

import type { App } from '../app';
import { tr } from '../../i18n';
import { h } from '../../ui/dom';
import { icon } from '../../ui/icons';

interface QuickCommand {
  /** Ribbon command to run. */
  command: string;
  label: string;
  icon: string;
}

const QUICK: QuickCommand[] = [
  { command: 'tool:line', label: tr('Line'), icon: 'line' },
  { command: 'tool:centerline', label: tr('Centerline'), icon: 'centerline' },
  { command: 'tool:rectangle', label: tr('Rectangle'), icon: 'rectangle' },
  { command: 'tool:circle', label: tr('Circle'), icon: 'circle' },
  { command: 'tool:centerArc', label: tr('Arc'), icon: 'centerArc' },
  { command: 'tool:polygon', label: tr('Polygon'), icon: 'polygon' },
  { command: 'tool:slot', label: tr('Slot'), icon: 'slot' },
  { command: 'tool:spline', label: tr('Spline'), icon: 'spline' },
  { command: 'tool:point', label: tr('Point'), icon: 'point' },
  { command: 'tool:smartDimension', label: tr('Smart Dimension'), icon: 'smartDimension' },
  { command: 'tool:sketchFillet', label: tr('Fillet'), icon: 'sketchFillet' },
  { command: 'tool:trim', label: tr('Trim'), icon: 'trim' },
  { command: 'tool:extend', label: tr('Extend'), icon: 'extend' },
  { command: 'offset', label: tr('Offset'), icon: 'offset' },
  { command: 'mirrorEntities', label: tr('Mirror'), icon: 'mirrorEntities' },
  { command: 'convertEntities', label: tr('Project geometry'), icon: 'convertEntities' },
];

/** Tools whose ribbon command shows as pressed in the palette. */
const TOOL_BUTTONS = new Map(QUICK.filter((q) => q.command.startsWith('tool:')).map((q) => [q.command.slice(5), q.command]));

type CheckKey = 'showRelations' | 'showDimensions' | 'snapToGrid' | 'showGrid' | 'constructionMode';

export class SketchPalette {
  readonly el: HTMLDivElement;
  private title: HTMLElement;
  private status: HTMLElement;
  private body: HTMLElement;
  private more!: HTMLElement;
  private collapse: HTMLButtonElement;
  private checks = new Map<CheckKey, HTMLInputElement>();
  private snapped = false;
  private collapsed = false;
  private drag: { x: number; y: number; left: number; top: number; id: number } | null = null;

  constructor(private app: App) {
    this.title = h('span', { class: 'sk-pal-title' });
    this.status = h('p', { class: 'sk-pal-status', 'data-role': 'status' });
    this.body = h('div', { class: 'sk-pal-body' });
    const head = h('header', { class: 'sk-pal-head' },
      h('span', { class: 'sk-pal-grip' }, icon('grip', 12)),
      this.title,
      h('button', {
        class: 'icon-btn sk-pal-more-btn', type: 'button', 'aria-label': tr('More'),
        onclick: () => { this.more.hidden = !this.more.hidden; },
      }, icon('more', 14)),
      this.collapse = h('button', {
        class: 'icon-btn sk-pal-collapse', type: 'button', 'aria-label': tr('Collapse'),
        onclick: () => this.setCollapsed(!this.collapsed),
      }, icon('chevronUp', 14)) as HTMLButtonElement,
    );
    this.el = h('div', {
      class: 'sk-palette', hidden: true, role: 'complementary', 'aria-label': tr('Sketch palette'),
      onpointerdown: (e) => this.startDrag(e as PointerEvent),
      onpointermove: (e) => this.moveDrag(e as PointerEvent),
      onpointerup: (e) => this.endDrag(e as PointerEvent),
      onpointercancel: (e) => this.endDrag(e as PointerEvent),
    }, head, this.body);

    this.buildBody();
    this.app.commands.onChange(() => this.sync());
  }

  private buildBody() {
    const quick = h('div', { class: 'sk-pal-grid' }, QUICK.map((q) => {
      const button = h('button', {
        class: 'sk-pal-cmd', type: 'button', title: tr(q.label), 'data-command': q.command,
        onclick: () => this.app.commands.run(q.command),
      }, h('span', { class: 'sk-pal-cmd-icon' }, icon(q.icon, 18)), h('span', { class: 'sk-pal-cmd-label' }, tr(q.label)));
      return button;
    }));

    const check = (label: string, key: CheckKey): HTMLElement => {
      const box = h('input', {
        type: 'checkbox', checked: false,
        onchange: () => {
          const value = box.checked;
          this.app.changeSettings({ [key]: value });
          this.app.saveSettings();
          if (key === 'constructionMode') this.restartLineTool();
          this.sync();
        },
      }) as HTMLInputElement;
      this.checks.set(key, box);
      return h('label', { class: 'sk-pal-check' }, box, h('span', {}, tr(label)));
    };

    const strength = h('select', {
      class: 'sk-pal-select', 'aria-label': tr('Point snap strength'),
      onchange: () => { this.app.changeSettings({ snapStrength: strength.value as 'weak' | 'normal' | 'strong' }); this.app.saveSettings(); },
    },
      h('option', { value: 'weak' }, tr('Weak')),
      h('option', { value: 'normal' }, tr('Standard')),
      h('option', { value: 'strong' }, tr('Strong')),
    ) as HTMLSelectElement;

    this.more = h('div', { class: 'sk-pal-more', hidden: true },
      h('div', { class: 'sk-pal-field' }, h('span', {}, tr('Point snap strength')), strength),
    );

    this.body.append(
      this.status,
      h('div', { class: 'sk-pal-section-title' }, tr('Quick commands')),
      quick,
      h('div', { class: 'sk-pal-checks' },
        check('Constraints', 'showRelations'),
        check('Dimensions', 'showDimensions'),
        check('Snap', 'snapToGrid'),
        check('Grid', 'showGrid'),
        check('Construction mode', 'constructionMode'),
      ),
      this.more,
      h('button', {
        class: 'sk-pal-finish', type: 'button',
        onclick: () => this.app.exitSketch(true),
      }, tr('Finish Sketch')),
      h('div', { class: 'sk-pal-foot' },
        h('button', { class: 'sk-pal-secondary', type: 'button', onclick: () => this.app.commands.run('normalTo') }, icon('normalTo', 14), h('span', {}, tr('Orient'))),
        h('button', { class: 'sk-pal-secondary', type: 'button', onclick: () => this.app.commands.run('sectionView') }, icon('sectionView', 14), h('span', {}, tr('Slice'))),
      ),
    );
  }

  /** Re-arms the line tool so the switch applies to the next segment. */
  private restartLineTool() {
    const ed = this.app.sketchEditor;
    if (!ed || (ed.tool?.id !== 'line' && ed.tool?.id !== 'centerline')) return;
    ed.setTool(null);
    this.app.commands.run('tool:line');
  }

  show(name: string) {
    this.title.textContent = name;
    this.el.hidden = false;
    // Like Fusion, the palette sits at the top-left of the graphics area the
    // first time it is shown; after that it stays where the user put it.
    if (!this.snapped) {
      this.el.style.left = '12px';
      this.el.style.top = '54px';
      this.snapped = true;
    }
    this.sync();
  }

  hide() {
    this.el.hidden = true;
  }

  sync() {
    const ed = this.app.sketchEditor;
    if (this.el.hidden && !ed) return;
    const entities = ed?.sketch?.entities ?? [];
    const curves = entities.filter((e) => e.t !== 'point').length;
    this.status.textContent = curves ? tr('{0} entities', [curves]) : tr('No geometry yet');
    for (const [key, box] of this.checks) box.checked = !!this.app.settings[key];
    const active = ed?.tool?.id;
    for (const btn of this.el.querySelectorAll<HTMLButtonElement>('.sk-pal-cmd')) {
      const cmd = btn.dataset.command ?? '';
      btn.setAttribute('aria-pressed', String(!!active && TOOL_BUTTONS.get(active) === cmd));
    }
    const select = this.el.querySelector<HTMLSelectElement>('.sk-pal-select');
    if (select) select.value = this.app.settings.snapStrength;
  }

  private setCollapsed(on: boolean) {
    this.collapsed = on;
    this.body.hidden = on;
    this.collapse.replaceChildren(icon(on ? 'chevronDown' : 'chevronUp', 14));
  }

  private startDrag(e: PointerEvent) {
    if (!(e.target instanceof Element) || !e.target.closest('.sk-pal-head')) return;
    if (e.target.closest('button')) return;
    this.drag = { x: e.clientX, y: e.clientY, left: this.el.offsetLeft, top: this.el.offsetTop, id: e.pointerId };
    this.el.classList.add('dragging');
    this.el.setPointerCapture(e.pointerId);
  }

  private moveDrag(e: PointerEvent) {
    if (!this.drag || this.drag.id !== e.pointerId) return;
    const parent = this.el.parentElement;
    const w = parent?.clientWidth ?? 0;
    const hgt = parent?.clientHeight ?? 0;
    const left = Math.max(4, Math.min(this.drag.left + e.clientX - this.drag.x, w - this.el.offsetWidth - 4));
    const top = Math.max(44, Math.min(this.drag.top + e.clientY - this.drag.y, hgt - 80));
    this.el.style.left = `${left}px`;
    this.el.style.top = `${top}px`;
  }

  private endDrag(e: PointerEvent) {
    if (!this.drag || this.drag.id !== e.pointerId) return;
    this.drag = null;
    this.el.classList.remove('dragging');
  }
}
