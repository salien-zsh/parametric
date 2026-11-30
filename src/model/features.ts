// Feature factories, display names and parameter metadata.

import type {
  AxisFeature, AxisRef, BaseFlangeFeature, SphereFeature, BevelGearFeature, CoilFeature, EdgeFlangeFeature, FlatPatternFeature, MoveBodyFeature, OffsetFaceFeature, ScaleBodyFeature, SplitBodyFeature, RibFeature, ThreadFeature, ChamferFeature, CircularPatternFeature, DraftFeature, ExtrudeFeature, Feature, FeatureType, FilletFeature, HoleFeature,
  Id, LinearPatternFeature, LoftFeature, MirrorFeature, PartDocument, PlaneFeature, PlaneRef, RevolveFeature, ShaftFeature, ShellFeature,
  PointFeature, SketchFeature, SpurGearFeature, SprocketFeature, SweepFeature, SyncBeltFeature, VBeltFeature, WormGearFeature,
} from './types';
import { tr } from '../i18n';

export type ParamKind = 'length' | 'angle' | 'count';

export interface ThreadPreset {
  id: string;
  label: string;
  nominal: number;
  pitch: number;
  tapDrill: number;
}

/** Common metric coarse and inch UNC tapped-hole presets, in millimetres. */
export const THREAD_PRESETS: ThreadPreset[] = [
  { id: 'M2x0.4', label: 'M2 × 0.4', nominal: 2, pitch: 0.4, tapDrill: 1.6 },
  { id: 'M2.5x0.45', label: 'M2.5 × 0.45', nominal: 2.5, pitch: 0.45, tapDrill: 2.05 },
  { id: 'M3x0.5', label: 'M3 × 0.5', nominal: 3, pitch: 0.5, tapDrill: 2.5 },
  { id: 'M4x0.7', label: 'M4 × 0.7', nominal: 4, pitch: 0.7, tapDrill: 3.3 },
  { id: 'M5x0.8', label: 'M5 × 0.8', nominal: 5, pitch: 0.8, tapDrill: 4.2 },
  { id: 'M6x1', label: 'M6 × 1.0', nominal: 6, pitch: 1, tapDrill: 5 },
  { id: 'M8x1.25', label: 'M8 × 1.25', nominal: 8, pitch: 1.25, tapDrill: 6.8 },
  { id: 'M10x1.5', label: 'M10 × 1.5', nominal: 10, pitch: 1.5, tapDrill: 8.5 },
  { id: 'M12x1.75', label: 'M12 × 1.75', nominal: 12, pitch: 1.75, tapDrill: 10.2 },
  { id: 'M14x2', label: 'M14 × 2.0', nominal: 14, pitch: 2, tapDrill: 12 },
  { id: 'M18x2.5', label: 'M18 × 2.5', nominal: 18, pitch: 2.5, tapDrill: 15.5 },
  { id: 'M20x2.5', label: 'M20 × 2.5', nominal: 20, pitch: 2.5, tapDrill: 17.5 },
  { id: 'M24x3', label: 'M24 × 3.0', nominal: 24, pitch: 3, tapDrill: 21 },
  { id: 'M16x2', label: 'M16 × 2.0', nominal: 16, pitch: 2, tapDrill: 14 },
  { id: '4-40', label: tr("#4-40 UNC"), nominal: 2.845, pitch: 0.635, tapDrill: 2.35 },
  { id: '6-32', label: tr("#6-32 UNC"), nominal: 3.505, pitch: 0.794, tapDrill: 2.85 },
  { id: '8-32', label: tr("#8-32 UNC"), nominal: 4.166, pitch: 0.794, tapDrill: 3.45 },
  { id: '10-24', label: tr("#10-24 UNC"), nominal: 4.826, pitch: 1.058, tapDrill: 3.8 },
  { id: '1/4-20', label: tr("1/4-20 UNC"), nominal: 6.35, pitch: 1.27, tapDrill: 5.1 },
  { id: '5/16-18', label: tr("5/16-18 UNC"), nominal: 7.94, pitch: 1.41, tapDrill: 6.6 },
  { id: '3/8-16', label: tr("3/8-16 UNC"), nominal: 9.53, pitch: 1.59, tapDrill: 8 },
  { id: '1/2-13', label: tr("1/2-13 UNC"), nominal: 12.7, pitch: 1.95, tapDrill: 10.8 },
];

/** Paths (dot separated) of numeric parameters per feature type. */
export const PARAM_FIELDS: Partial<Record<FeatureType, { path: string; kind: ParamKind; label: string }[]>> = {
  extrude: [
    { path: 'startOffset', kind: 'length', label: tr("Start offset") },
    { path: 'depth', kind: 'length', label: tr("Depth") },
    { path: 'dir2.depth', kind: 'length', label: tr("Depth (Direction 2)") },
    { path: 'draft', kind: 'angle', label: tr("Draft angle") },
  ],
  revolve: [{ path: 'angle', kind: 'angle', label: tr("Angle") }],
  sphere: [{ path: 'radius', kind: 'length', label: tr("Radius") }],
  coil: [
    { path: 'pitch', kind: 'length', label: tr("Pitch") },
    { path: 'revolutions', kind: 'count', label: tr("Revolutions") },
    { path: 'height', kind: 'length', label: tr("Height") },
  ],
  rib: [
    { path: 'thickness', kind: 'length', label: tr("Thickness") },
    { path: 'depth', kind: 'length', label: tr("Depth") },
  ],
  offsetFace: [{ path: 'offset', kind: 'length', label: tr("Offset") }],
  scaleBody: [{ path: 'factor', kind: 'count', label: tr("Scale factor") }],
  splitBody: [{ path: 'offset', kind: 'length', label: tr("Split offset") }],
  baseFlange: [
    { path: 'thickness', kind: 'length', label: tr("Sheet thickness") },
    { path: 'bendRadius', kind: 'length', label: tr("Bend radius") },
  ],
  edgeFlange: [
    { path: 'length', kind: 'length', label: tr("Flange length") },
    { path: 'angle', kind: 'angle', label: tr("Bend angle") },
  ],
  moveBody: [
    { path: 'dx', kind: 'length', label: tr("X offset") },
    { path: 'dy', kind: 'length', label: tr("Y offset") },
    { path: 'dz', kind: 'length', label: tr("Z offset") },
    { path: 'rotX', kind: 'angle', label: tr("X rotation") },
    { path: 'rotY', kind: 'angle', label: tr("Y rotation") },
    { path: 'rotZ', kind: 'angle', label: tr("Z rotation") },
  ],
  thread: [
    { path: 'pitch', kind: 'length', label: tr("Pitch") },
    { path: 'length', kind: 'length', label: tr("Thread length") },
    { path: 'depth', kind: 'length', label: tr("Thread depth") },
  ],
  fillet: [{ path: 'radius', kind: 'length', label: tr("Radius") }],
  chamfer: [
    { path: 'distance', kind: 'length', label: tr("Distance") },
    { path: 'distance2', kind: 'length', label: tr("Distance 2") },
    { path: 'angle', kind: 'angle', label: tr("Angle") },
  ],
  shell: [{ path: 'thickness', kind: 'length', label: tr("Thickness") }],
  hole: [
    { path: 'diameter', kind: 'length', label: tr("Diameter") },
    { path: 'depth', kind: 'length', label: tr("Depth") },
    { path: 'cbDiameter', kind: 'length', label: tr("Counterbore diameter") },
    { path: 'cbDepth', kind: 'length', label: tr("Counterbore depth") },
    { path: 'cb2Diameter', kind: 'length', label: tr("Second counterbore diameter") },
    { path: 'cb2Depth', kind: 'length', label: tr("Second counterbore depth") },
    { path: 'csDiameter', kind: 'length', label: tr("Countersink diameter") },
    { path: 'csAngle', kind: 'angle', label: tr("Countersink angle") },
    { path: 'cdDiameter', kind: 'length', label: tr("Counterdrill diameter") },
    { path: 'cdDepth', kind: 'length', label: tr("Counterdrill depth") },
    { path: 'cdAngle', kind: 'angle', label: tr("Counterdrill angle") },
    { path: 'sfDiameter', kind: 'length', label: tr("Spotface diameter") },
    { path: 'sfDepth', kind: 'length', label: tr("Spotface depth") },
    { path: 'threadPitch', kind: 'length', label: tr("Thread pitch") },
    { path: 'tapDrillDiameter', kind: 'length', label: tr("Tap drill diameter") },
    { path: 'tipAngle', kind: 'angle', label: tr("Drill point angle") },
  ],
  linearPattern: [
    { path: 'dir1.spacing', kind: 'length', label: tr("Spacing") },
    { path: 'dir1.count', kind: 'count', label: tr("Instances") },
    { path: 'dir2.spacing', kind: 'length', label: tr("Spacing (Direction 2)") },
    { path: 'dir2.count', kind: 'count', label: tr("Instances (Direction 2)") },
  ],
  circularPattern: [
    { path: 'angle', kind: 'angle', label: tr("Angle") },
    { path: 'count', kind: 'count', label: tr("Instances") },
  ],
  plane: [{ path: 'offset', kind: 'length', label: tr("Offset") }, { path: 'angle', kind: 'angle', label: tr("Angle") }],
  draft: [{ path: 'angle', kind: 'angle', label: tr("Draft angle") }],
  shaft: [{ path: 'endChamfer', kind: 'length', label: tr("End chamfer") }],
  spurGear: [
    { path: 'module', kind: 'length', label: tr("Module") },
    { path: 'teeth', kind: 'count', label: tr("Teeth") },
    { path: 'pressureAngle', kind: 'angle', label: tr("Pressure angle") },
    { path: 'faceWidth', kind: 'length', label: tr("Face width") },
    { path: 'bore', kind: 'length', label: tr("Bore diameter") },
    { path: 'hubDiameter', kind: 'length', label: tr("Hub diameter") },
    { path: 'hubLength', kind: 'length', label: tr("Hub length") },
  ],
  bevelGear: [
    { path: 'module', kind: 'length', label: tr("Module") },
    { path: 'teeth', kind: 'count', label: tr("Teeth") },
    { path: 'mateTeeth', kind: 'count', label: tr("Mating teeth") },
    { path: 'faceWidth', kind: 'length', label: tr("Face width") },
    { path: 'bore', kind: 'length', label: tr("Bore diameter") },
    { path: 'pressureAngle', kind: 'angle', label: tr("Pressure angle") },
  ],
  wormGear: [
    { path: 'module', kind: 'length', label: tr("Module") },
    { path: 'wormStarts', kind: 'count', label: tr("Worm starts") },
    { path: 'wheelTeeth', kind: 'count', label: tr("Wheel teeth") },
    { path: 'wormDiameter', kind: 'length', label: tr("Worm diameter") },
    { path: 'wormLength', kind: 'length', label: tr("Worm length") },
    { path: 'faceWidth', kind: 'length', label: tr("Face width") },
    { path: 'bore', kind: 'length', label: tr("Bore diameter") },
  ],
  vBelt: [
    { path: 'pulley1', kind: 'length', label: tr("Pulley 1 diameter") },
    { path: 'pulley2', kind: 'length', label: tr("Pulley 2 diameter") },
    { path: 'centerDistance', kind: 'length', label: tr("Center distance") },
    { path: 'beltWidth', kind: 'length', label: tr("Belt width") },
    { path: 'beltThickness', kind: 'length', label: tr("Belt thickness") },
    { path: 'grooves', kind: 'count', label: tr("Grooves") },
  ],
  syncBelt: [
    { path: 'toothPitch', kind: 'length', label: tr("Tooth pitch") },
    { path: 'pulley1', kind: 'count', label: tr("Pulley 1 teeth") },
    { path: 'pulley2', kind: 'count', label: tr("Pulley 2 teeth") },
    { path: 'centerDistance', kind: 'length', label: tr("Center distance") },
    { path: 'beltWidth', kind: 'length', label: tr("Belt width") },
    { path: 'beltThickness', kind: 'length', label: tr("Belt thickness") },
  ],
  sprocket: [
    { path: 'pitch', kind: 'length', label: tr("Chain pitch") },
    { path: 'teeth', kind: 'count', label: tr("Teeth") },
    { path: 'rollerDiameter', kind: 'length', label: tr("Roller diameter") },
    { path: 'toothWidth', kind: 'length', label: tr("Tooth width") },
    { path: 'bore', kind: 'length', label: tr("Bore diameter") },
    { path: 'hubDiameter', kind: 'length', label: tr("Hub diameter") },
    { path: 'hubLength', kind: 'length', label: tr("Hub length") },
  ],
};

const BASE_NAMES: Record<FeatureType, string> = {
  sketch: tr('Sketch'),
  extrude: tr('Extrude'),
  revolve: tr('Revolve'),
  fillet: tr('Fillet'),
  chamfer: tr('Chamfer'),
  shell: tr('Shell'),
  hole: tr('Hole'),
  linearPattern: tr('Linear Pattern'),
  circularPattern: tr('Circular Pattern'),
  mirror: tr('Mirror'),
  plane: tr('Plane'),
  axis: tr('Axis'),
  coil: tr('Coil'),
  sphere: tr('Sphere'),
  rib: tr('Rib'),
  thread: tr('Thread'),
  offsetFace: tr('Offset Face'),
  moveBody: tr('Move Body'),
  scaleBody: tr('Scale Body'),
  splitBody: tr('Split Body'),
  baseFlange: tr('Base Flange'),
  edgeFlange: tr('Edge Flange'),
  flatPattern: tr('Flat Pattern'),
  point: tr('Point'),
  loft: tr('Loft'),
  sweep: tr('Sweep'),
  draft: tr('Draft'),
  shaft: tr('Shaft'),
  spurGear: tr('Spur Gear'),
  bevelGear: tr('Bevel Gear'),
  wormGear: tr('Worm Gear'),
  vBelt: tr('V-Belt Drive'),
  syncBelt: tr('Synchronous Belt'),
  sprocket: tr('Sprocket'),
  import: tr('Imported'),
};

export const FEATURE_LABELS: Record<FeatureType, string> = {
  sketch: tr('Sketch'),
  extrude: tr('Extrude'),
  revolve: tr('Revolve'),
  fillet: tr('Fillet'),
  chamfer: tr('Chamfer'),
  shell: tr('Shell'),
  hole: tr('Hole'),
  linearPattern: tr('Linear Pattern'),
  circularPattern: tr('Circular Pattern'),
  mirror: tr('Mirror'),
  plane: tr('Reference Plane'),
  axis: tr('Axis'),
  coil: tr('Coil'),
  sphere: tr('Sphere'),
  rib: tr('Rib'),
  thread: tr('Thread'),
  offsetFace: tr('Offset Face'),
  moveBody: tr('Move Body'),
  scaleBody: tr('Scale Body'),
  splitBody: tr('Split Body'),
  baseFlange: tr('Base Flange'),
  edgeFlange: tr('Edge Flange'),
  flatPattern: tr('Flat Pattern'),
  point: tr('Point'),
  loft: tr('Loft'),
  sweep: tr('Sweep'),
  draft: tr('Draft'),
  shaft: tr('Shaft'),
  spurGear: tr('Spur Gear'),
  bevelGear: tr('Bevel Gear'),
  wormGear: tr('Worm Gear'),
  vBelt: tr('V-Belt Drive'),
  syncBelt: tr('Synchronous Belt'),
  sprocket: tr('Sprocket'),
  import: tr('Imported Body'),
};

export function featureIcon(f: Feature): string {
  switch (f.type) {
    case 'sketch': return 'sketchFeature';
    case 'extrude': return f.cut ? 'extrudeCut' : 'extrude';
    case 'revolve': return f.cut ? 'revolveCut' : 'revolve';
    case 'loft': return 'loft';
    case 'sweep': return 'sweep';
    case 'coil': return 'sweep';
    case 'sphere': return 'part';
    case 'rib': return 'extrude';
    case 'thread': return 'hole';
    case 'offsetFace': return 'edit';
    case 'moveBody': return 'select';
    case 'scaleBody': return 'select';
    case 'splitBody': return 'select';
    case 'baseFlange': return 'sheetMetal';
    case 'edgeFlange': return 'edgeFlange';
    case 'flatPattern': return 'sheetMetal';
    case 'baseFlange': return 'sheetMetal';
    case 'edgeFlange': return 'sheetMetal';
    case 'import': return 'part';
    default: return f.type;
  }
}

/** Next free display name such as "Extrude3". */
export function nextName(doc: PartDocument, base: string): string {
  let n = 1;
  const names = new Set(doc.features.map((f) => f.name));
  while (names.has(`${base}${n}`)) n++;
  return `${base}${n}`;
}

export function defaultName(doc: PartDocument, type: FeatureType, cut = false): string {
  const base = cut && (type === 'extrude' || type === 'revolve') ? `Cut-${BASE_NAMES[type]}` : BASE_NAMES[type];
  return nextName(doc, base);
}

export const newSketch = (id: Id, name: string, plane: PlaneRef): SketchFeature => ({ id, name, type: 'sketch', plane, entities: [], constraints: [] });

export const newExtrude = (id: Id, name: string, sketch: Id, cut: boolean, depth: number): ExtrudeFeature => ({
  id, name, type: 'extrude', sketch, cut, end: cut ? 'throughAll' : 'blind', depth, flip: false, dir2: null, draft: 0, draftOutward: false, thin: null,
});

export const newRevolve = (id: Id, name: string, sketch: Id, cut: boolean): RevolveFeature => ({
  id, name, type: 'revolve', sketch, cut, axis: null, end: 'blind', angle: 360, flip: false, thin: null,
});

export const newFillet = (id: Id, name: string, radius: number): FilletFeature => ({ id, name, type: 'fillet', edges: [], faces: [], radius });

export const newChamfer = (id: Id, name: string, distance: number): ChamferFeature => ({
  id, name, type: 'chamfer', edges: [], faces: [], mode: 'distance', distance, distance2: distance, angle: 45, flip: false,
});

export const newShell = (id: Id, name: string, thickness: number): ShellFeature => ({ id, name, type: 'shell', faces: [], thickness, outward: false });

export const newHole = (id: Id, name: string, sketch: Id, diameter: number): HoleFeature => ({
  id, name, type: 'hole', sketch, kind: 'simple', diameter, end: 'throughAll', depth: diameter * 2, cbDiameter: diameter * 1.8, cbDepth: diameter * 0.6,
  csDiameter: diameter * 2, csAngle: 90, sfDiameter: diameter * 1.8, sfDepth: diameter * 0.4,
  cb2Diameter: diameter * 2.4, cb2Depth: diameter * 0.4, cdDiameter: diameter * 1.8, cdDepth: diameter * 0.5, cdAngle: 90,
  threadSize: 'Custom', threadPitch: diameter * 0.15, threadClass: '6H', tapDrillDiameter: diameter * 0.85,
  tip: 'drill', tipAngle: 118, flip: false,
});

export const newShaft = (id: Id, name: string): ShaftFeature => ({
  id, name, type: 'shaft',
  segments: [
    { diameter: 25, length: 40 },
    { diameter: 35, length: 60 },
    { diameter: 45, length: 35 },
    { diameter: 30, length: 45 },
  ],
  endChamfer: 1.5,
  keyway: null,
  material: 'steel45',
  power: 5,
  speed: 1450,
  serviceFactor: 1.2,
  allowableShear: 40,
});

export const newSpurGear = (id: Id, name: string): SpurGearFeature => ({
  id, name, type: 'spurGear',
  module: 2, teeth: 24, pressureAngle: 20, faceWidth: 32, bore: 12, hubDiameter: 0, hubLength: 0,
  material: 'steel45', power: 4, speed: 1450, serviceFactor: 1.2,
});

export const newBevelGear = (id: Id, name: string): BevelGearFeature => ({
  id, name, type: 'bevelGear',
  module: 3, teeth: 20, mateTeeth: 40, faceWidth: 18, bore: 14, pressureAngle: 20,
  material: 'steel45', power: 3, speed: 1450, serviceFactor: 1.2,
});

export const newWormGear = (id: Id, name: string): WormGearFeature => ({
  id, name, type: 'wormGear',
  module: 2, wormStarts: 1, wheelTeeth: 40, wormDiameter: 20, wormLength: 45, faceWidth: 20, bore: 12,
  material: 'steel45', power: 3, speed: 1450, serviceFactor: 1.2,
});

export const newVBelt = (id: Id, name: string): VBeltFeature => ({
  id, name, type: 'vBelt',
  pulley1: 100, pulley2: 180, centerDistance: 400, beltWidth: 25, beltThickness: 8, grooves: 2,
  material: 'steel45', power: 5, speed: 1450, serviceFactor: 1.2,
});

export const newSyncBelt = (id: Id, name: string): SyncBeltFeature => ({
  id, name, type: 'syncBelt',
  toothPitch: 8, pulley1: 24, pulley2: 40, centerDistance: 400, beltWidth: 20, beltThickness: 6,
  material: 'steel45', power: 5, speed: 1450, serviceFactor: 1.2,
});

export const newSprocket = (id: Id, name: string): SprocketFeature => ({
  id, name, type: 'sprocket',
  pitch: 12.7, teeth: 19, rollerDiameter: 7.92, toothWidth: 7.5, bore: 12, hubDiameter: 0, hubLength: 0,
  material: 'steel45', power: 3, speed: 500, serviceFactor: 1.2,
});

export const newAxis = (id: Id, name: string): AxisFeature => ({
  id, name, type: 'axis', kind: 'cylinder', face: null, edge: null, points: [], ref: null, point: null, flip: false,
});

export const newPoint = (id: Id, name: string): PointFeature => ({
  id, name, type: 'point', kind: 'vertex', point: null, edge: null, face: null, edge2: null, plane: null,
});

export const newFlatPattern = (id: Id, name: string): FlatPatternFeature => ({
  id, name, type: 'flatPattern', kFactor: 0.5,
});

export const newEdgeFlange = (id: Id, name: string): EdgeFlangeFeature => ({
  id, name, type: 'edgeFlange', edge: { name: '', sig: { type: 'line', m: [0, 0, 0], len: 0 } }, length: 20, angle: 90, flip: false,
});

export const newBaseFlange = (id: Id, name: string): BaseFlangeFeature => ({
  id, name, type: 'baseFlange', sketch: '', thickness: 2, bendRadius: 2, flip: false,
});

export const newSplitBody = (id: Id, name: string): SplitBodyFeature => ({
  id, name, type: 'splitBody', axis: 'x', offset: 0, flip: false,
});

export const newScaleBody = (id: Id, name: string): ScaleBodyFeature => ({
  id, name, type: 'scaleBody', factor: 1.5,
});

export const newMoveBody = (id: Id, name: string): MoveBodyFeature => ({
  id, name, type: 'moveBody', dx: 10, dy: 0, dz: 0, rotX: 0, rotY: 0, rotZ: 0,
});

export const newOffsetFace = (id: Id, name: string): OffsetFaceFeature => ({
  id, name, type: 'offsetFace', face: null, offset: 2,
});

export const newThread = (id: Id, name: string): ThreadFeature => ({
  id, name, type: 'thread', face: null, pitch: 2, length: 20, depth: 1.2, left: false,
});

export const newRib = (id: Id, name: string, thickness: number, depth: number): RibFeature => ({
  id, name, type: 'rib', sketch: null, thickness, depth, symmetric: false, flip: false, cut: false,
});

export const newSphere = (id: Id, name: string): SphereFeature => ({ id, name, type: 'sphere', radius: 10, center: [0, 0, 0] });

export const newCoil = (id: Id, name: string): CoilFeature => ({
  id, name, type: 'coil', profile: null, pitch: 5, revolutions: 5, height: 25, byHeight: false, left: false, cut: false,
});

export const newLinearPattern = (id: Id, name: string, seeds: Id[], spacing: number): LinearPatternFeature => ({
  id, name, type: 'linearPattern', seeds, dir1: { ref: null, spacing, count: 3, flip: false }, dir2: null,
});

export const newCircularPattern = (id: Id, name: string, seeds: Id[]): CircularPatternFeature => ({
  id, name, type: 'circularPattern', seeds, axis: null, angle: 360, count: 4, equal: true, flip: false,
});

export const newMirror = (id: Id, name: string, seeds: Id[]): MirrorFeature => ({ id, name, type: 'mirror', seeds, plane: null });

export const newPlane = (id: Id, name: string, ref: PlaneRef | null, offset: number): PlaneFeature =>
  ({ id, name, type: 'plane', kind: 'offset', ref, offset, flip: false });

export const newLoft = (id: Id, name: string, profiles: Id[], cut: boolean): LoftFeature => ({ id, name, type: 'loft', profiles, cut, ruled: false });

export const newSweep = (id: Id, name: string, cut: boolean): SweepFeature => ({ id, name, type: 'sweep', profile: null, path: null, cut });

export const newDraft = (id: Id, name: string): DraftFeature => ({ id, name, type: 'draft', faces: [], neutral: null, angle: 3, flip: false });

/** Features that consume a sketch (the sketch is shown nested under them). */
export function consumedSketches(f: Feature): Id[] {
  switch (f.type) {
    case 'extrude':
    case 'revolve':
    case 'hole':
      return [f.sketch];
    case 'loft':
      return f.profiles;
    case 'sweep':
      return [f.profile, f.path].filter((x): x is Id => !!x);
    case 'coil':
      return f.profile ? [f.profile] : [];
    case 'rib':
      return f.sketch ? [f.sketch] : [];
    default:
      return [];
  }
}

/**
 * Ids of the features that created a named face or edge. Face names start
 * with the creating feature ("f3:cap1"), patterned and mirrored copies add
 * "@<pattern>.<n>", and edge names join the names of their faces with "|".
 */
export function refFeatureIds(name: string): Id[] {
  const out: Id[] = [];
  for (const part of name.split('|')) {
    const [base, ...copies] = part.replace(/#\d+$/, '').split('@');
    const i = base.indexOf(':');
    if (i > 0) out.push(base.slice(0, i));
    for (const c of copies) { const id = c.split('.')[0]; if (id) out.push(id); }
  }
  return out;
}

/** Ids of features a feature depends on (for delete warnings and ordering). */
export function dependencies(f: Feature): Id[] {
  const out = new Set<Id>(consumedSketches(f));
  const visitName = (name: string) => { for (const id of refFeatureIds(name)) if (id !== f.id) out.add(id); };
  const visitPlane = (p: PlaneRef | null | undefined) => {
    if (p?.kind === 'feature') out.add(p.id);
    else if (p?.kind === 'face') visitName(p.face.name);
  };
  const visitAxis = (a: AxisRef | null | undefined) => {
    if (a?.kind === 'sketchLine') out.add(a.sketch);
    else if (a?.kind === 'edge') visitName(a.edge.name);
    else if (a?.kind === 'face') visitName(a.face.name);
  };
  if (f.type === 'sketch') {
    visitPlane(f.plane);
    // Geometry projected from the model depends on the features that made its edges.
    for (const e of f.entities) {
      if (e.ext?.kind === 'edge') visitName(e.ext.edge.name);
      else if (e.ext?.kind === 'vertex') e.ext.edges.forEach((r) => visitName(r.name));
    }
  }
  if (f.type === 'plane') {
    visitPlane(f.ref);
    visitPlane(f.ref2);
    visitAxis(f.axis);
    // A tangent plane and a plane through two edges stay attached to the faces
    // and edges they were made from.
    if (f.face) visitName(f.face.name);
    for (const e of f.edges ?? []) visitName(e.name);
  }
  if (f.type === 'offsetFace') {
    if (f.face) visitName(f.face.name);
  }
  if (f.type === 'baseFlange') visitName(f.sketch);
  if (f.type === 'edgeFlange') visitName(f.edge.name);
  if (f.type === 'thread') {
    if (f.face) visitName(f.face.name);
  }
  if (f.type === 'axis') {
    visitPlane(f.ref);
    if (f.face) visitName(f.face.name);
    if (f.edge) visitName(f.edge.name);
  }
  if (f.type === 'point') {
    visitPlane(f.plane);
    if (f.face) visitName(f.face.name);
    if (f.edge) visitName(f.edge.name);
    if (f.edge2) visitName(f.edge2.name);
  }
  if (f.type === 'hole' && f.toFace) visitName(f.toFace.name);
  if (f.type === 'extrude' && f.toFace) visitName(f.toFace.name);
  if (f.type === 'mirror') { visitPlane(f.plane); f.seeds.forEach((s) => out.add(s)); }
  if (f.type === 'draft') { visitPlane(f.neutral); f.faces.forEach((r) => visitName(r.name)); }
  if (f.type === 'linearPattern' || f.type === 'circularPattern') f.seeds.forEach((s) => out.add(s));
  if (f.type === 'revolve' || f.type === 'circularPattern') visitAxis(f.axis);
  if (f.type === 'linearPattern') for (const d of [f.dir1, f.dir2]) visitAxis(d?.ref);
  if (f.type === 'fillet' || f.type === 'chamfer') { f.edges.forEach((r) => visitName(r.name)); f.faces.forEach((r) => visitName(r.name)); }
  if (f.type === 'shell') f.faces.forEach((r) => visitName(r.name));
  return [...out];
}

export function getPath(obj: unknown, path: string): unknown {
  let cur = obj as Record<string, unknown> | null;
  for (const k of path.split('.')) {
    if (cur == null) return undefined;
    cur = cur[k] as Record<string, unknown> | null;
  }
  return cur;
}

export function setPath(obj: unknown, path: string, value: unknown) {
  const keys = path.split('.');
  let cur = obj as Record<string, unknown>;
  for (let i = 0; i < keys.length - 1; i++) {
    if (cur[keys[i]] == null) return;
    cur = cur[keys[i]] as Record<string, unknown>;
  }
  cur[keys[keys.length - 1]] = value;
}
