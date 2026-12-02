// The Preferences dialog, laid out like Fusion's: a category rail on the left,
// one page of grouped settings on the right, a search field that filters the
// rail, and Cancel / Apply / OK in the footer. Values apply live, so Cancel has
// to put the settings back; Apply keeps the dialog open for the next change.

import type { App } from './app';
import type { Settings } from './settings';
import { DEFAULT_SETTINGS, normalizeSettings } from './settings';
import { checkbox, selectField, segmented } from './pm';
import { UNIT_SYSTEMS } from '../model/units';
import { getThemeChoice, setThemeChoice, type ThemeChoice } from '../platform/theme';
import { getLang, setLang, tr, type Lang } from '../i18n';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { confirmDialog, showDialog, toast } from '../ui/overlay';

interface Page {
  id: string;
  label: string;
  icon: string;
  group?: string;
  title: string;
  brief: string;
  /** Lower-case text the search field matches against. */
  terms: string[];
  /** Rendered rows, built once when the dialog opens. */
  rows: HTMLElement[];
}

interface Profile {
  name: string;
  settings: Settings;
}

const PROFILE_KEY = 'parametric:profiles';

function readProfiles(): Profile[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PROFILE_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((p) => p && typeof p.name === 'string' && p.name.trim())
      .map((p) => ({ name: p.name, settings: normalizeSettings(p.settings) }));
  } catch {
    return [];
  }
}

function writeProfiles(list: Profile[]) {
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(list)); } catch { /* storage unavailable */ }
}

export async function preferencesDialog(app: App) {
  const origin: Settings = { ...app.settings };
  let originTheme = getThemeChoice();
  let baseline = `${JSON.stringify(app.settings)}|${originTheme}`;
  const currentKey = () => `${JSON.stringify(app.settings)}|${getThemeChoice()}`;

  const syncing: (() => void)[] = [];
  const set = (patch: Partial<Settings>) => { app.changeSettings(patch); };

  // ---------- controls ----------
  const check = (label: string, key: 'showPlanes' | 'showOrigin' | 'showSketches' | 'showRelations' | 'showDimensions' | 'showGrid' | 'snapToGrid' | 'invertZoom' | 'autoNormalTo' | 'showViewCube' | 'showTimeline' | 'reopenLast' | 'openAssistant'): HTMLElement => {
    const input = checkbox(label, app.settings[key], (v) => set({ [key]: v } as Partial<Settings>));
    syncing.push(() => { const i = input.querySelector('input'); if (i) i.checked = app.settings[key]; });
    return input;
  };

  const sel = <T extends string>(label: string, value: T, options: { value: T; label: string }[], onChange: (v: T) => void, sync: () => T): HTMLElement => {
    const el = selectField(label, value, options, onChange);
    syncing.push(() => { const s = el.querySelector('select'); if (s) s.value = sync(); });
    return el;
  };

  const note = (text: string) => h('p', { class: 'prefs-note' }, text);

  // ---------- saved profiles ----------
  let profiles = readProfiles();
  const profileSelect = h('select', { class: 'prefs-profile-select', 'aria-label': tr('Configuration') }) as HTMLSelectElement;
  const profileCount = h('span', { class: 'prefs-badge' });
  const nameInput = h('input', { class: 'input', type: 'text', placeholder: tr('Name this configuration'), 'aria-label': tr('Configuration name') }) as HTMLInputElement;
  const saveProfile = h('button', { class: 'btn small', type: 'button' }, tr('Save as new configuration')) as HTMLButtonElement;
  const importButton = h('button', { class: 'btn small', type: 'button' }, icon('upload', 14), tr('Import…')) as HTMLButtonElement;
  const fileInput = h('input', { type: 'file', accept: '.json,application/json', hidden: true }) as HTMLInputElement;

  const refreshProfiles = () => {
    profileCount.textContent = tr('{0} saved', [profiles.length]);
    const keep = profileSelect.value;
    profileSelect.replaceChildren(h('option', { value: '' }, tr('None')),
      ...profiles.map((p) => h('option', { value: p.name }, p.name)));
    profileSelect.value = profiles.some((p) => p.name === keep) ? keep : '';
  };

  saveProfile.addEventListener('click', () => {
    const name = nameInput.value.trim();
    if (!name) { toast({ kind: 'warning', message: tr('Give the configuration a name first.') }); nameInput.focus(); return; }
    profiles = [...profiles.filter((p) => p.name !== name), { name, settings: { ...app.settings } }];
    writeProfiles(profiles);
    nameInput.value = '';
    refreshProfiles();
    profileSelect.value = name;
    toast({ message: tr('Configuration "{0}" saved', [name]), timeout: 2200 });
  });

  importButton.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text()) as { name?: unknown; settings?: unknown };
      const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : file.name.replace(/\.[^.]+$/, '');
      const settings = normalizeSettings(raw.settings ?? raw);
      profiles = [...profiles.filter((p) => p.name !== name), { name, settings }];
      writeProfiles(profiles);
      refreshProfiles();
      toast({ message: tr('Imported configuration "{0}"', [name]), timeout: 2400 });
    } catch {
      toast({ kind: 'error', message: tr('That file is not a Parametric configuration.') });
    }
  });

  profileSelect.addEventListener('change', () => {
    const p = profiles.find((x) => x.name === profileSelect.value);
    if (!p) return;
    app.changeSettings({ ...p.settings });
    syncAll();
    toast({ message: tr('Applied configuration "{0}"', [p.name]), timeout: 2200 });
  });

  // ---------- pages ----------
  const generalProfileRow = h('div', { class: 'prefs-profile' },
    nameInput, saveProfile, importButton, fileInput,
    h('div', { class: 'prefs-profile-meta' }, profileCount));
  const language = sel<Lang>(tr('Interface language'), getLang(), [
    { value: 'zh-CN', label: '简体中文' }, { value: 'en-US', label: tr('English') },
  ], (v) => {
    // A language switch re-renders every label, so it cannot be staged.
    app.saveSettings();
    setLang(v);
    window.setTimeout(() => window.location.reload(), 120);
  }, () => getLang());

  const general: Page = {
    id: 'general', label: tr('General'), icon: 'settings', title: tr('General'),
    brief: tr('Configurations, language, start-up and saving.'),
    terms: ['general', 'configuration', 'language', 'startup', 'start-up', 'reopen', 'save'],
    rows: [
      h('div', { class: 'prefs-sec' }, h('h3', {}, icon('files', 16), tr('Configurations')), generalProfileRow),
      h('div', { class: 'prefs-sec' }, h('h3', {}, icon('settings', 16), tr('Language')),
        language, note(tr('Changing the language reloads the interface right away.'))),
      h('div', { class: 'prefs-sec' }, h('h3', {}, icon('new', 16), tr('Start-up')),
        sel<'home' | 'new'>(tr('Start-up'), app.settings.startup, [
          { value: 'home', label: tr('Home') }, { value: 'new', label: tr('New design') },
        ], (v) => set({ startup: v }), () => app.settings.startup),
        note(tr('With no file to open, show the home page or a new unnamed design.'))),
      h('div', { class: 'prefs-sec' }, h('h3', {}, icon('save', 16), tr('Start-up and saving')),
        check(tr('Reopen the last design'), 'reopenLast')),
    ],
  };

  const theme = segmented<ThemeChoice>(tr('Theme'), getThemeChoice(), [
    { value: 'system', label: tr('System'), icon: 'system' },
    { value: 'light', label: tr('Light'), icon: 'light' },
    { value: 'dark', label: tr('Dark'), icon: 'dark' },
  ], (v) => { setThemeChoice(v); markDirty(); });
  syncing.push(() => {
    const buttons = [...theme.querySelectorAll<HTMLButtonElement>('button')];
    const active = ['system', 'light', 'dark'].indexOf(getThemeChoice());
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === active)));
  });
  const appearance: Page = {
    id: 'appearance', label: tr('Appearance'), icon: 'light', title: tr('Appearance'),
    brief: tr('How the interface looks.'),
    terms: ['appearance', 'theme', 'light', 'dark', 'system'],
    rows: [h('div', { class: 'prefs-sec' }, h('h3', {}, icon('light', 16), tr('Theme')), theme,
      note(tr('System follows the operating system setting.')))],
  };

  const layout: Page = {
    id: 'layout', label: tr('Layout'), icon: 'panelLeft', title: tr('Layout'),
    brief: tr('Which panes the window shows.'),
    terms: ['layout', 'assistant', 'pane', 'timeline', 'history'],
    rows: [h('div', { class: 'prefs-sec' }, h('h3', {}, icon('panelLeft', 16), tr('Panes')),
      check(tr('Open the assistant pane beside the viewport'), 'openAssistant'),
      check(tr('Show the modeling history timeline'), 'showTimeline'))],
  };

  const graphics: Page = {
    id: 'graphics', label: tr('Graphics'), icon: 'viewIso', title: tr('Graphics'),
    brief: tr('Tessellation and what the graphics area shows.'),
    terms: ['graphics', 'quality', 'viewcube', 'grid', 'planes', 'origin', 'sketch visibility'],
    rows: [
      h('div', { class: 'prefs-sec' }, h('h3', {}, icon('viewIso', 16), tr('Display')),
        sel<'0' | '1' | '2'>(tr('Image quality'), String(app.settings.quality) as '0' | '1' | '2', [
          { value: '0', label: tr('Fast (coarse tessellation)') },
          { value: '1', label: tr('Normal') },
          { value: '2', label: tr('Fine (smooth curves)') },
        ], (v) => set({ quality: Number(v) }), () => String(app.settings.quality) as '0' | '1' | '2'),
        check(tr('Show the ViewCube'), 'showViewCube')),
      h('div', { class: 'prefs-sec' }, h('h3', {}, icon('panelLeft', 16), tr('Grid and planes')),
        check(tr('Show grid'), 'showGrid'),
        check(tr('Snap to grid'), 'snapToGrid'),
        sel<'weak' | 'normal' | 'strong'>(tr('Point snap strength'), app.settings.snapStrength, [
          { value: 'weak', label: tr('Weak') },
          { value: 'normal', label: tr('Standard') },
          { value: 'strong', label: tr('Strong') },
        ], (v) => set({ snapStrength: v }), () => app.settings.snapStrength),
        check(tr('Show work planes'), 'showPlanes'),
        check(tr('Show the origin'), 'showOrigin'),
        check(tr('Show sketches'), 'showSketches')),
    ],
  };

  const design: Page = {
    id: 'design', label: tr('Design'), icon: 'part', group: tr('Work'), title: tr('Design'),
    brief: tr('Defaults every new part starts from.'),
    terms: ['design', 'units', 'new part'],
    rows: [h('div', { class: 'prefs-sec' }, h('h3', {}, icon('part', 16), tr('New parts')),
      sel<'MMGS' | 'CGS' | 'MKS' | 'IPS'>(tr('Default units for new parts'), app.settings.defaultUnits,
        Object.values(UNIT_SYSTEMS).map((u) => ({ value: u.id as 'MMGS', label: u.label })),
        (v) => set({ defaultUnits: v }), () => app.settings.defaultUnits))],
  };

  const sketch: Page = {
    id: 'sketch', label: tr('Sketch'), icon: 'sketch', group: tr('Work'), title: tr('Sketch'),
    brief: tr('Constraints, dimensions, snapping and how a sketch opens.'),
    terms: ['sketch', 'relations', 'dimensions', 'snap', 'grid', 'normal'],
    rows: [h('div', { class: 'prefs-sec' }, h('h3', {}, icon('sketch', 16), tr('Sketch display')),
      check(tr('Show sketch relations'), 'showRelations'),
      check(tr('Show sketch dimensions'), 'showDimensions'),
      check(tr('Rotate the view normal to the sketch plane when editing a sketch'), 'autoNormalTo'))],
  };

  const navigation: Page = {
    id: 'navigation', label: tr('Navigation'), icon: 'camera', group: tr('Input'), title: tr('Navigation'),
    brief: tr('How the mouse drives the camera.'),
    terms: ['navigation', 'zoom', 'wheel', 'mouse'],
    rows: [h('div', { class: 'prefs-sec' }, h('h3', {}, icon('camera', 16), tr('Camera')),
      check(tr('Reverse mouse wheel zoom direction'), 'invertZoom'))],
  };

  const shortcuts: Page = {
    id: 'shortcuts', label: tr('Shortcuts'), icon: 'keyboard', group: tr('Input'), title: tr('Shortcuts'),
    brief: tr('Every command and the keys that run it.'),
    terms: ['shortcuts', 'keyboard', 'keys'],
    rows: [h('div', { class: 'prefs-sec' }, h('h3', {}, icon('keyboard', 16), tr('Keyboard')),
      h('p', { class: 'prefs-note' }, tr('Shortcuts are fixed in this build; the list shows every command with its keys.')),
      h('button', { class: 'btn small', type: 'button', onclick: () => app.commands.run('shortcuts') }, icon('keyboard', 14), tr('Show the shortcut list')))],
  };

  const assistant: Page = {
    id: 'assistant', label: tr('Assistant'), icon: 'assistant', group: tr('Extensions'), title: tr('Assistant'),
    brief: tr('The task pane that sketches and edits for you.'),
    terms: ['assistant', 'ai', 'chat'],
    rows: [h('div', { class: 'prefs-sec' }, h('h3', {}, icon('assistant', 16), tr('Assistant')),
      check(tr('Open the assistant pane beside the viewport'), 'openAssistant'),
      note(tr('The assistant sends your instructions and a description of the open design to the AI service; the model itself stays on this computer.')),
      h('button', { class: 'btn small', type: 'button', onclick: () => app.openTaskPane('assistant') }, icon('assistant', 14), tr('Open the assistant')))],
  };

  const plugins: Page = {
    id: 'plugins', label: tr('Plug-ins'), icon: 'apps', group: tr('Extensions'), title: tr('Plug-ins'),
    brief: tr('Apps that run beside Parametric.'),
    terms: ['plugins', 'apps', 'extensions'],
    rows: [h('div', { class: 'prefs-sec' }, h('h3', {}, icon('apps', 16), tr('Apps')),
      h('p', { class: 'prefs-note' }, tr('Third-party apps open from the Apps button at the top right; they run in their own window and are not installed into Parametric.')))],
  };

  const privacy: Page = {
    id: 'privacy', label: tr('Privacy'), icon: 'lock', group: tr('Extensions'), title: tr('Privacy'),
    brief: tr('What stays on this computer.'),
    terms: ['privacy', 'data', 'reset', 'local'],
    rows: [h('div', { class: 'prefs-sec' }, h('h3', {}, icon('lock', 16), tr('Stored preferences')),
      note(tr('Preferences and part files stay in this browser profile or the desktop data folder. Nothing is uploaded unless you use the assistant, share a part or sign in to the part library.')),
      h('button', { class: 'btn small', type: 'button', onclick: async () => {
        const ok = await confirmDialog(tr('Clear stored preferences?'), tr('Every preference returns to its default; parts are not touched.'), tr('Clear'), true);
        if (!ok) return;
        app.changeSettings({ ...DEFAULT_SETTINGS });
        app.saveSettings();
        setThemeChoice('system');
        try { localStorage.removeItem(PROFILE_KEY); } catch { /* storage unavailable */ }
        profiles = [];
        refreshProfiles();
        syncAll();
        toast({ message: tr('Preferences restored to their defaults'), timeout: 2400 });
      } }, tr('Restore all defaults')))],
  };

  const pages = [general, appearance, layout, graphics, design, sketch, navigation, shortcuts, assistant, plugins, privacy];

  // ---------- rail ----------
  let current = general;
  let shown: Page | null = null;
  const navButtons = new Map<string, HTMLButtonElement>();
  const groupList: string[] = [...new Set(pages.map((p) => p.group ?? ''))];
  const nav = h('nav', { class: 'prefs-nav', role: 'tablist', 'aria-label': tr('Preference categories'), 'aria-orientation': 'vertical' });
  const groupEls = new Map<string, HTMLElement>();
  for (const g of groupList) {
    if (g) {
      const el = h('div', { class: 'prefs-group', role: 'presentation' }, g);
      groupEls.set(g, el);
      nav.append(el);
    }
    for (const p of pages.filter((x) => (x.group ?? '') === g)) {
      const b = h('button', { class: 'prefs-tab', type: 'button', role: 'tab', 'aria-selected': 'false' },
        icon(p.icon, 16), h('span', {}, p.label)) as HTMLButtonElement;
      b.addEventListener('click', () => select(p));
      navButtons.set(p.id, b);
      nav.append(b);
    }
  }
  const profileRow = h('div', { class: 'prefs-rail-profile' },
    h('span', { class: 'field-label' }, tr('Configuration')), profileSelect);
  nav.append(profileRow);

  // ---------- page pane ----------
  const pageHead = h('div', { class: 'prefs-head' });
  const pane = h('div', { class: 'prefs-main', role: 'tabpanel' });

  const select = (p: Page) => {
    current = p;
    shown = p;
    for (const [id, b] of navButtons) b.setAttribute('aria-selected', String(id === p.id));
    pageHead.replaceChildren(
      h('h3', {}, p.title),
      h('p', { class: 'prefs-brief' }, p.brief));
    pane.replaceChildren(pageHead, ...p.rows);
    pane.scrollTop = 0;
  };

  const search = h('input', {
    class: 'prefs-search', type: 'search', placeholder: tr('Search settings'),
    'aria-label': tr('Search settings'),
  }) as HTMLInputElement;
  const searchIcon = h('span', { class: 'prefs-search-ic' }, icon('search', 16));

  const filter = () => {
    const q = search.value.trim().toLowerCase();
    for (const p of pages) {
      const hit = !q || `${p.label} ${p.title} ${p.brief} ${p.terms.join(' ')}`.toLowerCase().includes(q);
      navButtons.get(p.id)!.hidden = !hit;
    }
    // Group captions with nothing left under them would just be clutter.
    for (const [g, el] of groupEls) {
      el.hidden = pages.filter((p) => (p.group ?? '') === g).every((p) => navButtons.get(p.id)!.hidden);
    }
    const any = pages.some((p) => !navButtons.get(p.id)!.hidden);
    if (!any) {
      pane.replaceChildren(pageHead, h('p', { class: 'prefs-note' }, tr('No settings match your search.')));
      shown = null;
      return;
    }
    if (navButtons.get(current.id)!.hidden) {
      const next = pages.find((p) => !navButtons.get(p.id)!.hidden);
      if (next) select(next);
    } else if (shown !== current) {
      select(current);
    }
  };
  search.addEventListener('input', filter);

  const body = h('div', { class: 'prefs' },
    h('div', { class: 'prefs-top' }, h('div', { class: 'prefs-search-box' }, searchIcon, search)),
    h('div', { class: 'prefs-cols' }, nav, pane));
  refreshProfiles();

  // Refresh the visible controls without mistaking the write for a user edit.
  let refreshing = false;
  const syncAll = () => {
    refreshing = true;
    for (const f of syncing) f();
    refreshing = false;
    markDirty();
  };

  let applyButton: HTMLButtonElement | null = null;
  const markDirty = () => {
    if (!applyButton) return;
    applyButton.disabled = currentKey() === baseline;
  };
  // Any setting (including one that arrives from the account) updates Apply.
  const offSettings = app.onSettingsChange(() => { if (!refreshing) syncAll(); else markDirty(); });

  const revert = () => {
    app.changeSettings({ ...origin });
    setThemeChoice(originTheme);
    app.saveSettings();
  };

  const res = await showDialog({
    title: tr('Preferences'),
    className: 'prefs-dialog',
    body,
    buttons: [
      { label: tr('Restore this page'), value: 'reset', left: true },
      { label: tr('Cancel'), value: 'cancel' },
      { label: tr('Apply'), value: 'apply', disabled: true },
      { label: tr('OK'), value: 'ok', primary: true },
    ],
    onReady: (_close, dialog) => {
      applyButton = dialog.querySelector<HTMLButtonElement>('.dialog-foot [data-value="apply"]');
      markDirty();
      select(general);
      refreshProfiles();
      // Keep the search box reachable with the shortcut the dialog advertises.
      dialog.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); search.focus(); search.select(); }
      });
    },
    onAction: (value) => {
      if (value === 'reset') {
        const keys = resetKeys(current.id);
        const patch: Partial<Settings> = {};
        for (const k of keys) (patch as Record<string, unknown>)[k] = (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[k];
        set(patch);
        if (current.id === 'appearance') setThemeChoice('system');
        syncAll();
        return false;
      }
      if (value === 'cancel') { revert(); return true; }
      app.saveSettings();
      // Apply moves the point Cancel returns to, so applied changes survive.
      Object.assign(origin, app.settings);
      originTheme = getThemeChoice();
      baseline = currentKey();
      markDirty();
      // Apply saves but keeps the dialog open, so the next change can be made
      // without reopening Preferences; only OK closes.
      return value === 'ok';
    },
  });
  offSettings();
  // Esc, the title-bar close button and a click on the backdrop all close the
  // dialog without an action; settings apply live, so they have to be put back.
  if (res === null) revert();
}

/** Which setting keys belong to a page, for Restore this page. */
function resetKeys(page: string): (keyof Settings)[] {
  switch (page) {
    case 'appearance': return [];
    case 'layout': return ['openAssistant', 'showTimeline'];
    case 'graphics': return ['quality', 'showViewCube', 'showGrid', 'showPlanes', 'showOrigin', 'showSketches'];
    case 'design': return ['defaultUnits'];
    case 'sketch': return ['showRelations', 'showDimensions', 'autoNormalTo'];
    case 'navigation': return ['invertZoom'];
    case 'general': return ['startup', 'reopenLast'];
    case 'assistant': return ['openAssistant'];
    default: return [];
  }
}








