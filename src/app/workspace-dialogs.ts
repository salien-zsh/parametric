// Project manager, parameter configurations and reusable part library.

import type { AssemblyJoint, Feature, ParameterConfiguration, PartDocument } from '../model/types';
import { configurationVariables } from '../model/document';
import { uniqueId } from '../model/ids';
import { evaluateVariables } from '../model/expr';
import type { FileEntry } from '../platform/files';
import { deletePart, download, listParts, safeName } from '../platform/files';
import {
  activeProjectId, assignPartToProject, chooseLocalProjectFolder, createLocalProject, createLocalProjectOnDisk, deleteLocalProject, deleteResource,
  listProjectParts, localPartKey, localProjects, projectForPart, projectPartCounts, publishResource,
  readResource, renameLocalProject, resourceEntries, setActiveProject, setLocalProjectAutoSave, setLocalProjectPath,
  type PublishResourceInput,
} from '../platform/workspace-library';
import { LIBRARY_FAMILIES, addUserFamily, findFamily, libraryStatistics, parseCsvFamily, removeUserFamily } from '../resources/library';
import type { LibraryFamily, LibraryParamKind, LibraryRow } from '../resources/library';
import { h } from '../ui/dom';
import { checkbox } from './pm';
import { icon } from '../ui/icons';
import { confirmDialog, promptDialog, showDialog, toast } from '../ui/overlay';
import type { App } from './app';
import type { FileOps } from './fileops';
import { tr } from '../i18n';

const localOnly = (parts: FileEntry[]) => parts.filter((p) => p.location.type === 'local');
/** Family preview canvases survive dialog reopens. */
const FAMILY_PREVIEW_CACHE = new Map<string, HTMLCanvasElement>();
const formatDate = (value: number) => value ? new Date(value).toLocaleDateString() : '';

/** New project dialog: name it, optionally pick the folder that holds it. */
export async function chooseNewProjectDialog(app: App): Promise<{ name: string; root?: string } | null> {
  let root: string | null = null;
  const name = h('input', { class: 'input', placeholder: tr("Project name"), 'aria-label': tr("Project name") }) as HTMLInputElement;
  const folder = h('div', { class: 'field-label grow' }, root ?? tr("Documents/Parametric Projects (default)"));
  const choose = h('button', { class: 'btn small', type: 'button' }, icon('open', 14), tr("Choose Folder"));
  choose.addEventListener('click', async () => {
    try {
      const picked = await chooseLocalProjectFolder();
      if (picked) { root = picked.path; folder.textContent = root; }
    } catch {
      toast({ kind: 'warning', message: tr("Project folders are only available in the desktop app.") });
    }
  });
  const res = await showDialog({
    title: tr("New Project"),
    signal: app.documentSignal,
    body: [
      h('p', { class: 'field-label' }, tr("Name the project; its folder is created with the same name.")),
      name,
      h('div', { class: 'row' }, choose, folder),
    ],
    buttons: [{ label: tr("Cancel"), value: 'cancel' }, { label: tr("Create"), value: 'ok', primary: true }],
  });
  if (res !== 'ok') return null;
  const clean = name.value.trim();
  if (!clean) {
    toast({ kind: 'warning', message: tr("Enter a project name.") });
    return null;
  }
  return { name: clean, root: root ?? undefined };
}


export async function configurationsDialog(app: App) {
  const signal = app.documentSignal;
  const baseVariables = structuredClone(app.store.doc.variables);
  if (!baseVariables.length) {
    toast({ kind: 'warning', message: tr("Create at least one fx parameter before adding configurations.") });
    return;
  }
  const features: Feature[] = app.store.doc.features.filter((f) => f.type !== 'import' && f.type !== 'axis' && f.type !== 'point');
  const rows = structuredClone(app.store.doc.configurations ?? []);
  let active: string | null = app.store.doc.activeConfiguration ?? null;
  let selected: string | null = rows.find((c) => c.id === active)?.id ?? rows[0]?.id ?? null;
  const activeSelect = h('select', { class: 'input', 'aria-label': tr("Active configuration") }) as HTMLSelectElement;
  const nameInput = h('input', { class: 'input', spellcheck: 'false', 'aria-label': tr("Configuration name") }) as HTMLInputElement;
  const paramTable = h('table', { class: 'table configs-table' });
  const featureTable = h('table', { class: 'table configs-table configs-features' });
  const paramsTitle = h('h3', { class: 'configs-h' }, tr("Parameter overrides"));
  const featuresTitle = h('h3', { class: 'configs-h' }, tr("Feature suppression"));
  const empty = h('p', { class: 'configs-empty' }, tr("No configurations yet. Add one to vary parameters and suppress features without changing the base part."));
  const summary = h('div', { class: 'field-label' });
  const err = h('div', { class: 'field-label', role: 'alert', style: { color: 'var(--danger)' } });

  const selectedRow = () => rows.find((c) => c.id === selected) ?? null;
  const suppressedOf = (c: ParameterConfiguration) => new Set(c.suppressed ?? []);

  const draw = () => {
    activeSelect.textContent = '';
    activeSelect.append(h('option', { value: '' }, tr("Base configuration")));
    for (const c of rows) activeSelect.append(h('option', { value: c.id }, c.name || tr("Configuration")));
    activeSelect.value = active ?? '';
    nameInput.value = selectedRow()?.name ?? '';
    nameInput.disabled = !selectedRow();

    paramTable.textContent = '';
    paramTable.append(h('thead', {}, h('tr', {},
      h('th', {}, tr("Parameter")),
      h('th', {}, tr("Base")),
      ...rows.map((c) => h('th', { class: 'configs-col' }, c.name || tr("Configuration"))),
    )));
    const body = h('tbody');
    for (const variable of baseVariables) {
      const cells: HTMLElement[] = [h('td', {}, variable.name), h('td', { class: 'num configs-base' }, variable.expr)];
      for (const config of rows) {
        const input = h('input', {
          class: 'input', value: config.overrides[variable.id] ?? '', spellcheck: 'false', placeholder: tr("Inherit"),
          'aria-label': tr("Value of {0} in {1}", [variable.name, config.name]),
        }) as HTMLInputElement;
        input.addEventListener('input', () => {
          if (input.value.trim()) config.overrides[variable.id] = input.value.trim();
          else delete config.overrides[variable.id];
          updateSummary();
        });
        cells.push(h('td', {}, input));
      }
      body.append(h('tr', {}, ...cells));
    }
    paramTable.append(body);

    featureTable.textContent = '';
    featureTable.append(h('thead', {}, h('tr', {},
      h('th', {}, tr("Feature")),
      ...rows.map((c) => h('th', { class: 'configs-col' }, c.name || tr("Configuration"))),
    )));
    const fbody = h('tbody');
    for (const feature of features) {
      const cells: HTMLElement[] = [h('td', {}, feature.name || feature.type)];
      for (const config of rows) {
        const box = h('input', {
          type: 'checkbox', checked: suppressedOf(config).has(feature.id),
          'aria-label': tr("Suppress {0} in {1}", [feature.name || feature.type, config.name]),
        }) as HTMLInputElement;
        box.addEventListener('change', () => {
          const off = new Set(config.suppressed ?? []);
          if (box.checked) off.add(feature.id); else off.delete(feature.id);
          if (off.size) config.suppressed = [...off]; else delete config.suppressed;
          updateSummary();
        });
        cells.push(h('td', { class: 'configs-check' }, box));
      }
      fbody.append(h('tr', {}, ...cells));
    }
    featureTable.append(fbody);

    const has = rows.length > 0;
    empty.hidden = has;
    paramTable.hidden = !has;
    featureTable.hidden = !has || features.length === 0;
    paramsTitle.hidden = !has;
    featuresTitle.hidden = !has || features.length === 0;
    updateSummary();
  };

  const updateSummary = () => {
    const row = selectedRow();
    if (!row) { summary.textContent = tr("Choose a configuration to edit its overrides."); return; }
    const overrides = Object.keys(row.overrides).length;
    const off = (row.suppressed ?? []).length;
    summary.textContent = tr("{0}: {1} override(s), {2} suppressed feature(s).", [row.name, overrides, off]);
  };

  activeSelect.addEventListener('change', () => {
    active = activeSelect.value || null;
    if (active) selected = active;
    draw();
  });
  nameInput.addEventListener('change', () => {
    const row = selectedRow();
    if (row) row.name = nameInput.value.trim() || row.name;
    draw();
  });
  const add = h('button', { class: 'btn small', type: 'button' }, icon('plus', 14), tr("Add Configuration"));
  add.addEventListener('click', () => {
    const used = new Set(rows.map((c) => c.id));
    const row: ParameterConfiguration = { id: uniqueId('config-', used), name: tr("Configuration {0}", [rows.length + 1]), overrides: {} };
    rows.push(row);
    selected = row.id;
    active = row.id;
    draw();
    nameInput.focus();
    nameInput.select();
  });
  const duplicate = h('button', { class: 'btn small', type: 'button' }, icon('copy', 14), tr("Duplicate"));
  duplicate.addEventListener('click', () => {
    const source = selectedRow();
    if (!source) return;
    const used = new Set(rows.map((c) => c.id));
    const copy: ParameterConfiguration = {
      id: uniqueId('config-', used), name: `${source.name} Copy`,
      overrides: structuredClone(source.overrides),
      ...(source.suppressed?.length ? { suppressed: structuredClone(source.suppressed) } : {}),
    };
    rows.push(copy);
    selected = copy.id;
    active = copy.id;
    draw();
  });
  const remove = h('button', { class: 'btn danger small', type: 'button' }, icon('trash', 14), tr("Delete Configuration"));
  remove.addEventListener('click', () => {
    const row = selectedRow();
    if (!row) return;
    rows.splice(rows.indexOf(row), 1);
    if (active === row.id) active = rows[0]?.id ?? null;
    selected = active;
    draw();
  });
  draw();

  const v = await showDialog({
    title: tr("Configurations"),
    wide: true,
    signal,
    className: 'configs-dialog',
    body: [
      h('div', { class: 'row configs-toolbar' },
        h('label', { class: 'field-label' }, tr("Active")),
        h('div', { class: 'configs-active' }, activeSelect),
        h('div', { class: 'grow' }),
        h('label', { class: 'field-label' }, tr("Name")),
        nameInput, add, duplicate, remove),
      empty,
      h('div', { class: 'configs-scroll' }, paramsTitle, paramTable, featuresTitle, featureTable),
      summary,
      err,
      h('p', { class: 'field-label' }, tr("Each configuration can override any fx parameter with a value or expression, and suppress features for that configuration only. Empty cells inherit the base part.")),
    ],
    buttons: [{ label: tr("Cancel"), value: 'cancel' }, { label: tr("Apply"), value: 'ok', primary: true }],
    onAction: (action) => {
      if (action !== 'ok') return;
      if (!rows.length) { err.textContent = tr("Add at least one configuration."); return false; }
      if (new Set(rows.map((c) => c.name.trim())).size !== rows.length || rows.some((c) => !c.name.trim())) {
        err.textContent = tr("Configuration names must be unique and not empty."); return false;
      }
      for (const c of rows) {
        const preview = { ...app.store.doc, configurations: rows, activeConfiguration: c.id };
        const { errors } = evaluateVariables(configurationVariables(preview));
        if (errors.size) {
          const [key, message] = [...errors][0];
          err.textContent = tr("Configuration {0}: {1} {2}", [c.name, key, message]);
          return false;
        }
      }
      return;
    },
  });
  if (v !== 'ok' || signal.aborted) return;
  app.store.change(tr("Update configurations"), (doc) => {
    doc.configurations = rows;
    doc.activeConfiguration = active;
  });
  app.sketchEditor?.resolve();
}

export interface SaveProjectChoice {
  projectId: string | null;
}

export interface SavePartChoice {
  name: string;
  projectId: string | null;
}

/** Save card: part name on the first row, the current project (changeable) on the second. */
export async function savePartDialog(app: App, initialName: string, title = tr("Save Part")): Promise<SavePartChoice | undefined> {
  const projects = localProjects();
  let selected = activeProjectId();
  const currentKey = app.location?.type === 'local' ? localPartKey(app.location) : '';
  const assigned = currentKey ? projectForPart(currentKey) : null;
  if (assigned) selected = assigned;
  const name = h('input', { class: 'input', value: initialName, 'aria-label': tr("Part name"), placeholder: tr("Part name") }) as HTMLInputElement;
  const project = h('select', { class: 'input', 'aria-label': tr("Project") }) as HTMLSelectElement;
  project.append(h('option', { value: '' }, tr("Browser storage (no project)")));
  for (const p of projects) {
    const option = h('option', { value: p.id, title: p.path ?? tr("Browser project") }, p.name) as HTMLOptionElement;
    project.append(option);
  }
  if (!selected || !projects.some((p) => p.id === selected)) selected = null;
  project.value = selected ?? '';
  const res = await showDialog({
    title,
    signal: app.documentSignal,
    body: [
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Part name")), name),
      h('div', { class: 'pm-field' }, h('span', { class: 'field-label' }, tr("Project")), project),
      h('div', { class: 'hint' }, tr("Parts are stored locally. The current project is selected; choose another project to save there.")),
    ],
    buttons: [{ label: tr("Cancel"), value: 'cancel' }, { label: tr("OK"), primary: true, value: 'ok' }],
    onAction: (value) => (value === 'ok' && !name.value.trim() ? false : undefined),
  });
  if (res !== 'ok') return undefined;
  return { name: name.value.trim(), projectId: project.value || null };
}

/** Local project chooser shown when a part without a location is saved. */
export async function chooseSaveProjectDialog(app: App): Promise<SaveProjectChoice | undefined> {
  let projects = localProjects();
  let selected: string | null = activeProjectId();
  const list = h('div', { class: 'file-list', role: 'radiogroup', 'aria-label': tr("Project") });
  const draw = () => {
    projects = localProjects();
    list.textContent = '';
    const row = (id: string | null, label: string, meta: string) => {
      const b = h('button', {
        class: 'file-item', type: 'button', role: 'radio', 'aria-checked': String(selected === id), 'aria-label': label,
      }, icon(id ? 'files' : 'device', 16), h('span', { class: 'txt' }, h('span', { class: 'n' }, label), h('span', { class: 'meta' }, meta)));
      if (selected === id) b.style.borderColor = 'var(--accent)';
      b.addEventListener('click', () => { selected = id; draw(); });
      return b;
    };
    list.append(row(null, tr("Browser storage (no project)"), tr("Saved in this browser only")));
    for (const p of projects) list.append(row(p.id, p.name, p.path ?? tr("Browser project")));
  };
  const name = h('input', { class: 'input', placeholder: tr("New project name"), 'aria-label': tr("New project name") }) as HTMLInputElement;
  const add = h('button', { class: 'btn small', type: 'button' }, icon('plus', 14), tr("Create Project"));
  add.addEventListener('click', async () => {
    const project = await createLocalProjectOnDisk(name.value.trim() || tr("Untitled Project"));
    name.value = '';
    selected = project.id;
    draw();
  });
  draw();
  const res = await showDialog({
    title: tr("Save to project"),
    wide: true,
    signal: app.documentSignal,
    body: [
      h('p', { class: 'field-label' }, tr("Parts are stored locally. Choose a project so this part appears in it.")),
      list,
      h('div', { class: 'pm-new' }, name, add),
    ],
    buttons: [{ label: tr("Cancel"), value: 'cancel' }, { label: tr("Save"), primary: true, value: 'ok' }],
  });
  if (res !== 'ok') return undefined;
  return { projectId: selected };
}

export async function projectManagerDialog(app: App, files: FileOps, onPartOpened?: () => void) {
  let selectedProject = '__all';
  let closeDialog: ((value: string | null) => void) | null = null;
  const projectList = h('div', { class: 'file-list' });
  const partHost = h('div', { class: 'pm-parts' });
  const name = h('input', { class: 'input', placeholder: tr("New project name"), 'aria-label': tr("New project name") }) as HTMLInputElement;
  const folderPath = h('div', { class: 'field-label', style: { flex: '1', minWidth: '180px' } }, tr("No local folder selected"));
  const status = h('div', { class: 'field-label', role: 'status' });
  let entries: FileEntry[] = [];
  let folderEntries: FileEntry[] = [];
  let newProjectPath: string | null = null;
  let selectionTimer = 0;

  const openPart = async (entry: FileEntry) => {
    closeDialog?.(null);
    onPartOpened?.();
    await files.openLocation(entry.location, entry.name);
  };

  const draw = () => {
    const projects = localProjects();
    const counts = projectPartCounts();
    const currentProjectId = activeProjectId();
    const unassigned = entries.filter((p) => { const key = localPartKey(p.location); return !!key && !projectForPart(key); }).length;
    projectList.textContent = '';
    const item = (id: string, label: string, count: number) => {
      const current = id === currentProjectId;
      const b = h('button', { class: 'file-item', type: 'button', 'aria-pressed': String(selectedProject === id), title: id.startsWith('__') ? '' : tr("Double-click to make this the current project") },
        icon('files', 16), h('span', { class: 'txt' }, h('span', { class: 'n' }, current ? `${label} · ${tr("Current")}` : label), h('span', { class: 'meta' }, tr("{0} part(s)", [count]))));
      b.addEventListener('click', (event) => {
        clearTimeout(selectionTimer);
        if (event.detail > 1 && !id.startsWith('__')) {
          setActiveProject(id);
          selectedProject = id;
          void reload();
          return;
        }
        selectionTimer = window.setTimeout(() => {
          selectedProject = id;
          void reload();
        }, 220);
      });
      b.addEventListener('dblclick', () => {
        clearTimeout(selectionTimer);
        if (!id.startsWith('__')) {
          setActiveProject(id);
          selectedProject = id;
          void reload();
        }
      });
      if (selectedProject === id) b.style.borderColor = 'var(--accent)';
      if (current) b.style.background = 'var(--accent-weak)';
      return b;
    };
    projectList.append(
      item('__all', tr("All Local Parts"), entries.length),
      item('__unassigned', tr("Unassigned"), unassigned),
      ...projects.map((p) => item(p.id, p.name, counts[p.id] ?? 0)),
    );

    const browserVisible = entries.filter((entry) => {
      const key = localPartKey(entry.location);
      if (!key) return false;
      const project = projectForPart(key);
      if (selectedProject === '__all') return true;
      if (selectedProject === '__unassigned') return !project;
      return project === selectedProject;
    });
    const project = projects.find((p) => p.id === selectedProject);
    const visible = selectedProject === project?.id && project.path ? [...browserVisible, ...folderEntries] : browserVisible;
    partHost.textContent = '';
    const title = h('h3', { class: 'pm-title' }, project?.name ?? (selectedProject === '__unassigned' ? tr("Unassigned") : tr("All Local Parts")));
    const actions = h('div', { class: 'pm-actions' },
      project && project.id !== activeProjectId() ? h('button', {
        class: 'btn primary small', type: 'button', onclick: () => { setActiveProject(project.id); draw(); },
      }, icon('check', 14), tr("Set as Current Project")) : null,
      project && project.id === activeProjectId() ? h('button', {
        class: 'btn small', type: 'button', onclick: async () => {
          closeDialog?.(null);
          onPartOpened?.();
          setActiveProject(project.id);
          await files.newPart();
        },
      }, icon('new', 14), tr("New part")) : null,
      project ? h('button', {
        class: 'btn small', type: 'button', onclick: async () => {
          const next = await promptDialog(tr("Rename Project"), tr("Project name"), project.name, (value) => value.trim() ? null : tr("Enter a project name."), app.documentSignal);
          if (next?.trim()) { renameLocalProject(project.id, next); draw(); }
        },
      }, icon('edit', 14), tr("Rename")) : null,
      project ? h('button', {
        class: 'btn small', type: 'button', onclick: async () => {
          try {
            const folder = await chooseLocalProjectFolder();
            if (folder) {
              setLocalProjectPath(project.id, folder.path);
              folderEntries = await listProjectParts({ ...project, path: folder.path });
              draw();
            }
          } catch (e) {
            toast({ kind: 'error', message: (e as Error).message });
          }
        },
      }, icon('open', 14), project.path ? tr("Change Folder") : tr("Choose Folder")) : null,
      project ? h('label', { class: 'check' },
        h('input', {
          type: 'checkbox', checked: project.autoSave === true,
          onchange: (e: Event) => { setLocalProjectAutoSave(project.id, (e.target as HTMLInputElement).checked); draw(); },
        }),
        h('span', {}, tr("Auto-save changes"))) : null,
      project ? h('button', {
        class: 'btn danger small', type: 'button', onclick: async () => {
          if (!(await confirmDialog(tr("Delete Project"), tr("Delete project \"{0}\"? Its parts remain in this browser.", [project.name]), tr("Delete"), true, app.documentSignal))) return;
          deleteLocalProject(project.id);
          selectedProject = '__all';
          draw();
        },
      }, icon('trash', 14), tr("Delete")) : null);
    partHost.append(h('div', { class: 'pm-project-head' }, title, actions));
    const table = h('table', { class: 'table' }, h('thead', {}, h('tr', {},
      h('th', {}, tr("Part")), h('th', {}, tr("Project")), h('th', {}, tr("Modified")), h('th', {}, tr("Actions")),
    )));
    const body = h('tbody');
    if (project) partHost.append(h('div', { class: 'field-label' }, project.id === activeProjectId() ? tr("Current project") : tr("Double-click the project to make it current")));
    if (project?.path) partHost.append(h('div', { class: 'field-label' }, tr("Project folder: {0}", [project.path])));
    for (const entry of visible) {
      const key = localPartKey(entry.location);
      const select = h('select', { class: 'input', 'aria-label': tr("Project for {0}", [entry.name]) }) as HTMLSelectElement;
      if (key) {
        select.append(h('option', { value: '' }, tr("Unassigned")), ...projects.map((p) => h('option', { value: p.id }, p.name)));
        select.value = projectForPart(key) ?? '';
        select.addEventListener('change', () => { assignPartToProject(key, select.value || null); draw(); });
      } else {
        select.append(h('option', {}, tr("Project Folder")));
        select.disabled = true;
      }
      const open = h('button', { class: 'btn small', type: 'button' }, icon('open', 14), tr("Open"));
      open.addEventListener('click', () => void openPart(entry));
      const del = h('button', { class: 'btn danger small', type: 'button' }, icon('trash', 14), tr("Delete"));
      del.addEventListener('click', async () => {
        if (!(await confirmDialog(tr("Delete Part"), tr("Delete \"{0}\" from this browser? This cannot be undone.", [entry.name]), tr("Delete"), true, app.documentSignal))) return;
        await deletePart(entry.location);
        entries = entries.filter((p) => p !== entry);
        folderEntries = folderEntries.filter((p) => p !== entry);
        draw();
      });
      body.append(h('tr', {}, h('td', { class: 'pm-part' }, entry.name), h('td', {}, select), h('td', {}, formatDate(entry.modified)), h('td', { class: 'actions' }, open, ' ', del)));
    }
    if (!visible.length) body.append(h('tr', {}, h('td', { colspan: '4' }, tr("No parts in this project."))));
    table.append(body);
    partHost.append(h('div', { class: 'pm-table-scroll' }, table));
    status.textContent = tr("{0} local part(s). Projects organise browser parts and can also open a desktop project folder.", [entries.length + folderEntries.length]);
  };

  const add = h('button', { class: 'btn small', type: 'button' }, icon('plus', 14), tr("Create Project"));
  add.addEventListener('click', async () => {
    const project = newProjectPath
      ? createLocalProject(name.value || tr("Untitled Project"), newProjectPath)
      : await createLocalProjectOnDisk(name.value || tr("Untitled Project"));
    name.value = '';
    newProjectPath = null;
    folderPath.textContent = tr("No local folder selected");
    selectedProject = project.id;
    void reload();
  });
  const chooseFolder = h('button', { class: 'btn small', type: 'button' }, icon('open', 14), tr("Choose Local Folder"));
  chooseFolder.addEventListener('click', async () => {
    try {
      const folder = await chooseLocalProjectFolder();
      if (!folder) return;
      newProjectPath = folder.path;
      folderPath.textContent = folder.path;
      if (!name.value.trim()) name.value = folder.name;
    } catch (e) {
      toast({ kind: 'error', message: (e as Error).message });
    }
  });
  const reload = async () => {
    entries = localOnly(await listParts());
    const project = localProjects().find((p) => p.id === selectedProject);
    try {
      folderEntries = project?.path ? await listProjectParts(project) : [];
    } catch (e) {
      folderEntries = [];
      toast({ kind: 'warning', message: (e as Error).message });
    }
    draw();
  };
  const refresh = h('button', { class: 'btn small', type: 'button' }, icon('files', 14), tr("Refresh"));
  refresh.addEventListener('click', () => void reload());
  const openDocumentTool = (command: string) => {
    closeDialog?.(null);
    app.commands.run(command);
  };
  const paramsBtn = h('button', { class: 'btn small', type: 'button' }, icon('equations', 14), tr("Parameters..."));
  paramsBtn.addEventListener('click', () => openDocumentTool('parameters'));
  const configBtn = h('button', { class: 'btn small', type: 'button' }, icon('files', 14), tr("Configurations..."));
  configBtn.addEventListener('click', () => openDocumentTool('configurations'));
  const documentTools = h('div', { class: 'row' },
    h('span', { class: 'field-label' }, tr("Current part")),
    paramsBtn, configBtn,
  );
  await reload();
  await showDialog({
    title: tr("Local Project Manager"),
    wide: true,
    signal: app.documentSignal,
    body: [
      documentTools,
      h('div', { class: 'row pm-new' }, name, chooseFolder, folderPath, add, refresh),
      h('div', { class: 'pm-split' }, projectList, partHost),
      status,
    ],
    buttons: [{ label: tr("Close"), value: 'close', primary: true }],
    onReady: (close) => { closeDialog = close; },
  });
}

async function publishDialog(app: App): Promise<boolean> {
  const doc = app.store.doc;
  if (!doc.variables.length && !(doc.configurations?.length)) {
    toast({ kind: 'error', message: tr("Add fx parameters or a configuration before publishing this part to the library.") });
    return false;
  }
  const name = h('input', { class: 'input', value: doc.name, 'aria-label': tr("Library part name") }) as HTMLInputElement;
  const category = h('input', { class: 'input', value: tr("General"), 'aria-label': tr("Library category") }) as HTMLInputElement;
  const description = h('textarea', { class: 'input', rows: '3', 'aria-label': tr("Library description") }) as HTMLTextAreaElement;
  const err = h('div', { class: 'field-label', role: 'alert', style: { color: 'var(--danger)' } });
  const result = await showDialog({
    title: tr("Publish to Part Library"),
    signal: app.documentSignal,
    body: [
      h('label', { class: 'field-label' }, tr("Part name")), name,
      h('label', { class: 'field-label' }, tr("Category")), category,
      h('label', { class: 'field-label' }, tr("Description")), description,
      h('p', {}, tr("The library stores this parameterized part with its fx parameters and configurations.")),
      err,
    ],
    buttons: [{ label: tr("Cancel"), value: 'cancel' }, { label: tr("Publish"), value: 'ok', primary: true }],
    onAction: (value) => {
      if (value === 'ok' && !name.value.trim()) { err.textContent = tr("Enter a part name."); return false; }
    },
  });
  if (result !== 'ok') return false;
  try {
    const input: PublishResourceInput = { name: name.value, category: category.value, description: description.value };
    await publishResource(doc, input);
    toast({ kind: 'success', message: tr("\"{0}\" was published to the part library.", [name.value.trim()]) });
    return true;
  } catch (e) {
    toast({ kind: 'error', message: (e as Error).message });
    return false;
  }
}

export async function publishCurrentPart(app: App): Promise<boolean> {
  return publishDialog(app);
}

/** Imports a CSV family table, generated by an existing standard family. */
export async function importLibraryDialog(app: App): Promise<boolean> {
  const templates = LIBRARY_FAMILIES.filter((f) => !f.id.startsWith('user-'));
  const name = h('input', { class: 'input', placeholder: tr("Family name"), 'aria-label': tr("Library family name") }) as HTMLInputElement;
  const standard = h('input', { class: 'input', placeholder: tr("Standard"), 'aria-label': tr("Family standard") }) as HTMLInputElement;
  const template = h('select', { class: 'input', 'aria-label': tr("CSV template") }) as HTMLSelectElement;
  for (const f of templates) template.append(h('option', { value: f.id }, `${f.standard} — ${f.name}`));
  const file = h('input', { type: 'file', accept: '.csv,text/csv', 'aria-label': tr("CSV file") }) as HTMLInputElement;
  const status = h('div', { class: 'field-label', role: 'status' }, tr("Choose a template and a CSV file."));
  let text: string | null = null;
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (!f) { text = null; status.textContent = tr("Choose a template and a CSV file."); return; }
    try {
      text = await f.text();
      status.textContent = tr("{0} loaded: {1} bytes.", [f.name, String(text.length)]);
    } catch (e) {
      text = null;
      status.textContent = (e as Error).message;
    }
  });
  const res = await showDialog({
    title: tr("Import CSV Library"),
    signal: app.documentSignal,
    body: [
      h('p', { class: 'field-label' }, tr("The CSV needs a designation column and one column per template parameter (keys or labels).")),
      name, standard, h('div', { class: 'row' }, template, file), status,
    ],
    buttons: [{ label: tr("Cancel"), value: 'cancel' }, { label: tr("Import"), value: 'ok', primary: true }],
  });
  if (res !== 'ok') return false;
  if (!name.value.trim()) { toast({ kind: 'warning', message: tr("Enter a family name.") }); return false; }
  if (!text) { toast({ kind: 'warning', message: tr("Choose a CSV file.") }); return false; }
  const t = findFamily(template.value);
  if (!t) return false;
  const parsed = parseCsvFamily(text, t);
  if (parsed.error) { toast({ kind: 'error', message: parsed.error }); return false; }
  const family = addUserFamily({ name: name.value, standard: standard.value, category: t.category, templateId: t.id, rows: parsed.rows });
  if (!family) { toast({ kind: 'error', message: tr("The family could not be imported.") }); return false; }
  toast({ kind: 'success', message: tr("Imported {0} with {1} row(s).", [family.name, String(parsed.rows.length)]) });
  return true;
}

export async function resourceCenterDialog(app: App, files: FileOps, onPartOpened?: () => void) {
  let mode: 'standard' | 'published' = 'standard';
  let query = '';
  // Standards are the top-level catalogue here: GB, JB/T, HG/T, ISO, DIN and
  // EN each own a category list, and each family carries its concrete standard
  // number in the third selector.
  const JB_T = ['JB', 'T'].join('/');
  const HG_T = ['HG', 'T'].join('/');
  const standardSystemOf = (standard: string): string => {
    const prefix = (/^[A-Z]+/.exec(standard.trim().toUpperCase())?.[0] ?? '').trim();
    if (prefix === 'JB') return JB_T;
    if (prefix === 'HG') return HG_T;
    return prefix;
  };
  const STANDARD_SYSTEM_ORDER = ['GB', JB_T, HG_T, 'ISO', 'DIN', 'EN', 'ASME'];
  const standardSystems = (): string[] => [...new Set(LIBRARY_FAMILIES.map((f) => standardSystemOf(f.standard)))].filter(Boolean)
    .sort((a, b) => {
      const ia = STANDARD_SYSTEM_ORDER.indexOf(a), ib = STANDARD_SYSTEM_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    });
  const STATE_KEY = 'parametric:library-state';
  const savedState = (() => { try { return JSON.parse(localStorage.getItem(STATE_KEY) || '{}') as { category?: string; familyId?: string; standard?: string; system?: string; sizesCollapsed?: boolean }; } catch { return {}; } })();
  let category = typeof savedState.category === 'string' ? savedState.category : '';
  let publishedCategory = '';
  let familyId = LIBRARY_FAMILIES[0].id;
  let systemFilter = typeof savedState.system === 'string' ? savedState.system : '';
  if (typeof savedState.familyId === 'string') {
    const savedFamily = findFamily(savedState.familyId);
    if (savedFamily && (!category || savedFamily.category === category)) {
      familyId = savedFamily.id;
      if (!systemFilter) systemFilter = standardSystemOf(savedFamily.standard);
    }
  }
  let favoritesOnly = false;
  const FAV_KEY = 'parametric:library-favorites';
  const favorites = (() => { try { const v = JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); return new Set<string>(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []); } catch { return new Set<string>(); } })();
  const saveFavorites = () => { try { localStorage.setItem(FAV_KEY, JSON.stringify([...favorites])); } catch { /* storage unavailable */ } };
  const RECENT_KEY = 'parametric:library-recent';
  const recent = (() => { try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return new Set<string>(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []); } catch { return new Set<string>(); } })();
  const recordRecent = (id: string) => {
    recent.delete(id); recent.add(id);
    while (recent.size > 8) { const first = recent.values().next().value as string | undefined; if (first === undefined) break; recent.delete(first); }
    try { localStorage.setItem(RECENT_KEY, JSON.stringify([...recent])); } catch { /* storage unavailable */ }
  };
  let recentOnly = false;
  let standardPage = 0;
  let sizesCollapsed = savedState.sizesCollapsed === true;
  let mateKind = '';
  let filterFamilyId = '';
  const columnFilters = new Map<string, string>();
  let compareFamilyId = '';
  const compareSizes = new Set<string>();
  let compareOnlyDifferences = false;
  let compareCollapsed = false;
  let sortKey = '';
  let sortDir: 1 | -1 = 1;
  let focusRowKey = '';
  let actionFamily: LibraryFamily | null = null;
  let actionRow: LibraryRow | null = null;
  let lastRowClick = { familyId: '', designation: '', at: 0 };
  const chosenRows = new Map<string, string>();
  const SIZE_KEY = 'parametric:library-size-favorites';
  const sizeFavorites = (() => {
    try {
      const value = JSON.parse(localStorage.getItem(SIZE_KEY) || '[]');
      return new Set<string>(Array.isArray(value) ? value.filter((x) => typeof x === 'string') : []);
    } catch { return new Set<string>(); }
  })();
  const saveSizeFavorites = () => {
    try { localStorage.setItem(SIZE_KEY, JSON.stringify([...sizeFavorites])); } catch { /* storage unavailable */ }
  };
  const rowKeyFor = (family: LibraryFamily, row: LibraryRow) => `${family.id}::${row.designation}`;
  const PAGE_SIZE = 20;
  let closeDialog: ((value: string | null) => void) | null = null;
  const search = h('input', { class: 'input', placeholder: tr("Search the part library"), 'aria-label': tr("Search the part library") }) as HTMLInputElement;
  const actionSelected = h('span', { class: 'field-label library-action-selected' }, tr('Select a size'));
  const actionCompare = h('button', { class: 'btn small', type: 'button', disabled: '' }, icon('part', 14), tr('Add to comparison'));
  const actionCopy = h('button', { class: 'btn small', type: 'button', disabled: '' }, icon('copy', 14), tr('Copy dimensions'));
  const actionInsertCopy = h('button', { class: 'btn primary small', type: 'button', disabled: '' }, icon('open', 14), tr('Insert Selected'));
  const actionInsertMate = h('button', { class: 'btn small', type: 'button', hidden: true }, icon('relation', 14), tr('Insert + Mate'));
  const actionInsertAssembly = h('button', { class: 'btn primary small', type: 'button', hidden: true }, icon('part', 14), tr('Insert into Assembly'));
  const actionBar = h('div', { class: 'library-actionbar' },
    actionSelected,
    h('span', { class: 'grow' }),
    actionCompare,
    actionCopy,
    actionInsertMate,
    actionInsertCopy,
    actionInsertAssembly,
  );
  const setActionLabel = (button: HTMLButtonElement, iconName: Parameters<typeof icon>[0], label: string) => {
    button.replaceChildren(icon(iconName, 14), document.createTextNode(label));
  };
  const clearFilters = h('button', { class: 'btn small', type: 'button' }, tr('Clear filters'));
  const standardTab = h('button', { class: 'btn small', type: 'button', 'aria-pressed': 'true' }, tr("Standard Parts"));
  const publishedTab = h('button', { class: 'btn small', type: 'button', 'aria-pressed': 'false' }, tr("My Published"));
  const systemSelect = h('select', { class: 'input library-system-select', 'aria-label': tr("Standard system") }) as HTMLSelectElement;
  const categorySelect = h('select', { class: 'input library-category-select', 'aria-label': tr("Library category") }) as HTMLSelectElement;
  const familySelect = h('select', { class: 'input library-family-select', 'aria-label': tr("Library family") }) as HTMLSelectElement;
  const systemPicker = h('label', { class: 'library-picker library-picker-system' }, h('span', { class: 'field-label' }, tr("Standard system")), systemSelect);
  const categoryPicker = h('label', { class: 'library-picker library-picker-category' }, h('span', { class: 'field-label' }, tr("Category")), categorySelect);
  const familyPicker = h('label', { class: 'library-picker library-picker-family' }, h('span', { class: 'field-label' }, tr("Specific standard")), familySelect);
  const publish = h('button', { class: 'btn primary small', type: 'button' }, icon('plus', 14), tr("Publish Current Part"));
  const importBtn = h('button', { class: 'btn small', type: 'button' }, icon('upload', 14), tr("Import CSV"));
  const exportBtn = h('button', { class: 'btn small', type: 'button' }, icon('download', 14), tr("Export CSV"));
  const statsBtn = h('button', { class: 'btn small', type: 'button' }, tr('Library overview'));
  const favoritesBox = checkbox(tr("Favorites only"), false, (v) => { favoritesOnly = v; draw(); });
  const recentBox = checkbox(tr("Recent only"), false, (v) => { recentOnly = v; draw(); });
  const standardHost = h('div', { class: 'library-standard' });
  const publishedHost = h('div', { class: 'library-published' });

  const tagLibraryPart = (doc: PartDocument, family: LibraryFamily, row: LibraryRow) => {
    const points = family.connectionPoints?.(row) ?? [];
    doc.libraryPart = { familyId: family.id, designation: row.designation, points: points.map((p) => ({ name: p.name, kind: p.kind, origin: [...p.origin] as [number, number, number], direction: p.direction ? [...p.direction] as [number, number, number] : undefined })) };
    return doc;
  };
  const openCopy = async (doc: PartDocument, title: string) => {
    closeDialog?.(null);
    if (!(await files.confirmDiscard(tr("open a library part")))) return;
    onPartOpened?.();
    doc.name = title;
    doc.created = Date.now();
    doc.modified = Date.now();
    app.loadDocument(doc, null);
  };

  const csvCell = (value: string | number) => {
    const text = String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const exportFamilyCsv = (family: LibraryFamily) => {
    const header = ['designation', ...family.params.map((p) => p.key)];
    const lines = [header.join(',')];
    for (const row of family.rows) {
      lines.push([row.designation, ...family.params.map((p) => String(row.params[p.key] ?? ''))].map(csvCell).join(','));
    }
    download(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }), `${safeName(`${family.standard} ${family.name}`)}.csv`, 'text/csv');
  };

  // Column filters follow a compact spreadsheet-like grammar: text means
  // "contains", while numeric columns accept 150-200, >=18, <=8 or =3.
  const columnFilterMatches = (raw: string, value: string | number, kind: LibraryParamKind) => {
    const text = raw.trim();
    if (!text) return true;
    if (kind === 'text') return String(value).toLowerCase().includes(text.toLowerCase());
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return String(value).toLowerCase().includes(text.toLowerCase());
    const compare = /^(>=|<=|>|<|=)\s*(-?\d+(?:\.\d+)?)$/.exec(text);
    if (compare) {
      const target = Number(compare[2]);
      switch (compare[1]) {
        case '>=': return numeric >= target;
        case '<=': return numeric <= target;
        case '>': return numeric > target;
        case '<': return numeric < target;
        default: return Math.abs(numeric - target) < 1e-6;
      }
    }
    const range = /^(-?\d+(?:\.\d+)?)\s*(?:\.\.|~|-)\s*(-?\d+(?:\.\d+)?)$/.exec(text);
    if (range) {
      const low = Number(range[1]), high = Number(range[2]);
      return numeric >= Math.min(low, high) && numeric <= Math.max(low, high);
    }
    const exact = Number(text);
    if (Number.isFinite(exact)) return Math.abs(numeric - exact) < 1e-6;
    return String(value).toLowerCase().includes(text.toLowerCase());
  };

  // Sort with numeric-aware text collation so DN80, DN100 and DN1000 keep their
  // mechanical order instead of the lexical order DN100, DN1000, DN80.
  const compareLibraryValues = (a: string | number, b: string | number, kind: LibraryParamKind): number => {
    if (kind === 'text') {
      return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
    }
    const na = Number(a), nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  };
  const sortFamilyRows = (rows: LibraryRow[], family: LibraryFamily): LibraryRow[] => {
    if (!sortKey) return rows;
    const param = family.params.find((p) => p.key === sortKey);
    const kind: LibraryParamKind = param?.kind ?? 'text';
    return [...rows].sort((a, b) => {
      const av = sortKey === 'designation' ? a.designation : (a.params[sortKey] ?? '');
      const bv = sortKey === 'designation' ? b.designation : (b.params[sortKey] ?? '');
      return sortDir * compareLibraryValues(av, bv, kind);
    });
  };

  const insertCopyFor = (family: LibraryFamily, row: LibraryRow) => {
    recordRecent(family.id);
    void openCopy(tagLibraryPart(family.make(row), family, row), `${family.name} ${row.designation}`);
  };
  const insertAssemblyFor = (family: LibraryFamily, row: LibraryRow) => {
    const doc = tagLibraryPart(family.make(row), family, row);
    closeDialog?.(null);
    recordRecent(family.id);
    files.insertPartDocument(doc, `${family.name} ${row.designation}`);
  };
  const insertMateFor = (family: LibraryFamily, row: LibraryRow) => {
    const doc = tagLibraryPart(family.make(row), family, row);
    closeDialog?.(null);
    recordRecent(family.id);
    files.insertPartDocument(doc, family.name + ' ' + row.designation);
    // Align the new component's Z axis with the reference component.
    const components = app.store.doc.components ?? [];
    const b = components[components.length - 1];
    const a = components.find((c) => c.id !== b?.id && c.fixed) ?? components.find((c) => c.id !== b?.id);
    if (!b || !a || b.fixed) return;
    const draft: AssemblyJoint = { id: app.store.nextId('j'), name: tr("Joint"), type: 'rigid', component: b.id, relativeTo: a.id, axis: 'z', value: 0, min: -180, max: 180 };
    void import('./assembly').then(({ connectorValueFor, geometryJoint }) => setTimeout(() => {
      // First try the library connection points recorded when the parts
      // were inserted: the new axis takes the reference axis position.
      const refPoints = a.part.libraryPart?.points ?? [];
      const newPoints = b.part.libraryPart?.points ?? [];
      const wantKind = mateKind || 'axis';
      const refPoint = refPoints.find((p) => p.kind === wantKind) ?? refPoints.find((p) => p.kind === 'axis') ?? refPoints[0];
      const newPoint = newPoints.find((p) => p.kind === wantKind) ?? newPoints.find((p) => p.kind === 'axis') ?? newPoints[0];
      if (refPoint && newPoint) {
        const target: [number, number, number] = [
          a.transform.position[0] + refPoint.origin[0],
          a.transform.position[1] + refPoint.origin[1],
          a.transform.position[2] + refPoint.origin[2],
        ];
        const placement = {
          position: [
            target[0] - newPoint.origin[0],
            target[1] - newPoint.origin[1],
            target[2] - newPoint.origin[2],
          ] as [number, number, number],
          rotation: [...b.transform.rotation] as [number, number, number],
        };
        app.addGeometryJoint(draft, placement);
        toast({ kind: 'success', message: tr('Mated the inserted part to the assembly.') });
        return;
      }
      // Fall back to the parts' own circular edges (connection axes).
      const edgeChoice = (id: string) => {
        const edges = app.edges.filter((e) => e.type === 'circle' && e.axis && Math.abs(e.axis[2]) > 0.99
          && String(e.component ?? '').split('/')[0].split('#')[0] === id);
        return edges.sort((x, y) => (y.radius ?? 0) - (x.radius ?? 0))[0];
      };
      const pairs: [string, string][] = [];
      const ea = edgeChoice(a.id), eb = edgeChoice(b.id);
      if (ea && eb) {
        const av = connectorValueFor(app, { kind: 'edge', name: ea.name });
        const bv = connectorValueFor(app, { kind: 'edge', name: eb.name });
        if (av && bv) pairs.push([av, bv]);
      }
      pairs.push(['origin', 'origin']);
      let lastError = '';
      for (const [av, bv] of pairs) {
        const made = geometryJoint(app, { a: a.id, b: b.id }, av, bv, draft, true);
        if ('error' in made) { lastError = made.error; continue; }
        app.addGeometryJoint(made.result.joint, made.result.placement);
        toast({ kind: 'success', message: tr('Mated the inserted part to the assembly.') });
        return;
      }
      toast({ kind: 'warning', message: lastError || tr('No matching geometry was found for the mate.') });
    }, 400)).catch((e) => toast({ kind: 'error', message: (e as Error).message }));
  };
  const copyDimensionsFor = async (family: LibraryFamily, row: LibraryRow) => {
    const lines = [
      `${tr('Designation')}\t${row.designation}`,
      ...family.params.map((param) => `${param.label}\t${row.params[param.key] ?? ''}`),
    ];
    try {
      if (!navigator.clipboard?.writeText) throw new Error(tr('Clipboard unavailable'));
      await navigator.clipboard.writeText(lines.join('\n'));
      toast({ message: tr('Copied to the clipboard'), timeout: 1800 });
    } catch {
      toast({ kind: 'error', message: tr('Could not copy to the clipboard. Try again, or select and copy the report text manually.') });
    }
  };
  const toggleCompareFor = (row: LibraryRow) => {
    if (compareSizes.has(row.designation)) {
      compareSizes.delete(row.designation);
    } else {
      if (compareSizes.size >= 4) {
        toast({ kind: 'warning', message: tr('You can compare up to 4 sizes.') });
        return;
      }
      compareSizes.add(row.designation);
    }
    draw();
  };
  const updateActionBar = (family: LibraryFamily | undefined, row: LibraryRow | undefined) => {
    actionFamily = family ?? null;
    actionRow = row ?? null;
    const hasRow = Boolean(row);
    actionSelected.textContent = row ? tr('Selected {0}', [row.designation]) : tr('Select a size');
    actionCompare.disabled = !hasRow;
    actionCopy.disabled = !hasRow;
    actionInsertCopy.disabled = !hasRow;
    const canMate = app.isAssembly && (app.store.doc.components ?? []).length > 0;
    actionInsertMate.disabled = !hasRow || !canMate;
    actionInsertMate.hidden = !canMate;
    actionInsertAssembly.disabled = !hasRow;
    actionInsertAssembly.hidden = !app.isAssembly;
    if (app.isAssembly) {
      actionInsertCopy.className = 'btn small';
      setActionLabel(actionInsertCopy, 'open', tr('Insert as Copy'));
      actionInsertAssembly.className = 'btn primary small';
    } else {
      actionInsertCopy.className = 'btn primary small';
      setActionLabel(actionInsertCopy, 'open', tr('Insert Selected'));
    }
    const inComparison = Boolean(row && compareSizes.has(row.designation));
    actionCompare.setAttribute('aria-pressed', String(inComparison));
    setActionLabel(actionCompare, 'part', inComparison ? tr('Remove from comparison') : tr('Add to comparison'));
  };
  actionInsertCopy.addEventListener('click', () => { if (actionFamily && actionRow) insertCopyFor(actionFamily, actionRow); });
  actionInsertAssembly.addEventListener('click', () => { if (actionFamily && actionRow) insertAssemblyFor(actionFamily, actionRow); });
  actionInsertMate.addEventListener('click', () => { if (actionFamily && actionRow) insertMateFor(actionFamily, actionRow); });
  actionCopy.addEventListener('click', () => { if (actionFamily && actionRow) void copyDimensionsFor(actionFamily, actionRow); });
  actionCompare.addEventListener('click', () => { if (actionRow) toggleCompareFor(actionRow); });

  const drawThumbnail = async (family: LibraryFamily, row = family.rows[0]): Promise<HTMLCanvasElement | null> => {
    const doc = family.make(row);
    let res = await app.kernel.build({ features: doc.features, upTo: doc.features.length, blobs: doc.blobs, quality: 0, preview: null });
    // The kernel collapse-queues rebuilds: an application rebuild that was
    // already in flight can satisfy this waiter with an empty model mesh.
    // Retry once the app build has settled before giving up on the preview.
    for (let attempt = 0; !res.mesh && attempt < 2; attempt++) {
      await new Promise((resolve) => window.setTimeout(resolve, 400));
      res = await app.kernel.build({ features: doc.features, upTo: doc.features.length, blobs: doc.blobs, quality: 0, preview: null });
    }
    const mesh = res.mesh;
    if (!mesh) return null;
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const pos = mesh.positions;
    const indices = mesh.indices;
    const ca = Math.cos(Math.PI / 6), sa = Math.sin(Math.PI / 6);
    const projected: [number, number, number][] = [];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i], y = pos[i + 1], z = pos[i + 2];
      const xr = x * ca - z * sa;
      const zr = x * sa + z * ca;
      const yr = y * ca - zr * sa;
      const depth = y * sa + zr * ca;
      projected.push([xr, -yr, depth]);
      if (xr < minX) minX = xr;
      if (xr > maxX) maxX = xr;
      if (-yr < minY) minY = -yr;
      if (-yr > maxY) maxY = -yr;
    }
    const spanX = Math.max(1e-6, maxX - minX), spanY = Math.max(1e-6, maxY - minY);
    const scale = Math.min((canvas.width - 24) / spanX, (canvas.height - 24) / spanY);
    const ox = canvas.width / 2 - ((minX + maxX) / 2) * scale;
    const oy = canvas.height / 2 - ((minY + maxY) / 2) * scale;
    const triangles: { pts: [number, number][]; depth: number; shade: number }[] = [];
    const light: [number, number, number] = [0.35, 0.55, 0.75];
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      const pa = projected[a], pb = projected[b], pc = projected[c];
      const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
      const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      const shade = Math.abs((nx * light[0] + ny * light[1] + nz * light[2]) / nl);
      triangles.push({
        pts: [[pa[0] * scale + ox, pa[1] * scale + oy], [pb[0] * scale + ox, pb[1] * scale + oy], [pc[0] * scale + ox, pc[1] * scale + oy]],
        depth: (pa[2] + pb[2] + pc[2]) / 3,
        shade,
      });
    }
    triangles.sort((a, b) => a.depth - b.depth);
    const base = 110;
    for (const t of triangles) {
      const v = Math.round(base + t.shade * 120);
      ctx.fillStyle = `rgb(${v},${v + 4},${v + 10})`;
      ctx.beginPath();
      ctx.moveTo(t.pts[0][0], t.pts[0][1]);
      ctx.lineTo(t.pts[1][0], t.pts[1][1]);
      ctx.lineTo(t.pts[2][0], t.pts[2][1]);
      ctx.closePath();
      ctx.fill();
    }
    return canvas;
  };

  // One canvas per family size for this dialog session; auto-loading is delayed so
  // scrolling through families does not start a build for every step. A job is
  // shared by every redraw that asks for the same size, so a selected row keeps
  // its preview even when the surrounding table is rebuilt.
  const previewCache = FAMILY_PREVIEW_CACHE;
  const previewJobs = new Map<string, Promise<HTMLCanvasElement | null>>();
  const cloneCanvas = (src: HTMLCanvasElement) => {
    const copy = document.createElement('canvas');
    copy.width = src.width;
    copy.height = src.height;
    copy.getContext('2d')?.drawImage(src, 0, 0);
    return copy;
  };
  const loadPreview = (family: LibraryFamily, row: LibraryRow, key: string, delay: number): Promise<HTMLCanvasElement | null> => {
    const job = (async () => {
      if (delay) await new Promise((resolve) => window.setTimeout(resolve, delay));
      const canvas = await drawThumbnail(family, row);
      if (canvas) {
        previewCache.set(key, canvas);
        while (previewCache.size > 48) {
          const oldest = previewCache.keys().next().value as string | undefined;
          if (oldest === undefined) break;
          previewCache.delete(oldest);
        }
      }
      return canvas;
    })();
    previewJobs.set(key, job);
    void job.finally(() => { if (previewJobs.get(key) === job) previewJobs.delete(key); });
    return job;
  };
  const showFamilyPreview = async (family: LibraryFamily, host: HTMLElement, force = false, delay = 350, row: LibraryRow = family.rows[0]) => {
    const key = `${family.id}|${row.designation}`;
    const cached = previewCache.get(key);
    if (!force && cached) { host.replaceChildren(cloneCanvas(cached)); return; }
    try {
      const job = force || !previewJobs.has(key) ? loadPreview(family, row, key, delay) : previewJobs.get(key)!;
      const canvas = await job;
      if (canvas) {
        if (host.isConnected) host.replaceChildren(cloneCanvas(canvas));
      } else if (host.isConnected) {
        host.textContent = tr('Preview unavailable');
      }
    } catch (e) {
      if (host.isConnected) host.textContent = (e as Error).message;
    }
  };

  const drawStandard = () => {
    const systems = standardSystems();
    if (systemFilter && !systems.includes(systemFilter)) systemFilter = '';
    systemSelect.textContent = '';
    systemSelect.append(h('option', { value: '' }, tr("All systems")), ...systems.map((s) => h('option', { value: s }, s)));
    systemSelect.value = systemFilter;
    const systemFamilies = LIBRARY_FAMILIES.filter((f) => !systemFilter || standardSystemOf(f.standard) === systemFilter);
    const categories = [...new Set(systemFamilies.map((f) => f.category))].sort();
    categorySelect.textContent = '';
    categorySelect.append(h('option', { value: '' }, tr("All Categories")), ...categories.map((c) => h('option', { value: c }, c)));
    if (!categories.includes(category)) category = '';
    categorySelect.value = category;
    const q = query.trim().toLowerCase();
    const families = systemFamilies
      .filter((f) => !category || f.category === category)
      .filter((f) => !favoritesOnly || favorites.has(f.id))
      .filter((f) => !recentOnly || recent.has(f.id))
      .filter((f) => !q || `${f.name} ${f.standard} ${f.description}`.toLowerCase().includes(q)
        || f.rows.some((r) => `${r.designation} ${Object.values(r.params).join(' ')}`.toLowerCase().includes(q)));
    familySelect.textContent = '';
    for (const family of families) familySelect.append(h('option', { value: family.id }, `${family.standard} — ${family.name}`));
    if (!families.some((f) => f.id === familyId) && families.length) familyId = families[0].id;
    familySelect.value = familyId;
    const family = findFamily(familyId) ?? families[0];
    if (family) { try { localStorage.setItem(STATE_KEY, JSON.stringify({ system: systemFilter, category, familyId: family.id, sizesCollapsed })); } catch { /* storage unavailable */ } }
    if (family && filterFamilyId !== family.id) {
      filterFamilyId = family.id;
      columnFilters.clear();
      sortKey = '';
      sortDir = 1;
      compareOnlyDifferences = false;
      compareCollapsed = false;
      focusRowKey = '';
    }
    const activeFilter = document.activeElement instanceof HTMLInputElement && standardHost.contains(document.activeElement) && document.activeElement.dataset.filterKey
      ? { key: document.activeElement.dataset.filterKey, start: document.activeElement.selectionStart ?? 0, end: document.activeElement.selectionEnd ?? 0 }
      : null;
    standardHost.textContent = '';
    if (!family) {
      standardHost.append(h('p', {}, tr("No standard parts match this search.")));
      updateActionBar(undefined, undefined);
      return;
    }
    const hasColumnFilters = [...columnFilters.values()].some((value) => value.trim());
    const familyRows = family.rows.filter((r) => {
      const sizeText = `${r.designation} ${Object.values(r.params).join(' ')}`.toLowerCase();
      const designationMatch = columnFilterMatches(columnFilters.get('designation') ?? '', r.designation, 'text');
      const paramsMatch = family.params.every((param) => columnFilterMatches(columnFilters.get(param.key) ?? '', r.params[param.key] ?? '', param.kind));
      const globalMatch = !q || sizeText.includes(q);
      return designationMatch && paramsMatch && globalMatch;
    });
    if (!familyRows.length && !hasColumnFilters) familyRows.push(...family.rows);
    const rows = sortFamilyRows(familyRows, family);
    const remembered = chosenRows.get(family.id);
    const selectedRow = rows.find((r) => r.designation === remembered) ?? rows[0] ?? (!hasColumnFilters && !q ? family.rows[0] : undefined);
    const selectedKey = selectedRow ? rowKeyFor(family, selectedRow) : '';
    if (compareFamilyId !== family.id) {
      compareFamilyId = family.id;
      compareSizes.clear();
    }
    const headerHost = h('div', { class: 'library-header' });
    const infoHost = h('div', { class: 'library-info' });
    headerHost.append(infoHost);
    standardHost.append(headerHost);
    infoHost.append(h('p', {}, `${family.standard} · ${family.description}`));
    const first = family.rows[0]?.designation ?? '';
    const last = family.rows[family.rows.length - 1]?.designation ?? '';
    infoHost.append(h('p', { class: 'library-meta' },
      h('span', {}, tr('{0} sizes', [String(family.rows.length)])),
      h('span', {}, first === last ? first : `${first} → ${last}`),
      selectedRow ? h('span', {}, tr('Selected {0}', [selectedRow.designation])) : null,
    ));
    const star = h('button', { class: 'btn small', type: 'button', 'aria-label': favorites.has(family.id) ? tr('Remove from favorites') : tr('Add to favorites') }, favorites.has(family.id) ? '★' : '☆');
    star.addEventListener('click', () => {
      if (favorites.has(family.id)) favorites.delete(family.id); else favorites.add(family.id);
      saveFavorites();
      draw();
    });
    infoHost.append(star);
    exportBtn.onclick = () => exportFamilyCsv(family);
    const previewButton = h('button', { class: 'btn small', type: 'button' }, icon('eye', 14), tr('Preview selected size'));
    const previewHost = h('div', { class: 'library-preview' });
    previewButton.addEventListener('click', () => {
      if (!selectedRow) return;
      previewHost.textContent = tr('Loading preview…');
      void showFamilyPreview(family, previewHost, true, 0, selectedRow);
    });
    infoHost.append(previewButton);
    const sizeListToggle = h('button', {
      class: 'btn small', type: 'button',
      'aria-label': sizesCollapsed ? tr('Show size list') : tr('Hide size list'),
      'aria-expanded': String(!sizesCollapsed),
    }, icon(sizesCollapsed ? 'eye' : 'eyeOff', 14), tr(sizesCollapsed ? 'Show size list' : 'Hide size list'));
    sizeListToggle.addEventListener('click', () => { sizesCollapsed = !sizesCollapsed; draw(); });
    infoHost.append(sizeListToggle);
    headerHost.append(previewHost);
    if (selectedRow) void showFamilyPreview(family, previewHost, false, 350, selectedRow);
    if (family.id.startsWith('user-')) {
      const del = h('button', { class: 'btn danger small', type: 'button' }, icon('trash', 14), tr('Delete Family'));
      del.addEventListener('click', async () => {
        if (!(await confirmDialog(tr('Delete Library Family'), tr('Delete the imported family "{0}"?', [family.name]), tr('Delete'), true, app.documentSignal))) return;
        removeUserFamily(family.id);
        familyId = LIBRARY_FAMILIES[0].id;
        draw();
      });
      infoHost.append(del);
    }
    const points = selectedRow && family.connectionPoints ? family.connectionPoints(selectedRow) : [];
    if (points.length) infoHost.append(h('p', { class: 'field-label' }, tr("{0} connection point(s): {1}", [points.length, points.map((p) => p.name).join(', ')])));
    const pointKinds = [...new Set(points.map((p) => p.kind))];
    if (app.isAssembly && pointKinds.length > 1) {
      const mateSelect = h('select', { class: 'input', 'aria-label': tr('Mate point') }, h('option', { value: '' }, tr('Auto')), ...pointKinds.map((k) => h('option', { value: k }, k)));
      mateSelect.value = mateKind;
      mateSelect.addEventListener('change', () => { mateKind = mateSelect.value; });
      infoHost.append(h('label', { class: 'field-label' }, tr('Mate point'), ' ', mateSelect));
    }
    const chooseRow = (row: LibraryRow, jump = true) => {
      chosenRows.set(family.id, row.designation);
      if (jump) {
        const visibleIndex = rows.findIndex((r) => r.designation === row.designation);
        if (visibleIndex >= 0) {
          standardPage = Math.floor(visibleIndex / PAGE_SIZE);
        } else {
          columnFilters.clear();
          const index = family.rows.findIndex((r) => r.designation === row.designation);
          if (index >= 0) standardPage = Math.floor(index / PAGE_SIZE);
        }
      }
      draw();
    };
    const pinned = family.rows.filter((r) => sizeFavorites.has(rowKeyFor(family, r)));
    if (pinned.length) {
      const pins = h('div', { class: 'library-pins' }, h('span', { class: 'field-label' }, tr('Pinned sizes')));
      for (const row of pinned) {
        const chip = h('button', { class: 'chip' + (row.designation === selectedRow?.designation ? ' active' : ''), type: 'button' }, row.designation);
        chip.addEventListener('click', () => chooseRow(row));
        pins.append(chip);
      }
      standardHost.append(pins);
    }
    if (selectedRow) {
      const selectedCard = h('div', { class: 'library-selected' });
      const pinSelected = h('button', {
        class: 'btn small', type: 'button',
        'aria-label': sizeFavorites.has(selectedKey) ? tr('Unpin this size') : tr('Pin this size'),
      }, sizeFavorites.has(selectedKey) ? '★' : '☆');
      pinSelected.addEventListener('click', () => {
        if (sizeFavorites.has(selectedKey)) sizeFavorites.delete(selectedKey); else sizeFavorites.add(selectedKey);
        saveSizeFavorites(); draw();
      });
      const index = family.rows.findIndex((r) => r.designation === selectedRow.designation);
      const prevSize = h('button', { class: 'btn small', type: 'button', 'aria-label': tr('Previous size'), disabled: index <= 0 ? '' : null }, '‹');
      const nextSize = h('button', { class: 'btn small', type: 'button', 'aria-label': tr('Next size'), disabled: index >= family.rows.length - 1 ? '' : null }, '›');
      prevSize.addEventListener('click', () => { if (index > 0) chooseRow(family.rows[index - 1]); });
      nextSize.addEventListener('click', () => { if (index >= 0 && index < family.rows.length - 1) chooseRow(family.rows[index + 1]); });
      const heading = h('div', { class: 'library-selected-head' },
        h('strong', {}, selectedRow.designation),
        h('span', { class: 'field-label' }, tr('Selected size')),
        prevSize, nextSize,
        h('span', { class: 'grow' }),
        pinSelected,
      );
      selectedCard.append(heading);
      const values = h('div', { class: 'library-param-grid' });
      for (const param of family.params) {
        values.append(h('span', { class: 'library-param' },
          h('em', {}, param.label),
          h('strong', {}, String(selectedRow.params[param.key] ?? '—')),
        ));
      }
      selectedCard.append(values);
      standardHost.append(selectedCard);
    }
    const compared = [...compareSizes]
      .map((designation) => family.rows.find((r) => r.designation === designation))
      .filter((row): row is LibraryRow => Boolean(row));
    if (compared.length) {
      const compare = h('div', { class: 'library-compare' + (compareCollapsed ? ' collapsed' : '') });
      const clearCompare = h('button', { class: 'btn small', type: 'button' }, tr('Clear comparison'));
      clearCompare.addEventListener('click', () => {
        compareSizes.clear();
        compareOnlyDifferences = false;
        compareCollapsed = false;
        draw();
      });
      const toggleCompare = h('button', {
        class: 'btn small', type: 'button',
        'aria-expanded': String(!compareCollapsed),
      }, compareCollapsed ? tr('Expand comparison') : tr('Collapse comparison'));
      toggleCompare.addEventListener('click', () => { compareCollapsed = !compareCollapsed; draw(); });
      const differencesOnly = checkbox(tr('Only differences'), compareOnlyDifferences, (value) => {
        compareOnlyDifferences = value;
        draw();
      });
      differencesOnly.hidden = compared.length < 2;
      const head = h('div', { class: 'library-compare-head' },
        h('strong', {}, tr('Size comparison')),
        h('span', { class: 'field-label' }, tr('{0} of 4 sizes selected', [String(compared.length)])),
        h('span', { class: 'grow' }),
        differencesOnly,
        clearCompare,
        toggleCompare,
      );
      const chips = h('div', { class: 'library-compare-chips' });
      for (const row of compared) {
        const chip = h('button', {
          class: 'chip', type: 'button',
          'aria-label': tr('Remove {0} from comparison', [row.designation]),
        }, `${row.designation} ×`);
        chip.addEventListener('click', () => { compareSizes.delete(row.designation); draw(); });
        chips.append(chip);
      }
      compare.append(head, chips);
      if (!compareCollapsed) {
        if (compared.length < 2) {
          compare.append(h('p', { class: 'field-label' }, tr('Add another size to compare.')));
        } else {
          const parameterRows: HTMLElement[] = [];
          for (const param of family.params) {
            const firstValue = compared[0].params[param.key] ?? '';
            const differs = compared.some((row) => String(row.params[param.key] ?? '') !== String(firstValue));
            if (compareOnlyDifferences && !differs) continue;
            parameterRows.push(h('tr', { class: differs ? 'library-compare-row-diff' : null },
              h('td', {}, param.label),
              ...compared.map((row) => h('td', { class: 'num' + (differs ? ' library-compare-diff' : '') }, String(row.params[param.key] ?? '—'))),
            ));
          }
          if (!parameterRows.length) {
            compare.append(h('p', { class: 'field-label' }, tr('No differing parameters.')));
          } else {
            const table = h('table', { class: 'table library-compare-table' + (compareOnlyDifferences ? ' diff-only' : '') },
              h('thead', {}, h('tr', {},
                h('th', {}, tr('Parameter')),
                ...compared.map((row) => h('th', { class: 'num' }, row.designation)),
              )),
              h('tbody', {}, ...parameterRows),
            );
            compare.append(h('div', { class: 'pm-table-scroll' }, table));
          }
        }
      }
      standardHost.append(compare);
    }
    const restoreFilterFocus = () => {
      if (!activeFilter) return;
      const input = [...standardHost.querySelectorAll<HTMLInputElement>('input[data-filter-key]')]
        .find((candidate) => candidate.dataset.filterKey === activeFilter.key);
      if (input) {
        input.focus();
        input.setSelectionRange(activeFilter.start, activeFilter.end);
      }
    };
    const restoreRowFocus = () => {
      if (!focusRowKey) return;
      const target = [...standardHost.querySelectorAll<HTMLTableRowElement>('tbody tr[data-row-key]')]
        .find((candidate) => candidate.dataset.rowKey === focusRowKey);
      focusRowKey = '';
      if (target) target.focus();
    };
    const filterInput = (key: string, label: string) => {
      const input = h('input', {
        class: 'input library-column-filter',
        placeholder: tr('Filter'),
        'aria-label': label,
        'data-filter-key': key,
      }) as HTMLInputElement;
      input.value = columnFilters.get(key) ?? '';
      input.addEventListener('input', () => {
        columnFilters.set(key, input.value);
        standardPage = 0;
        draw();
      });
      return input;
    };
    const sortHeader = (key: string, label: string, numeric = false) => {
      const active = sortKey === key;
      const button = h('button', {
        class: 'library-sort',
        type: 'button',
        'aria-label': tr('Sort by {0}', [label]),
      }, label, h('span', { class: 'library-sort-arrow' }, active ? (sortDir === 1 ? '↑' : '↓') : '↕'));
      button.addEventListener('click', () => {
        if (sortKey === key) sortDir = sortDir === 1 ? -1 : 1;
        else { sortKey = key; sortDir = 1; }
        standardPage = 0;
        draw();
      });
      return h('th', {
        class: numeric ? 'num' : null,
        'aria-sort': active ? (sortDir === 1 ? 'ascending' : 'descending') : 'none',
      }, button);
    };
    const table = h('table', { class: 'table library-size-table' },
      h('thead', {},
        h('tr', {}, sortHeader('designation', tr("Designation")), ...family.params.map((p) => sortHeader(p.key, p.label, p.kind !== 'text'))),
        h('tr', { class: 'library-filter-row' },
          h('th', {}, filterInput('designation', tr('Filter designation'))),
          ...family.params.map((param) => h('th', { class: 'num' }, filterInput(param.key, tr('Filter {0}', [param.label])))),
        ),
      ),
    );
    const body = h('tbody');
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    if (standardPage >= pages) standardPage = pages - 1;
    const pageRows = rows.slice(standardPage * PAGE_SIZE, (standardPage + 1) * PAGE_SIZE);
    const tableHost = h('div', { class: 'pm-table-scroll' }, table);
    tableHost.hidden = sizesCollapsed;
    if (!rows.length) {
      standardHost.append(tableHost);
      standardHost.append(h('p', {}, tr('No sizes match the current filter.')));
      updateActionBar(family, undefined);
      focusRowKey = '';
      restoreFilterFocus();
      return;
    }
    const defaultInsert = (row: LibraryRow) => {
      if (app.isAssembly) insertAssemblyFor(family, row);
      else insertCopyFor(family, row);
    };
    for (const row of pageRows) {
      const rowStar = h('button', {
        class: 'row-star', type: 'button',
        'aria-label': sizeFavorites.has(rowKeyFor(family, row)) ? tr('Unpin this size') : tr('Pin this size'),
      }, sizeFavorites.has(rowKeyFor(family, row)) ? '★' : '☆');
      rowStar.addEventListener('click', () => {
        const key = rowKeyFor(family, row);
        if (sizeFavorites.has(key)) sizeFavorites.delete(key); else sizeFavorites.add(key);
        saveSizeFavorites(); draw();
      });
      const rowKey = rowKeyFor(family, row);
      const rowEl = h('tr', {
        class: row.designation === selectedRow?.designation ? 'selected' : null,
        tabindex: '0',
        'data-row-key': rowKey,
        'aria-selected': String(row.designation === selectedRow?.designation),
      },
        h('td', {}, rowStar, row.designation),
        ...family.params.map((p) => h('td', { class: 'num' }, String(row.params[p.key] ?? '—'))),
      );
      rowEl.addEventListener('click', (event) => {
        if ((event.target as HTMLElement).closest('button')) return;
        const now = performance.now();
        if (lastRowClick.familyId === family.id && lastRowClick.designation === row.designation && now - lastRowClick.at < 350) {
          lastRowClick = { familyId: '', designation: '', at: 0 };
          defaultInsert(row);
          return;
        }
        lastRowClick = { familyId: family.id, designation: row.designation, at: now };
        focusRowKey = rowKey;
        chooseRow(row, false);
      });
      rowEl.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.stopPropagation();
          defaultInsert(row);
          return;
        }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        event.stopPropagation();
        const index = pageRows.indexOf(row);
        const next = pageRows[index + (event.key === 'ArrowDown' ? 1 : -1)];
        if (!next) return;
        focusRowKey = rowKeyFor(family, next);
        chooseRow(next, false);
      });
      body.append(rowEl);
    }
    table.append(body);
    standardHost.append(tableHost);
    const tableHint = h('p', { class: 'field-label' }, tr('Double-click or press Enter to insert. Use ↑/↓ to move between sizes. Numeric filters accept 150-200, >=18 or =8.'));
    tableHint.hidden = sizesCollapsed;
    standardHost.append(tableHint);
    if (rows.length > PAGE_SIZE) {
      const prev = h('button', { class: 'btn small', type: 'button', 'aria-label': tr('Previous page'), disabled: standardPage === 0 ? '' : null }, tr('Previous'));
      const next = h('button', { class: 'btn small', type: 'button', 'aria-label': tr('Next page'), disabled: standardPage >= pages - 1 ? '' : null }, tr('Next'));
      prev.addEventListener('click', () => { if (standardPage > 0) { standardPage -= 1; draw(); } });
      next.addEventListener('click', () => { if (standardPage < pages - 1) { standardPage += 1; draw(); } });
      const pager = h('div', { class: 'row' }, prev, h('span', { class: 'field-label' }, tr('Page {0} of {1}', [String(standardPage + 1), String(pages)])), next);
      pager.hidden = sizesCollapsed;
      standardHost.append(pager);
    }
    updateActionBar(family, selectedRow);
    restoreFilterFocus();
    restoreRowFocus();
  };

  const drawPublished = () => {
    categorySelect.textContent = '';
    const all = resourceEntries();
    const categories = [...new Set(all.map((r) => r.category))].sort();
    categorySelect.append(h('option', { value: '' }, tr("All Categories")), ...categories.map((c) => h('option', { value: c }, c)));
    if (!categories.includes(publishedCategory)) publishedCategory = '';
    categorySelect.value = publishedCategory;
    const q = query.trim().toLowerCase();
    const rows = all.filter((r) => (!publishedCategory || r.category === publishedCategory) &&
      (!q || `${r.name} ${r.description} ${r.parameters.join(' ')}`.toLowerCase().includes(q)));
    publishedHost.textContent = '';
    if (!rows.length) {
      publishedHost.append(h('p', {}, tr("No published parts match this search.")));
      return;
    }
    const table = h('table', { class: 'table' }, h('thead', {}, h('tr', {},
      h('th', {}, tr("Part")), h('th', {}, tr("Category")), h('th', {}, tr("Parameters")), h('th', {}, tr("Configurations")), h('th', {}, tr("Actions")),
    )));
    const body = h('tbody');
    for (const entry of rows) {
      const open = h('button', { class: 'btn small', type: 'button' }, icon('open', 14), tr("Open Copy"));
      open.addEventListener('click', async () => {
        try {
          const doc = await readResource(entry);
          await openCopy(doc, entry.name);
        } catch (e) {
          toast({ kind: 'error', message: (e as Error).message });
        }
      });
      const del = h('button', { class: 'btn danger small', type: 'button' }, icon('trash', 14), tr("Delete"));
      del.addEventListener('click', async () => {
        if (!(await confirmDialog(tr("Delete Library Part"), tr("Delete \"{0}\" from the library?", [entry.name]), tr("Delete"), true, app.documentSignal))) return;
        await deleteResource(entry.id);
        draw();
      });
      body.append(h('tr', {},
        h('td', {}, h('div', {}, entry.name), entry.description ? h('div', { class: 'field-label' }, entry.description) : null),
        h('td', {}, entry.category),
        h('td', {}, entry.parameters.length ? entry.parameters.join(', ') : '—'),
        h('td', { class: 'num' }, String(entry.configurationCount)),
        h('td', {}, open, ' ', del),
      ));
    }
    table.append(body);
    publishedHost.append(table);
  };

  const draw = () => {
    const standard = mode === 'standard';
    standardTab.setAttribute('aria-pressed', String(standard));
    publishedTab.setAttribute('aria-pressed', String(!standard));
    standardHost.hidden = !standard;
    publishedHost.hidden = standard;
    systemPicker.hidden = !standard;
    familyPicker.hidden = !standard;
    publish.hidden = standard;
    importBtn.hidden = !standard;
    exportBtn.hidden = !standard;
    statsBtn.hidden = !standard;
    favoritesBox.hidden = !standard;
    recentBox.hidden = !standard;
    actionBar.hidden = !standard;
    if (standard) drawStandard();
    else drawPublished();
    standardHost.hidden = !standard;
    publishedHost.hidden = standard;
  };
  standardTab.addEventListener('click', () => { mode = 'standard'; draw(); });
  publishedTab.addEventListener('click', () => { mode = 'published'; draw(); });
  search.addEventListener('input', () => { query = search.value; standardPage = 0; draw(); });
  clearFilters.addEventListener('click', () => {
    query = ''; search.value = ''; columnFilters.clear(); systemFilter = ''; category = ''; favoritesOnly = false; recentOnly = false; standardPage = 0;
    draw();
  });
  categorySelect.addEventListener('change', () => {
    if (mode === 'standard') category = categorySelect.value; else publishedCategory = categorySelect.value;
    standardPage = 0;
    draw();
  });
  systemSelect.addEventListener('change', () => {
    systemFilter = systemSelect.value; standardPage = 0; columnFilters.clear();
    draw();
  });
  familySelect.addEventListener('change', () => { familyId = familySelect.value; standardPage = 0; columnFilters.clear(); draw(); });
  publish.addEventListener('click', async () => { if (await publishDialog(app)) draw(); });
  importBtn.addEventListener('click', async () => { if (await importLibraryDialog(app)) draw(); });
  statsBtn.addEventListener('click', () => {
    const stats = libraryStatistics();
    const table = h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, h('th', {}, tr('Category')), h('th', { class: 'num' }, tr('Families')), h('th', { class: 'num' }, tr('Sizes')), h('th', {}, tr('Standards')))),
    );
    const body = h('tbody');
    for (const category of stats.categories) {
      body.append(h('tr', {}, h('td', {}, category.name), h('td', { class: 'num' }, String(category.families)), h('td', { class: 'num' }, String(category.sizes)), h('td', {}, category.standards.join(', '))));
    }
    table.append(body);
    void showDialog({
      title: tr('Library overview'),
      signal: app.documentSignal,
      body: [
        h('p', {}, tr('{0} families, {1} sizes.', [String(stats.families), String(stats.sizes)])),
        h('div', { class: 'pm-table-scroll' }, table),
      ],
      buttons: [{ label: tr('Close'), value: 'close', primary: true }],
    });
  });
  draw();
  await showDialog({
    title: tr("Part Resource Center"),
    wide: true,
    className: 'resource-center-dialog',
    signal: app.documentSignal,
    body: [
      h('div', { class: 'row' }, standardTab, publishedTab, h('div', { class: 'grow' }, search, clearFilters)),
      h('div', { class: 'row library-picker-row' }, systemPicker, categoryPicker, familyPicker),
      h('div', { class: 'row library-action-row' }, favoritesBox, recentBox, importBtn, exportBtn, statsBtn, h('span', { class: 'grow' }), publish),
      h('p', {}, modeHelp(mode)),
      standardHost,
      publishedHost,
    ],
    footerLead: actionBar,
    buttons: [{ label: tr("Close"), value: 'close', primary: true }],
    onReady: (close) => { closeDialog = close; },
  });
}

const modeHelp = (mode: 'standard' | 'published') => mode === 'standard'
  ? tr("Pick a standard system, then its category and concrete standard, choose a size and insert an independent copy.")
  : tr("Reusable parameterized parts keep their fx parameters and configurations; they open as independent copies.");
