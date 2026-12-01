// Fusion-style modeling history timeline along the bottom of the graphics
// area: one node per feature in build order, a draggable history marker that
// rolls the model back and forward, feature context menus and playback of the
// build. The timeline belongs to the part workspace; assemblies and drawings
// hide it, and so does sketch editing.

import { featureIcon } from '../model/features';
import type { Feature, Id } from '../model/types';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { attachTooltip } from '../ui/overlay';
import { openMenu, type MenuItem } from '../ui/menu';
import type { App } from './app';
import { tr } from '../i18n';

/** How long each feature stays built while the history plays. */
const PLAY_STEP_MS = 650;

export class Timeline {
  el: HTMLElement;
  private scroll: HTMLElement;
  private track: HTMLElement;
  private marker: HTMLElement;
  private start: HTMLButtonElement;
  private end: HTMLButtonElement;
  private play: HTMLButtonElement;
  private count: HTMLElement;
  /** The feature nodes on screen, in build order. */
  private nodes: HTMLButtonElement[] = [];
  /** Identity of the rendered node sequence (id, name and icon), so edits update in place. */
  private nodeKey = '';
  private focusKey: Id | null = null;
  private dragging = false;
  private playing = false;
  private playStep = 0;
  private playTimer = 0;
  private stopOnInput: ((e: Event) => void) | null = null;

  constructor(private app: App) {
    this.marker = h('div', {
      class: 'tl-marker', role: 'slider', tabindex: '0',
      'aria-label': tr('History marker'), 'aria-orientation': 'horizontal',
      'aria-valuemin': '0', 'aria-valuemax': '0', 'aria-valuenow': '0',
    });
    this.marker.addEventListener('pointerdown', (e) => this.beginScrub(e));
    this.marker.addEventListener('keydown', (e) => this.onMarkerKey(e));
    attachTooltip(this.marker, tr('History marker'), undefined, tr('Drag the history marker or press the arrow keys to roll the model back.'));

    this.track = h('div', { class: 'tl-track' }, this.marker);
    this.scroll = h('div', { class: 'tl-scroll', tabindex: '-1' }, this.track);
    // A plain mouse wheel scrolls the strip sideways, as it does the ribbon.
    this.scroll.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.deltaX || !e.deltaY || this.scroll.scrollWidth <= this.scroll.clientWidth) return;
      e.preventDefault();
      this.scroll.scrollLeft += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    }, { passive: false });

    this.start = h('button', { class: 'tl-cap tl-start', type: 'button', 'aria-label': tr('Start of Part') }, icon('upToLine', 15)) as HTMLButtonElement;
    this.start.addEventListener('click', () => this.app.setRollback(0));
    this.end = h('button', { class: 'tl-cap tl-end', type: 'button', 'aria-label': tr('End of Part') }, icon('downToLine', 15)) as HTMLButtonElement;
    this.end.addEventListener('click', () => this.app.setRollback(null));
    this.play = h('button', { class: 'icon-btn tl-play', type: 'button', 'aria-label': tr('Play the modeling history'), 'aria-pressed': 'false' }, icon('play', 15)) as HTMLButtonElement;
    this.play.addEventListener('click', () => this.togglePlay());
    this.count = h('span', { class: 'tl-count', 'aria-hidden': 'true' });
    this.el = h('div', { class: 'timeline', role: 'group', 'aria-label': tr('Modeling history') },
      this.start, this.scroll, this.end, this.count, this.play);
    this.el.hidden = true;
    this.el.addEventListener('contextmenu', (e) => this.onBackgroundMenu(e));
    attachTooltip(this.start, tr('Start of Part'), undefined, tr('Roll the model back to the first feature.'));
    attachTooltip(this.end, tr('End of Part'), undefined, tr('Roll the model forward to the last feature.'));
    attachTooltip(this.play, tr('Play the modeling history'), undefined, tr('Animate the model being built, feature by feature.'));
  }

  /** Rolls back while a command panel is open? No: rollback waits for it to close. */
  private locked(): boolean {
    return !!this.app.panel;
  }

  /** Re-renders nodes from the document and shows or hides the bar. */
  sync() {
    const app = this.app;
    const features = app.store.doc.features;
    const show = app.settings.showTimeline && !app.isAssembly && !app.inDrawing && !app.sketchEditor && features.length > 0;
    if (!show) {
      this.stopPlay();
      this.el.hidden = true;
      this.clearNodes();
      this.el.parentElement?.classList.remove('has-timeline');
      return;
    }
    this.el.hidden = false;
    this.el.parentElement?.classList.add('has-timeline');
    const key = features.map((f) => `${f.id}\u0000${f.name}\u0000${featureIcon(f)}`).join('\u0001');
    if (key !== this.nodeKey) this.renderNodes();
    this.updateNodes();
    this.layout();
    this.updateChrome();
  }

  private clearNodes() {
    for (const node of this.nodes) node.remove();
    this.nodes = [];
    this.nodeKey = '';
    // The marker is the one persistent child of the track.
    if (this.marker.parentElement !== this.track) this.track.append(this.marker);
  }

  private renderNodes() {
    this.clearNodes();
    this.nodes = this.app.store.doc.features.map((f) => this.node(f));
    for (const node of this.nodes) this.track.insertBefore(node, this.marker);
    this.nodeKey = this.app.store.doc.features.map((f) => `${f.id}\u0000${f.name}\u0000${featureIcon(f)}`).join('\u0001');
  }

  private node(f: Feature): HTMLButtonElement {
    const el = h('button', { class: 'tl-node', type: 'button', 'data-id': f.id, 'data-icon': featureIcon(f), tabindex: '-1' }) as HTMLButtonElement;
    el.append(icon(featureIcon(f), 15));
    const item = { kind: 'feature' as const, id: f.id };
    el.addEventListener('click', (e) => {
      if (this.locked()) return;
      this.stopPlay();
      if (e.ctrlKey || e.metaKey || e.shiftKey) this.app.selection.toggle(item);
      else this.app.selection.set([item]);
    });
    el.addEventListener('dblclick', () => {
      if (!this.locked()) this.app.editFeature(f.id);
    });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.app.selection.has(item)) this.app.selection.set([item]);
      this.app.openFeatureMenu(f.id, e.clientX, e.clientY);
    });
    el.addEventListener('focus', () => {
      this.focusKey = f.id;
      this.reveal(el);
    });
    el.addEventListener('keydown', (e) => this.onNodeKey(e, f.id));
    attachTooltip(el, f.name, undefined, tr('Double-click to edit.'));
    return el;
  }

  private updateNodes() {
    const features = this.app.store.doc.features;
    const built = this.app.store.builtCount;
    const editing = this.app.editingFeatureId;
    const tab = this.focusKey && features.some((f) => f.id === this.focusKey) ? this.focusKey : features[0]?.id;
    this.nodes.forEach((node, i) => {
      const f = features[i];
      if (!f) return;
      const status = this.app.featureStatus(f.id);
      const selected = this.app.selection.has({ kind: 'feature', id: f.id });
      node.className = 'tl-node'
        + (i >= built ? ' rolled' : '')
        + (f.suppressed || status?.suppressed ? ' suppressed' : '')
        + (status && !status.ok ? ' error' : '')
        + (editing === f.id ? ' editing' : '');
      node.tabIndex = node.dataset.id === tab ? 0 : -1;
      node.setAttribute('aria-pressed', String(selected));
      node.setAttribute('aria-label', f.name);
      const name = featureIcon(f);
      if (node.dataset.icon !== name) {
        node.dataset.icon = name;
        node.replaceChildren(icon(name, 15));
      }
    });
  }

  /** Places the marker at the boundary before feature builtCount. */
  private layout() {
    const built = this.app.store.builtCount;
    const n = this.nodes.length;
    const k = Math.max(0, Math.min(built, n));
    let x = 0;
    if (n) {
      if (k <= 0) x = Math.max(0, this.nodes[0].offsetLeft - 2);
      else if (k >= n) {
        const last = this.nodes[n - 1];
        x = last.offsetLeft + last.offsetWidth + 2;
      } else {
        const a = this.nodes[k - 1];
        const b = this.nodes[k];
        x = (a.offsetLeft + a.offsetWidth + b.offsetLeft) / 2;
      }
    }
    this.marker.style.left = `${x}px`;
    const text = tr('Built {0} of {1}', [k, n]);
    this.marker.setAttribute('aria-valuemin', '0');
    this.marker.setAttribute('aria-valuemax', String(n));
    this.marker.setAttribute('aria-valuenow', String(k));
    this.marker.setAttribute('aria-valuetext', text);
    this.marker.title = text;
    if (!this.dragging && !this.playing) this.revealMarker();
  }

  /** Keeps the marker inside the visible part of the strip after Undo or a rebuild. */
  private revealMarker() {
    const x = parseFloat(this.marker.style.left) || 0;
    const left = this.scroll.scrollLeft;
    const right = left + this.scroll.clientWidth;
    if (x < left + 8) this.scroll.scrollLeft = Math.max(0, x - 16);
    else if (x > right - 8) this.scroll.scrollLeft = x - this.scroll.clientWidth + 16;
  }

  private reveal(el: HTMLElement) {
    const left = el.offsetLeft;
    const right = left + el.offsetWidth;
    if (left < this.scroll.scrollLeft + 2) this.scroll.scrollLeft = Math.max(0, left - 6);
    else if (right > this.scroll.scrollLeft + this.scroll.clientWidth - 2) this.scroll.scrollLeft = right - this.scroll.clientWidth + 6;
  }

  private updateChrome() {
    const n = this.app.store.doc.features.length;
    const k = this.app.store.builtCount;
    const locked = this.locked();
    const text = tr('Built {0} of {1}', [k, n]);
    this.count.textContent = `${k}/${n}`;
    this.count.title = text;
    this.start.disabled = k === 0;
    this.end.disabled = k >= n;
    this.play.disabled = locked || n < 2;
    this.play.setAttribute('aria-pressed', String(this.playing));
    this.play.setAttribute('aria-label', this.playing ? tr('Stop') : tr('Play the modeling history'));
    this.play.title = this.playing ? tr('Stop') : tr('Play the modeling history');
    this.play.replaceChildren(icon(this.playing ? 'stop' : 'play', 15));
    this.el.classList.toggle('locked', locked);
    this.marker.setAttribute('aria-disabled', String(locked));
  }

  /** Scrolls the strip while a marker drag reaches either end, so long histories stay reachable. */
  private scrollAtEdge(clientX: number) {
    const max = this.scroll.scrollWidth - this.scroll.clientWidth;
    if (max <= 0) return;
    const r = this.scroll.getBoundingClientRect();
    const step = 18;
    if (clientX < r.left + 24) this.scroll.scrollLeft = Math.max(0, this.scroll.scrollLeft - step);
    else if (clientX > r.right - 24) this.scroll.scrollLeft = Math.min(max, this.scroll.scrollLeft + step);
  }

  /** The boundary (0..n features built) nearest to a screen x. */
  private indexAt(clientX: number): number {
    for (let i = 0; i < this.nodes.length; i++) {
      const r = this.nodes[i].getBoundingClientRect();
      if (clientX < r.left + r.width / 2) return i;
    }
    return this.nodes.length;
  }

  private beginScrub(e: PointerEvent) {
    if (this.locked() || e.button !== 0) return;
    e.preventDefault();
    // preventDefault keeps the browser from focusing the slider; keyboard
    // rollback must work straight after a click on the marker.
    this.marker.focus({ preventScroll: true });
    this.stopPlay();
    this.dragging = true;
    this.el.classList.add('scrubbing');
    // One undo step for the whole drag; a command (Undo) can retire the
    // gesture before pointer-up, so the listeners go with it.
    this.app.store.beginBatch(tr('Rollback'), () => {
      this.dragging = false;
      this.el.classList.remove('scrubbing');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    });
    const move = (ev: PointerEvent) => {
      if (!this.dragging || ev.pointerId !== e.pointerId) return;
      this.scrollAtEdge(ev.clientX);
      this.app.setRollback(this.indexAt(ev.clientX));
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      this.app.store.endBatch();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    this.app.setRollback(this.indexAt(e.clientX));
  }

  private onMarkerKey(e: KeyboardEvent) {
    if (this.locked()) return;
    const n = this.app.store.doc.features.length;
    const k = this.app.store.builtCount;
    let next: number;
    switch (e.key) {
      case 'ArrowLeft': case 'ArrowDown': next = Math.max(0, k - 1); break;
      case 'ArrowRight': case 'ArrowUp': next = Math.min(n, k + 1); break;
      case 'Home': next = 0; break;
      case 'End': next = n; break;
      case 'Enter': case ' ':
        e.preventDefault();
        e.stopPropagation();
        return;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
    this.stopPlay();
    this.app.setRollback(next >= n ? null : next);
    this.marker.focus();
  }

  private onNodeKey(e: KeyboardEvent, id: Id) {
    if (this.locked()) return;
    const index = this.nodes.findIndex((n) => n.dataset.id === id);
    if (index < 0) return;
    const focusAt = (to: number) => {
      const node = this.nodes[Math.max(0, Math.min(this.nodes.length - 1, to))];
      if (!node) return;
      this.focusKey = node.dataset.id!;
      this.nodes.forEach((n) => { n.tabIndex = n === node ? 0 : -1; });
      node.focus();
      this.reveal(node);
    };
    switch (e.key) {
      case 'ArrowLeft': e.preventDefault(); e.stopPropagation(); focusAt(index - 1); break;
      case 'ArrowRight': e.preventDefault(); e.stopPropagation(); focusAt(index + 1); break;
      case 'Home': e.preventDefault(); e.stopPropagation(); focusAt(0); break;
      case 'End': e.preventDefault(); e.stopPropagation(); focusAt(this.nodes.length - 1); break;
      case 'Enter': e.preventDefault(); e.stopPropagation(); this.app.editFeature(id); break;
      case ' ': e.preventDefault(); e.stopPropagation(); this.app.selection.set([{ kind: 'feature', id }]); break;
      case 'F2': e.preventDefault(); e.stopPropagation(); this.app.tree.startRename(id); break;
      case 'Delete': case 'Backspace': {
        e.preventDefault();
        e.stopPropagation();
        void this.app.deleteFeatures(this.app.tree.targets(id));
        break;
      }
      case 'F10':
        if (e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          const rect = this.nodes[index].getBoundingClientRect();
          this.nodes[index].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.left + 12, clientY: rect.bottom }));
        }
        break;
    }
  }

  private onBackgroundMenu(e: MouseEvent) {
    if ((e.target as HTMLElement).closest('.tl-node, .tl-cap, .tl-play')) return;
    e.preventDefault();
    const n = this.app.store.doc.features.length;
    const k = this.app.store.builtCount;
    const items: MenuItem[] = [
      { label: tr('Roll to Start'), icon: 'upToLine', disabled: k === 0, run: () => this.app.setRollback(0) },
      { label: tr('Roll to End'), icon: 'downToLine', disabled: k >= n, run: () => this.app.setRollback(null) },
      { separator: true },
      { label: tr('Hide Timeline'), icon: 'eyeOff', run: () => { this.app.changeSettings({ showTimeline: false }); this.app.saveSettings(); } },
    ];
    openMenu(items, e.clientX, e.clientY, { label: tr('Modeling history') });
  }

  // ---------- playback ----------

  private togglePlay() {
    if (this.playing) { this.stopPlay(); return; }
    const n = this.app.store.doc.features.length;
    if (this.locked() || n < 2) return;
    this.playing = true;
    this.playStep = 0;
    // The whole animation is one undo step: undo puts the marker back where it was.
    this.app.store.beginBatch(tr('Play the modeling history'), () => this.endAnimation());
    this.stopOnInput = (e: Event) => {
      if (e.target instanceof Node && this.el.contains(e.target)) return;
      this.stopPlay();
    };
    // Any click or key outside the timeline takes the view back from the animation.
    window.addEventListener('pointerdown', this.stopOnInput, true);
    window.addEventListener('keydown', this.stopOnInput, true);
    this.app.setRollback(0);
    this.playTimer = window.setTimeout(() => this.tick(), PLAY_STEP_MS);
    this.sync();
  }

  private tick() {
    if (!this.playing) return;
    const n = this.app.store.doc.features.length;
    this.playStep += 1;
    if (this.playStep > n) { this.stopPlay(); return; }
    this.app.setRollback(this.playStep >= n ? null : this.playStep);
    this.playTimer = window.setTimeout(() => (this.playStep >= n ? this.stopPlay() : this.tick()), PLAY_STEP_MS);
  }

  private stopPlay() {
    if (!this.playing) return;
    this.playing = false;
    clearTimeout(this.playTimer);
    this.disarmInput();
    // endBatch retires the gesture through endAnimation, which syncs the bar.
    this.app.store.endBatch();
    this.sync();
  }

  private endAnimation() {
    this.playing = false;
    clearTimeout(this.playTimer);
    this.disarmInput();
    this.sync();
  }

  private disarmInput() {
    if (!this.stopOnInput) return;
    window.removeEventListener('pointerdown', this.stopOnInput, true);
    window.removeEventListener('keydown', this.stopOnInput, true);
    this.stopOnInput = null;
  }
}
