// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Timeline } from '../src/app/timeline';
import { DEFAULT_SETTINGS } from '../src/app/settings';
import { DocStore, newDocument } from '../src/model/document';
import { Selection } from '../src/app/selection';
import type { App } from '../src/app/app';
import type { Feature, PartDocument } from '../src/model/types';

// Minimal document features: the timeline reads the id, name and type, and
// featureIcon only switches on the type.
const feature = (id: string, name: string, type: Feature['type']): Feature => ({ id, name, type }) as unknown as Feature;

function makeApp(doc: PartDocument, extra: Partial<{ panel: boolean; sketch: boolean; drawing: boolean; showTimeline: boolean }> = {}) {
  const store = new DocStore(doc);
  const selection = new Selection();
  const app = {
    store,
    selection,
    settings: { ...DEFAULT_SETTINGS, showTimeline: extra.showTimeline ?? true },
    panel: extra.panel ? ({} as unknown as App['panel']) : null,
    sketchEditor: extra.sketch ? ({} as unknown as App['sketchEditor']) : null,
    inDrawing: extra.drawing ?? false,
    get isAssembly() { return store.doc.kind === 'assembly'; },
    get editingFeatureId(): string | null { return null; },
    featureStatus: () => null,
    setRollback(index: number | null) {
      const n = store.doc.features.length;
      const v = index == null || index >= n ? null : Math.max(0, index);
      if (v === store.doc.rollback) return;
      store.change('Rollback', (d) => { d.rollback = v; });
    },
    openFeatureMenu: vi.fn(),
    editFeature: vi.fn(),
    deleteFeatures: vi.fn(async () => {}),
    changeSettings: vi.fn(),
    saveSettings: vi.fn(),
    tree: { targets: (id: string) => [id], startRename: vi.fn() },
  };
  const timeline = new Timeline(app as unknown as App);
  document.body.append(timeline.el);
  // The app syncs the bar after every document change; the test mirrors that.
  store.on(() => timeline.sync());
  selection.on(() => timeline.sync());
  timeline.sync();
  return { app, store, selection, timeline };
}

function twoFeatures(): PartDocument {
  const doc = newDocument('Plate');
  doc.features = [feature('f0', 'Sketch1', 'sketch'), feature('f1', 'Extrude1', 'extrude')];
  return doc;
}

const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('modeling history timeline', () => {
  it('lists one node per feature and shows the marker at the rolled-back boundary', () => {
    const { timeline } = makeApp(twoFeatures());
    const nodes = timeline.el.querySelectorAll<HTMLButtonElement>('.tl-node');
    expect(nodes).toHaveLength(2);
    expect([...nodes].map((n) => n.getAttribute('aria-label'))).toEqual(['Sketch1', 'Extrude1']);
    const marker = timeline.el.querySelector<HTMLElement>('.tl-marker')!;
    expect(marker.getAttribute('role')).toBe('slider');
    expect(marker.getAttribute('aria-valuenow')).toBe('2');
    expect(timeline.el.hidden).toBe(false);
  });

  it('rolls the model back with the marker keys and stops the first node from rolling past the start', () => {
    const { timeline, store } = makeApp(twoFeatures());
    const marker = timeline.el.querySelector<HTMLElement>('.tl-marker')!;
    key(marker, 'ArrowLeft');
    expect(store.doc.rollback).toBe(1);
    expect(marker.getAttribute('aria-valuenow')).toBe('1');
    key(marker, 'Home');
    expect(store.doc.rollback).toBe(0);
    expect(marker.getAttribute('aria-valuenow')).toBe('0');
    // At the start there is nothing left to roll back.
    key(marker, 'ArrowLeft');
    expect(store.doc.rollback).toBe(0);
    key(marker, 'End');
    expect(store.doc.rollback).toBeNull();
    expect(marker.getAttribute('aria-valuenow')).toBe('2');
  });

  it('selects the feature of a node and marks it pressed', () => {
    const { timeline, selection } = makeApp(twoFeatures());
    const node = timeline.el.querySelectorAll<HTMLButtonElement>('.tl-node')[1];
    node.click();
    expect(selection.has({ kind: 'feature', id: 'f1' })).toBe(true);
    expect(node.getAttribute('aria-pressed')).toBe('true');
  });

  it('hides in sketches, drawings, assemblies and when switched off, and comes back', () => {
    const doc = twoFeatures();
    const { timeline, app } = makeApp(doc);
    const view = app as unknown as { sketchEditor: unknown; inDrawing: boolean; panel: unknown };
    expect(timeline.el.hidden).toBe(false);

    view.sketchEditor = {};
    timeline.sync();
    expect(timeline.el.hidden).toBe(true);

    view.sketchEditor = null;
    view.inDrawing = true;
    timeline.sync();
    expect(timeline.el.hidden).toBe(true);

    view.inDrawing = false;
    timeline.sync();
    expect(timeline.el.hidden).toBe(false);

    (app.settings as { showTimeline: boolean }).showTimeline = false;
    timeline.sync();
    expect(timeline.el.hidden).toBe(true);

    (app.settings as { showTimeline: boolean }).showTimeline = true;
    doc.kind = 'assembly';
    timeline.sync();
    expect(timeline.el.hidden).toBe(true);
    doc.kind = 'part';
    timeline.sync();
    expect(timeline.el.hidden).toBe(false);
  });

  it('locks the rollback while a command panel is open', () => {
    const { timeline, app, store } = makeApp(twoFeatures());
    (app as unknown as { panel: unknown }).panel = {};
    timeline.sync();
    const marker = timeline.el.querySelector<HTMLElement>('.tl-marker')!;
    expect(marker.getAttribute('aria-disabled')).toBe('true');
    key(marker, 'ArrowLeft');
    expect(store.doc.rollback).toBeNull();
    expect(timeline.el.querySelector<HTMLButtonElement>('.tl-play')!.disabled).toBe(true);
  });

  it('does not show an empty part', () => {
    const doc = newDocument('Empty');
    const { timeline } = makeApp(doc);
    expect(timeline.el.hidden).toBe(true);
  });
});
