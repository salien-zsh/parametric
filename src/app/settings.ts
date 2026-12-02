export interface Settings {
  showPlanes: boolean;
  showOrigin: boolean;
  showSketches: boolean;
  showRelations: boolean;
  showDimensions: boolean;
  /** Planar grid on reference planes and on the sketch plane. */
  showGrid: boolean;
  /** Snap sketch points to the grid crossings. */
  snapToGrid: boolean;
  invertZoom: boolean;
  quality: number;
  autoNormalTo: boolean;
  /** Show the Fusion-style ViewCube in the graphics area. */
  showViewCube: boolean;
  /** Show the modeling history timeline along the bottom of the graphics area. */
  showTimeline: boolean;
  /** How strongly sketch points pull the cursor: weak, standard or strong. */
  snapStrength: 'weak' | 'normal' | 'strong';
  defaultUnits: 'MMGS' | 'CGS' | 'MKS' | 'IPS';
  /** What the app shows on launch when there is no crash-recovery draft. */
  startup: 'home' | 'new';
  /** Reopen the most recent design on launch instead of showing the home page. */
  reopenLast: boolean;
  /** Open the assistant task pane beside the viewport on wide screens. */
  openAssistant: boolean;
  /** Start the line tool in construction mode (Fusion's sketch palette switch). */
  constructionMode: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  showPlanes: false,
  showOrigin: false,
  showSketches: true,
  showRelations: true,
  showDimensions: true,
  showGrid: true,
  snapToGrid: false,
  invertZoom: false,
  quality: 1,
  autoNormalTo: true,
  showViewCube: true,
  showTimeline: true,
  snapStrength: 'normal',
  defaultUnits: 'MMGS',
  startup: 'home',
  reopenLast: false,
  openAssistant: true,
  constructionMode: false,
};

/** Treat browser and account preferences as untrusted persisted data. */
export function normalizeSettings(value: unknown, fallback: Settings = DEFAULT_SETTINGS): Settings {
  const result = { ...fallback };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
  const raw = value as Record<string, unknown>;
  for (const key of ['showPlanes', 'showOrigin', 'showSketches', 'showRelations', 'showDimensions', 'showGrid', 'snapToGrid', 'invertZoom', 'autoNormalTo', 'showViewCube', 'showTimeline', 'reopenLast', 'openAssistant', 'constructionMode'] as const) {
    if (Object.hasOwn(raw, key) && typeof raw[key] === 'boolean') result[key] = raw[key];
  }
  if (Object.hasOwn(raw, 'quality') && (raw.quality === 0 || raw.quality === 1 || raw.quality === 2)) result.quality = raw.quality;
  if (raw.snapStrength === 'weak' || raw.snapStrength === 'normal' || raw.snapStrength === 'strong') result.snapStrength = raw.snapStrength;
  if (raw.startup === 'home' || raw.startup === 'new') result.startup = raw.startup;
  if (Object.hasOwn(raw, 'defaultUnits') && (raw.defaultUnits === 'MMGS' || raw.defaultUnits === 'CGS' || raw.defaultUnits === 'MKS' || raw.defaultUnits === 'IPS')) {
    result.defaultUnits = raw.defaultUnits;
  }
  return result;
}
