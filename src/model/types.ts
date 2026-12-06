// Part document model. Everything here is plain JSON so a document can be
// saved, diffed for undo, and posted to the geometry worker unchanged.
// Lengths are stored in millimetres and angles in degrees regardless of the
// display unit system.

import type { Vec2, Vec3, Frame } from '../math/vec';

export type Id = string;

/** A numeric parameter: a literal, or an expression string such as "=Width/2". */
export type Param = number | string;

export type UnitSystem = 'MMGS' | 'CGS' | 'MKS' | 'IPS';
export type BasePlane = 'front' | 'top' | 'right';

// ---- Topology references ----
// Faces are named after the feature and sketch entity that created their
// surface, so references survive dimension changes. The geometric signature
// is a fallback used to disambiguate split faces.

export interface FaceSig {
  type: string;
  c: Vec3;
  n?: Vec3;
  area: number;
}

export interface EdgeSig {
  type: string;
  m: Vec3;
  len: number;
}

export interface FaceRef {
  name: string;
  sig: FaceSig;
}

export interface EdgeRef {
  name: string;
  sig: EdgeSig;
}

export interface VertexRef {
  p: Vec3;
}

export type PlaneRef =
  | { kind: 'base'; plane: BasePlane }
  | { kind: 'feature'; id: Id }
  | { kind: 'face'; face: FaceRef };

export type AxisRef =
  | { kind: 'base'; axis: 'x' | 'y' | 'z' }
  | { kind: 'edge'; edge: EdgeRef }
  | { kind: 'face'; face: FaceRef }
  | { kind: 'sketchLine'; sketch: Id; entity: Id }
  /** A construction axis feature. */
  | { kind: 'feature'; id: Id };

// ---- Sketch ----

/**
 * Link from projected sketch geometry to the model. Every rebuild puts the
 * entity back on its model edge (or vertex), and the solver holds it fixed.
 * - edge: a line, arc or circle on the projected edge; a point for a straight
 *   edge seen end-on.
 * - vertex: a point on a model vertex, found again as the end the edges
 *   meeting there share (p is where it was, to pick between candidates).
 */
export type ExtRef =
  | { kind: 'edge'; edge: EdgeRef }
  | { kind: 'vertex'; edges: EdgeRef[]; p: Vec3 };

export interface SkBase {
  id: Id;
  construction?: boolean;
  /** Projected from the model and kept linked to it. */
  ext?: ExtRef;
}

export interface SkPoint extends SkBase {
  t: 'point';
  x: number;
  y: number;
}

export interface SkLine extends SkBase {
  t: 'line';
  a: Id;
  b: Id;
}

export interface SkCircle extends SkBase {
  t: 'circle';
  c: Id;
  r: number;
}

/** Counter-clockwise arc around c from a to b. */
export interface SkArc extends SkBase {
  t: 'arc';
  c: Id;
  a: Id;
  b: Id;
}

/** Smooth curve through its points (centripetal Catmull-Rom, exported as Beziers). */
export interface SkSpline extends SkBase {
  t: 'spline';
  pts: Id[];
}

export type SkEntity = SkPoint | SkLine | SkCircle | SkArc | SkSpline;
export type SkCurve = SkLine | SkCircle | SkArc | SkSpline;

export type RelationType =
  | 'coincident'
  | 'horizontal'
  | 'vertical'
  | 'parallel'
  | 'perpendicular'
  | 'tangent'
  | 'equal'
  | 'concentric'
  | 'midpoint'
  | 'collinear'
  | 'fix'
  | 'symmetric';

export type DimensionType = 'distance' | 'hdistance' | 'vdistance' | 'radius' | 'diameter' | 'angle';

export interface SkRelation {
  id: Id;
  type: RelationType;
  refs: Id[];
  /** Tangent circles: true when one lies inside the other. */
  internal?: boolean;
}

export interface SkDimension {
  id: Id;
  type: DimensionType;
  refs: Id[];
  value: Param;
  /** Reference (driven) dimensions report a value without constraining. */
  driven?: boolean;
  /** Label position in sketch coordinates. */
  at: Vec2;
  /** Dimension name used in equations, e.g. D1. */
  name: string;
  /** Angle dimensions: which of the four angles between two lines is meant. */
  sector?: number;
}

export type SkConstraint = SkRelation | SkDimension;

export const isDimension = (c: SkConstraint): c is SkDimension =>
  c.type === 'distance' || c.type === 'hdistance' || c.type === 'vdistance' ||
  c.type === 'radius' || c.type === 'diameter' || c.type === 'angle';

// ---- Features ----

export interface FeatureBase {
  id: Id;
  name: string;
  suppressed?: boolean;
  hidden?: boolean;
}

export interface SketchFeature extends FeatureBase {
  type: 'sketch';
  plane: PlaneRef;
  entities: SkEntity[];
  constraints: SkConstraint[];
  /** Plane frame resolved at the last rebuild (kept for display while editing). */
  frame?: Frame;
}

export type EndCondition = 'blind' | 'throughAll' | 'midPlane' | 'toObject';

export interface ExtrudeDir2 {
  end: 'blind' | 'throughAll';
  depth: Param;
}

export interface ThinOptions {
  thickness: Param;
  /** one side (direction of the profile normal), the other side, or both. */
  side: 'outside' | 'inside' | 'mid';
}

export interface ExtrudeFeature extends FeatureBase {
  type: 'extrude';
  sketch: Id;
  cut: boolean;
  end: EndCondition;
  depth: Param;
  flip: boolean;
  dir2: ExtrudeDir2 | null;
  draft: Param;
  draftOutward: boolean;
  thin: ThinOptions | null;
  /** Keep only the intersection of the extrusion and the body (Fusion's Intersect). */
  intersect?: boolean;
  /** Keep the new solid as its own body instead of joining the existing one. */
  newBody?: boolean;
  /** Start the extrusion this far from the sketch plane along the direction (Fusion's Start offset). */
  startOffset?: Param;
  /** To Object: the planar face the extrusion stops at. */
  toFace?: FaceRef | null;
  /** Optional sample points (sketch coordinates) choosing which regions to use. */
  contours?: Vec2[];
}

export interface RevolveFeature extends FeatureBase {
  type: 'revolve';
  sketch: Id;
  cut: boolean;
  /** null picks the sketch's first centerline. */
  axis: AxisRef | null;
  end: 'blind' | 'midPlane';
  angle: Param;
  flip: boolean;
  thin: ThinOptions | null;
  /** Keep only the intersection of the revolution and the body (Fusion's Intersect). */
  intersect?: boolean;
  contours?: Vec2[];
}

export interface FilletFeature extends FeatureBase {
  type: 'fillet';
  edges: EdgeRef[];
  faces: FaceRef[];
  radius: Param;
}

/** A sheet-metal base flange: a sketched profile thickened to the sheet thickness. */
export interface BaseFlangeFeature extends FeatureBase {
  type: 'baseFlange';
  sketch: Id;
  thickness: Param;
  /** Inner bend radius kept for edge flanges and the flat pattern. */
  bendRadius: Param;
  /** Extrude against the sketch normal. */
  flip: boolean;
  /** Optional sample points choosing which sketch regions to use. */
  contours?: Vec2[];
}

/** A sheet-metal edge flange: a wall bent up along a straight edge of the sheet. */
export interface EdgeFlangeFeature extends FeatureBase {
  type: 'edgeFlange';
  edge: EdgeRef;
  length: Param;
  /** Bend angle in degrees, measured from the base sheet. */
  angle: Param;
  /** Flange on the other side of the sheet. */
  flip: boolean;
  /** Sheet thickness when the part has no base flange to take it from. */
  thickness?: Param;
}

/** Unfolds the sheet metal: the base flange plus every edge flange laid flat. */
export interface FlatPatternFeature extends FeatureBase {
  type: 'flatPattern';
  /** Neutral-axis factor used for the bend allowance (0.5 is a common default). */
  kFactor: Param;
}

export interface ChamferFeature extends FeatureBase {
  type: 'chamfer';
  edges: EdgeRef[];
  faces: FaceRef[];
  mode: 'distance' | 'distanceAngle' | 'twoDistance';
  distance: Param;
  distance2: Param;
  angle: Param;
  flip: boolean;
}

export interface ShellFeature extends FeatureBase {
  type: 'shell';
  faces: FaceRef[];
  thickness: Param;
  outward: boolean;
}

export type HoleKind = 'simple' | 'counterbore' | 'doubleCounterbore' | 'countersink' | 'counterdrill' | 'spotface' | 'tapped';
export type HoleTip = 'flat' | 'drill';
export type HoleEnd = 'blind' | 'throughAll' | 'toObject';

export interface HoleFeature extends FeatureBase {
  type: 'hole';
  /** Sketch whose points mark hole centres; the sketch plane sets the direction. */
  sketch: Id;
  kind: HoleKind;
  diameter: Param;
  end: HoleEnd;
  depth: Param;
  /** To Object: the planar face the hole stops at. */
  toFace?: FaceRef | null;
  cbDiameter: Param;
  cbDepth: Param;
  csDiameter: Param;
  csAngle: Param;
  /** Second, larger counterbore for a double-counterbored hole. */
  cb2Diameter?: Param;
  cb2Depth?: Param;
  /** Counterdrill cylindrical recess and its tapered transition into the hole. */
  cdDiameter?: Param;
  cdDepth?: Param;
  cdAngle?: Param;
  /** Spotface seat dimensions (older documents do not contain these). */
  sfDiameter?: Param;
  sfDepth?: Param;
  /** Thread metadata for a tapped hole. The cut is made at the tap drill diameter. */
  threadSize?: string;
  threadPitch?: Param;
  threadClass?: string;
  tapDrillDiameter?: Param;
  /** Blind-hole bottom: flat or a conical drill point beyond the nominal depth. */
  tip?: HoleTip;
  tipAngle?: Param;
  flip: boolean;
}

export interface PatternDir {
  ref: AxisRef | null;
  spacing: Param;
  count: Param;
  flip: boolean;
}

export interface LinearPatternFeature extends FeatureBase {
  type: 'linearPattern';
  seeds: Id[];
  dir1: PatternDir;
  dir2: PatternDir | null;
}

export interface CircularPatternFeature extends FeatureBase {
  type: 'circularPattern';
  seeds: Id[];
  axis: AxisRef | null;
  angle: Param;
  count: Param;
  equal: boolean;
  flip: boolean;
}

export interface MirrorFeature extends FeatureBase {
  type: 'mirror';
  /** Features to mirror; empty mirrors the whole body. */
  seeds: Id[];
  plane: PlaneRef | null;
}

/** How a reference plane is defined. Files written before plane types have only ref/offset and are offset planes. */
export type PlaneKind = 'offset' | 'midplane' | 'angle' | 'tangent' | 'twoEdges' | 'threePoints';

export interface PlaneFeature extends FeatureBase {
  type: 'plane';
  kind?: PlaneKind;
  ref: PlaneRef | null;
  /** Offset plane: distance along the normal. */
  offset: Param;
  flip: boolean;
  /** Midplane: the second parallel reference. */
  ref2?: PlaneRef | null;
  /** Plane at angle: the axis to rotate about, and the angle in degrees. */
  axis?: AxisRef | null;
  angle?: Param;
  /** Tangent plane: the curved face it touches, and where it touches it (defaults to the face centre). */
  face?: FaceRef | null;
  point?: Vec3 | null;
  /** Plane through two edges (both straight) or through three points. */
  edges?: EdgeRef[];
  points?: Vec3[];
}

/** How a construction axis is defined, like Fusion's axis types. */
export type AxisKind = 'cylinder' | 'twoPoints' | 'edge' | 'perpendicular';

/**
 * A construction axis: the axis of a cylindrical/conical face, the line
 * through two points, a straight or circular edge, or a plane's normal
 * through a point.
 */
export interface AxisFeature extends FeatureBase {
  type: 'axis';
  kind?: AxisKind;
  /** Cylinder-like face whose axis is used (cylinder). */
  face?: FaceRef | null;
  /** The edge used directly (edge), straight or circular. */
  edge?: EdgeRef | null;
  /** Two points the axis runs through (twoPoints). */
  points?: Vec3[];
  /** Plane whose normal gives the direction (perpendicular). */
  ref?: PlaneRef | null;
  /** Point the perpendicular axis starts at (perpendicular). */
  point?: Vec3 | null;
  /** Reverse the arrow of the axis. */
  flip?: boolean;
}

/** How a construction point is defined, like Fusion's point types. */
export type PointKind = 'vertex' | 'midpoint' | 'center' | 'faceCenter' | 'intersection';

/** A construction point: a vertex, an edge midpoint, a centre, or a line/plane intersection. */
export interface PointFeature extends FeatureBase {
  type: 'point';
  kind?: PointKind;
  /** Picked vertex position (vertex). */
  point?: Vec3 | null;
  /** Edge whose midpoint (midpoint) or centre (center) is used. */
  edge?: EdgeRef | null;
  /** Face whose centre is used (faceCenter). */
  face?: FaceRef | null;
  /** Line edge or axis crossed with a plane (intersection). */
  edge2?: EdgeRef | null;
  plane?: PlaneRef | null;
}

/**
 * A coil (helix) swept from a circular profile. The profile's sketch plane
 * sets the axis through the sketch origin, and the profile's distance from
 * that origin is the coil radius.
 */
export interface CoilFeature extends FeatureBase {
  type: 'coil';
  /** Sketch holding one circle, offset from the sketch origin. */
  profile: Id | null;
  /** Axial distance per turn. */
  pitch: Param;
  /** Number of turns (when sized by revolutions). */
  revolutions: Param;
  /** Overall height (when sized by height). */
  height: Param;
  /** Size the coil by its height instead of its revolutions. */
  byHeight: boolean;
  /** Left-hand winding. */
  left: boolean;
  /** Cut the coil out instead of adding it. */
  cut: boolean;
}

/** A sphere primitive at a point; used by library parts such as bearing balls. */
export interface SphereFeature extends FeatureBase {
  type: 'sphere';
  radius: Param;
  center: Vec3;
}

/**
 * A rib: each straight line in the sketch is thickened into a wall of the
 * given thickness and extruded along the sketch plane's normal.
 */
export interface RibFeature extends FeatureBase {
  type: 'rib';
  sketch: Id | null;
  /** Wall thickness, centred on the sketch line. */
  thickness: Param;
  /** Extrusion depth along the sketch plane normal. */
  depth: Param;
  /** Extrude half each way about the sketch plane. */
  symmetric: boolean;
  flip: boolean;
  cut: boolean;
}

/**
 * A thread cut into a cylindrical face: a triangular groove swept along a
 * helix about the face's axis.
 */
export interface ThreadFeature extends FeatureBase {
  type: 'thread';
  /** Cylindrical face to thread. */
  face: FaceRef | null;
  pitch: Param;
  /** Threaded length along the axis. */
  length: Param;
  /** Radial depth of the thread; about 0.61 x pitch for a 60 degree thread. */
  depth: Param;
  /** Start the thread this far along the axis from the face centre. */
  offset?: Param;
  left: boolean;
}

/**
 * Direct modelling: pushes a planar face along its normal. Positive adds
 * material over the face, negative removes a layer.
 */
export interface OffsetFaceFeature extends FeatureBase {
  type: 'offsetFace';
  face: FaceRef | null;
  /** Distance along the face normal (mm); negative cuts in. */
  offset: Param;
}

/** Moves the whole body by a vector (Fusion's Move Body, translation only). */
export interface MoveBodyFeature extends FeatureBase {
  type: 'moveBody';
  dx: Param;
  dy: Param;
  dz: Param;
  /** Rotation about the world X/Y/Z axes, in degrees, applied after the offset. */
  rotX?: Param;
  rotY?: Param;
  rotZ?: Param;
}

/** Uniformly scales the whole body about the world origin (Fusion's Scale). */
export interface ScaleBodyFeature extends FeatureBase {
  type: 'scaleBody';
  factor: Param;
}

/** Splits the body with an axis-aligned plane and keeps one side (Fusion's Split Body). */
export interface SplitBodyFeature extends FeatureBase {
  type: 'splitBody';
  axis: AssemblyAxis;
  offset: Param;
  /** Keep the side below the plane instead of above. */
  flip: boolean;
  /** Keep both halves as separate bodies instead of discarding one. */
  keepBoth?: boolean;
}

export interface LoftFeature extends FeatureBase {
  type: 'loft';
  profiles: Id[];
  cut: boolean;
  ruled: boolean;
}

export interface SweepFeature extends FeatureBase {
  type: 'sweep';
  profile: Id | null;
  path: Id | null;
  cut: boolean;
}

export interface DraftFeature extends FeatureBase {
  type: 'draft';
  faces: FaceRef[];
  neutral: PlaneRef | null;
  angle: Param;
  flip: boolean;
}

/** A stepped shaft generator segment: a cylinder of one diameter and length. */
export interface ShaftSegment {
  diameter: Param;
  length: Param;
}

/** A keyway cut into one segment, on top of the shaft. */
export interface ShaftKeyway {
  segment: number;
  width: Param;
  depth: Param;
  length: Param;
}

/**
 * Mechanical shaft design: a stepped shaft along +X with optional end chamfers
 * and one keyway, plus the loads used for the torsional sizing check.
 */
export interface ShaftFeature extends FeatureBase {
  type: 'shaft';
  segments: ShaftSegment[];
  /** 45-degree chamfer at both ends (millimetres, 0 for none). */
  endChamfer: Param;
  keyway: ShaftKeyway | null;
  /** Mechanical inputs for the sizing report (they do not change the solid). */
  material: string;
  power: Param;
  speed: Param;
  serviceFactor: Param;
  allowableShear: Param;
}

/**
 * Power transmission generators (the Mechanical ribbon): gears, worm drives,
 * belt drives and chain sprockets. Dimensions are millimetres, angles degrees,
 * power kilowatts and speed rpm; the load fields only size the design report.
 */
export interface SpurGearFeature extends FeatureBase {
  type: 'spurGear';
  /** Normal module. */
  module: Param;
  teeth: Param;
  pressureAngle: Param;
  faceWidth: Param;
  bore: Param;
  /** Hub outside diameter (0 for none) and its total length. */
  hubDiameter: Param;
  hubLength: Param;
  material: string;
  power: Param;
  speed: Param;
  serviceFactor: Param;
}

/** A straight bevel gear; mateTeeth sets the 90-degree pitch cone angle. */
export interface BevelGearFeature extends FeatureBase {
  type: 'bevelGear';
  module: Param;
  teeth: Param;
  mateTeeth: Param;
  faceWidth: Param;
  bore: Param;
  pressureAngle: Param;
  material: string;
  power: Param;
  speed: Param;
  serviceFactor: Param;
}

/** A worm and worm wheel pair at a 90-degree shaft angle. */
export interface WormGearFeature extends FeatureBase {
  type: 'wormGear';
  module: Param;
  /** Number of worm starts (1 to 4). */
  wormStarts: Param;
  wheelTeeth: Param;
  wormDiameter: Param;
  wormLength: Param;
  faceWidth: Param;
  bore: Param;
  material: string;
  power: Param;
  speed: Param;
  serviceFactor: Param;
}

/** A two-sheave V-belt drive: grooved sheaves plus the belt around them. */
export interface VBeltFeature extends FeatureBase {
  type: 'vBelt';
  pulley1: Param;
  pulley2: Param;
  centerDistance: Param;
  /** Total axial belt width. */
  beltWidth: Param;
  beltThickness: Param;
  grooves: Param;
  material: string;
  power: Param;
  speed: Param;
  serviceFactor: Param;
}

/** A two-pulley synchronous belt drive; pulley sizes are tooth counts. */
export interface SyncBeltFeature extends FeatureBase {
  type: 'syncBelt';
  /** Tooth pitch of the belt and pulleys (mm). */
  toothPitch: Param;
  pulley1: Param;
  pulley2: Param;
  centerDistance: Param;
  beltWidth: Param;
  beltThickness: Param;
  material: string;
  power: Param;
  speed: Param;
  serviceFactor: Param;
}

/** A roller chain sprocket. */
export interface SprocketFeature extends FeatureBase {
  type: 'sprocket';
  pitch: Param;
  teeth: Param;
  rollerDiameter: Param;
  toothWidth: Param;
  bore: Param;
  hubDiameter: Param;
  hubLength: Param;
  material: string;
  power: Param;
  speed: Param;
  serviceFactor: Param;
}

export interface ImportFeature extends FeatureBase {
  type: 'import';
  format: 'step' | 'brep';
  /** Key into PartDocument.blobs holding the file text. */
  blob: Id;
  fileName: string;
}

export type Feature =
  | SketchFeature
  | ExtrudeFeature
  | RevolveFeature
  | FilletFeature
  | ChamferFeature
  | ShellFeature
  | HoleFeature
  | LinearPatternFeature
  | CircularPatternFeature
  | MirrorFeature
  | PlaneFeature
  | CoilFeature
  | SphereFeature
  | RibFeature
  | ThreadFeature
  | OffsetFaceFeature
  | MoveBodyFeature
  | ScaleBodyFeature
  | SplitBodyFeature
  | BaseFlangeFeature
  | EdgeFlangeFeature
  | FlatPatternFeature
  | AxisFeature
  | PointFeature
  | LoftFeature
  | SweepFeature
  | DraftFeature
  | ShaftFeature
  | SpurGearFeature
  | BevelGearFeature
  | WormGearFeature
  | VBeltFeature
  | SyncBeltFeature
  | SprocketFeature
  | ImportFeature;

export type FeatureType = Feature['type'];

export interface Variable {
  id: Id;
  name: string;
  expr: string;
  /** Display unit of the value: a length, an angle, or a plain number. */
  unit?: 'length' | 'angle' | 'number';
  /** Free note shown in the parameter table. */
  comment?: string;
}

export interface MaterialRef {
  name: string;
  /** kg/m^3 */
  density: number;
}

/** A component placed in an assembly. Lengths are millimetres; rotation is XYZ in degrees. */
export interface ComponentTransform {
  position: Vec3;
  rotation: Vec3;
}

/**
 * An assembly owns the part documents it places, so a saved assembly is
 * portable and does not depend on other files remaining in the same folder.
 */
export interface AssemblyComponent {
  id: Id;
  name: string;
  part: PartDocument;
  transform: ComponentTransform;
  visible: boolean;
  /** A grounded component is the reference for assembly mates. */
  fixed?: boolean;
  /** Configuration of this component's part used by this occurrence; null = the part's base. */
  configuration?: Id | null;
  /** Suppressed components keep their place but are not built, drawn or listed in the BOM. */
  suppressed?: boolean;
}

export type AssemblyAxis = 'x' | 'y' | 'z';
export type AssemblyConnectorKind = 'origin' | 'x' | 'y' | 'z' | 'xy' | 'xz' | 'yz';
export type AssemblyMateType = 'coincident' | 'distance' | 'angle' | 'parallel' | 'perpendicular' | 'flush';

/** A lightweight assembly mate between the origins of two components. */
export interface AssemblyMate {
  id: Id;
  name: string;
  type: AssemblyMateType;
  /** Reference component. */
  a: Id;
  /** Driven component. */
  b: Id;
  /** Connector on the reference component. */
  aRef?: AssemblyConnectorKind;
  /** Connector on the driven component. */
  bRef?: AssemblyConnectorKind;
  axis: AssemblyAxis;
  value: number;
}

export type AssemblyJointType = 'rigid' | 'revolute' | 'prismatic' | 'cylindrical' | 'planar' | 'ball' | 'pinSlot';

/**
 * Where a joint grips a component: its origin, a planar face or an edge. The
 * point and direction are stored in world space as they were when the joint
 * was created, so the joint keeps its placement.
 */
export interface AssemblyJointRef {
  kind: 'origin' | 'face' | 'edge';
  /** Face or edge name as built (empty for the origin). */
  name?: string;
  /** Contact point and direction (face normal or edge direction). */
  p?: Vec3;
  d?: Vec3;
}

/** A joint drives one component from its constrained position. */
export interface AssemblyJoint {
  id: Id;
  name: string;
  type: AssemblyJointType;
  component: Id;
  axis: AssemblyAxis;
  /** Secondary axis for planar/ball/cylindrical degrees of freedom. */
  axis2?: AssemblyAxis;
  /** Degrees for revolute joints, millimetres for prismatic joints. */
  value: number;
  min: number;
  max: number;
  /** Secondary motion value. Degrees for revolute/ball axes, mm for translation axes. */
  value2?: number;
  min2?: number;
  max2?: number;
  /** Two-component joint: the component this one is assembled to. */
  relativeTo?: Id;
  /**
   * Placement of this component in the reference component's frame, captured
   * when the joint was made. The driven component follows the reference.
   */
  offset?: ComponentTransform;
  /** The geometry the joint was made between, for editing and the tree. */
  aRef?: AssemblyJointRef;
  bRef?: AssemblyJointRef;
  /** Mate the picked faces instead of aligning their normals (face joints). */
  flip?: boolean;
}

/** How a component pattern lays out its copies. */
export type ComponentPatternType = 'circular' | 'rectangular';

/**
 * Copies of components around an axis or along direction(s). The pattern
 * lives in the assembly; the build makes the instances without storing them
 * as separate components, and the bill of materials counts them.
 */
export interface ComponentPattern {
  id: Id;
  name: string;
  type: ComponentPatternType;
  /** Seed components; the pattern adds copies of each. */
  components: Id[];
  /** Circular patterns: the assembly axis to turn about, total angle and count (the seed counts). */
  axis?: AssemblyAxis;
  /** Total sweep in degrees (360 for a full turn). */
  angle?: number;
  count?: number;
  /** Rectangular patterns: up to two directions, spacing and count along each. */
  dir1?: AssemblyAxis;
  spacing1?: number;
  count1?: number;
  dir2?: AssemblyAxis | null;
  spacing2?: number;
  count2?: number;
}

export interface PartDocument {
  format: 'parametric-part';
  version: 1;
  /** Omitted in files written before assemblies existed; such files are parts. */
  kind?: 'part' | 'assembly';
  name: string;
  units: UnitSystem;
  /** Decimal places shown for lengths. */
  decimals: number;
  material: MaterialRef | null;
  color: string;
  variables: Variable[];
  /** Named parameter sets; missing overrides inherit the base variable expression. */
  configurations?: ParameterConfiguration[];
  activeConfiguration?: Id | null;
  features: Feature[];
  /** Features at index >= rollback are rolled back (not built). null = none. */
  rollback: number | null;
  /** Large payloads (imported geometry) kept out of undo snapshots. */
  blobs: Record<Id, string>;
  /** 2D drawing of the part (sheet with projected views), if created. */
  drawing?: DrawingDoc | null;
  /** Placed part documents. Only used when kind is "assembly". */
  components?: AssemblyComponent[];
  mates?: AssemblyMate[];
  joints?: AssemblyJoint[];
  /** Resource-center origin of this part, used to align its connection points when mating. */
  libraryPart?: { familyId: string; designation: string; points: { name: string; kind: string; origin: Vec3; direction?: Vec3 }[] };
  /** Component patterns (circular/rectangular arrays of parts). */
  componentPatterns?: ComponentPattern[];
  /** Exploded-view offset (mm) applied to every component away from the assembly centre; 0/undefined is assembled. */
  explode?: number;
  /** Exploded-view direction: radial from the centre (default) or along a world axis. */
  explodeAxis?: AssemblyAxis;
  /** Contact sets: components that move together when one of them is moved. */
  contactSets?: Id[][];
  nextId: number;
  created: number;
  modified: number;
}

export interface ParameterConfiguration {
  id: Id;
  name: string;
  /** Variable id -> value or expression for this configuration. */
  overrides: Record<Id, string>;
  /** Features switched off only while this configuration is active. */
  suppressed?: Id[];
}

// ---- Drawings ----

export type SheetSize = 'A4' | 'A3' | 'A2' | 'A1' | 'Letter' | 'Tabloid';
export type DrawingViewKind = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom' | 'isometric' | 'section' | 'detail' | 'auxiliary';

/** A magnified circular window onto another view. */
export interface DrawingViewDetail {
  /** The view the detail is taken from. */
  source: Id;
  /** Centre in the source view's model coordinates (mm). */
  x: number;
  y: number;
  /** Radius of the window in source model millimetres. */
  radius: number;
  /** Enlargement over the source view's scale (2 = twice as large). */
  scale: number;
}

/** The axis a section view cuts along, and how far from the model centre. */
export type SectionAxis = 'x' | 'y' | 'z';

export interface DrawingViewSection {
  axis: SectionAxis;
  offset: number;
  /** Look from the other side of the cut plane. */
  flip?: boolean;
  /** View whose outline carries the cutting line and A-A arrows. */
  source?: Id;
  /** Arbitrary cutting line: angle on the source view, degrees CCW from +X. */
  angle?: number;
  /** A point on the cutting line, in source-view paper millimetres with Y up. */
  at?: [number, number];
  /** Direction the section arrows point, in the same source-view paper coordinates. */
  arrow?: [number, number];
  /** Cut plane normal in model space (section view direction). */
  normal?: Vec3;
  /** Cutting line direction in model space (section view paper X). */
  line?: Vec3;
  /** How much geometry behind the cut plane the section view shows. */
  depthMode?: 'full' | 'cutOnly' | 'distance';
  /** Depth behind the cut plane for `depthMode: 'distance'`, in model millimetres. */
  depth?: number;
}

/** How a manually placed dimension measures its geometry. */
export type DrawingDimensionKind = 'aligned' | 'horizontal' | 'vertical' | 'diameter' | 'radius' | 'angular' | 'ordinate' | 'jogged' | 'arclength';

/** One picked edge of an angular dimension, in view projection coordinates. */
export interface DrawingAngleLine {
  a: [number, number];
  b: [number, number];
  edge?: EdgeRef;
}

/**
 * Deviations and fit class printed after a dimension value.
 * Upper and lower are signed deviations in model millimetres; a fit such as
 * "H7/g6" is printed as text.
 */
export interface DrawingTolerance {
  upper?: number;
  lower?: number;
  fit?: string;
}

/** Display formatting shared by manual and standard dimensions. */
export interface DrawingDimensionFormat {
  /** Prefix symbol or note, such as Ø, R, SR, □ or M. */
  prefix?: string;
  /** Text override; blank keeps the measured value. */
  text?: string;
  tolerance?: DrawingTolerance;
}

/** A dimension point kept on a model edge, so it follows later model edits. */
export interface DrawingAnchor {
  edge: EdgeRef;
  /** Position along the edge from its `a` end, 0..1. */
  t: number;
}

/** A manual dimension between two points of a view, placed in the sheet. */
export interface DrawingDimension {
  id: Id;
  /** The view whose projected geometry the points belong to. */
  view: Id;
  /**
   * The two measured points, in the view's projection coordinates (model units).
   * Diameter and radius dimensions store the circle centre in `a` and a point on
   * the circle in `b`; the radius is the distance between them.
   */
  a: [number, number];
  b: [number, number];
  /** Offset of the dimension line or label from the measured geometry, in sheet millimetres. */
  offset: number;
  /** Missing on older files, which are aligned linear dimensions. */
  kind?: DrawingDimensionKind;
  /** Optional upper/lower deviation and fit class. */
  tolerance?: DrawingTolerance;
  /** Optional symbol or note before the value, e.g. Ø, SR, □ or M. */
  prefix?: string;
  /**
   * Optional override of the displayed value, e.g. a nominal size or a
   * non-scaling note. Empty or missing keeps the measured value.
   */
  text?: string;
  /** Optional model-edge anchors that keep `a` and `b` on the geometry after edits. */
  anchors?: [DrawingAnchor, DrawingAnchor];
  /** Diameter/radius dimensions keep the circular model edge they measure. */
  circle?: EdgeRef;
  /** Angular dimensions keep the two measured edges. */
  lines?: [DrawingAngleLine, DrawingAngleLine];
  /** Which side of the two rays the arc spans: 0 is counter-clockwise from line 1. */
  sector?: 0 | 1;
  /** Ordinate dimensions measure X or Y from their datum point. */
  ordinateAxis?: 'x' | 'y';
  /** Draw a short break in the dimension line (Fusion Dimension Break). */
  breakLine?: boolean;
  /** Turn the arrowheads outward instead of inward (Fusion Flip Arrows). */
  flipArrows?: boolean;
}

/** A manually placed centreline or centre mark on a projected view. */
export interface DrawingCenterline {
  id: Id;
  view: Id;
  /** Two points in the view's projection coordinates. For a mark `a` is the
   * circle centre and `b` a point on its rim; for a line they are its ends. */
  a: [number, number];
  b: [number, number];
  /** Missing on older files, which are centrelines between two points. */
  kind?: 'line' | 'mark' | 'symmetry' | 'circular';
}

/** A raster image placed on the sheet, stored as a JPEG data URL. */
export interface DrawingImage {
  id: Id;
  /** `data:image/jpeg;base64,...` so the file stays self-contained. */
  href: string;
  /** Top-left corner and size on the sheet, in sheet millimetres. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Source pixel size, needed for the PDF image dictionary. */
  pxW: number;
  pxH: number;
}

/** A line that continues an existing edge past its end, as Fusion Edge Extension does. */
export interface DrawingEdgeExtension {
  id: Id;
  view: Id;
  /** Where the extension starts, in the view's projection coordinates. */
  a: [number, number];
  /** Where it ends, in the view's projection coordinates. */
  b: [number, number];
}

/** One row of a hole table, printed in sheet millimetres. */
export interface DrawingHoleRow {
  tag: string;
  /** Diameter as printed, e.g. "Ø10". */
  size: string;
  x: string;
  y: string;
}

/** A Fusion-style hole table placed on the sheet. */
export interface DrawingHoleTable {
  id: Id;
  /** Top-left corner on the sheet, in sheet millimetres. */
  x: number;
  y: number;
  title?: string;
  rows: DrawingHoleRow[];
}

/** A tolerance callout: a framed note with a leader to a point of a view. */
export interface DrawingCallout {
  id: Id;
  view: Id;
  /** The point the leader points at, in the view's projection coordinates. */
  p: [number, number];
  /** Where the leader meets the frame; missing on older files, which use a fixed offset. */
  end?: [number, number];
  /** The frame text, e.g. "位置度 0.2 A". */
  text: string;
}

/** The three GB/T 131 surface-texture symbols. */
export type DrawingRoughnessSymbol = 'basic' | 'material' | 'prohibited';

/**
 * A surface-roughness symbol attached to a projected edge. The value is in
 * micrometres, independent of the drawing's length unit.
 */
export interface DrawingRoughness {
  id: Id;
  view: Id;
  /** The point the leader points at, in the view's projection coordinates. */
  p: [number, number];
  /** Apex of the GB/T 131 symbol, at the free end of the leader; missing on older files. */
  end?: [number, number];
  /** Leader length in sheet millimetres; negative puts the symbol below-left. */
  offset: number;
  symbol: DrawingRoughnessSymbol;
  parameter: 'Ra' | 'Rz';
  value: number;
}

/** Geometric characteristics supported by the feature-control frame. */
export type DrawingGdtSymbol =
  | 'straightness' | 'flatness' | 'circularity' | 'cylindricity'
  | 'perpendicularity' | 'parallelism' | 'position' | 'concentricity';

/** A datum feature symbol: a filled triangle and a lettered box on a leader. */
export interface DrawingDatum {
  id: Id;
  view: Id;
  /** The point the triangle touches, in the view's projection coordinates. */
  p: [number, number];
  /** Centre of the lettered box at the free end of the leader; missing on older files. */
  end?: [number, number];
  /** Leader length in sheet millimetres; negative puts the box below-left. */
  offset: number;
  /** Datum letter, e.g. "A". */
  label: string;
}

/** Material-condition and tolerance-zone modifiers allowed after a tolerance. */
export type DrawingGdtModifier = 'maximum' | 'minimum' | 'protrusion';

/** Datum references only take a maximum- or least-material modifier. */
export type DrawingDatumModifier = 'maximum' | 'minimum';

/** One toleranced row of a feature-control frame. */
export interface DrawingFeatureRow {
  /** Tolerance zone size in model millimetres. */
  tolerance: number;
  /** Prefix the tolerance with Ø for a cylindrical zone. */
  diameter?: boolean;
  /** Modifier drawn in a circle after the tolerance, e.g. Ⓜ. */
  modifier?: DrawingGdtModifier;
  /** Datum references separated by "|", e.g. "A|B". */
  datum?: string;
  /** Modifier drawn after every datum letter in this row. */
  datumModifier?: DrawingDatumModifier;
}

/** A GB/T 1182 feature-control frame led from a projected feature. */
export interface DrawingFeatureControl extends DrawingFeatureRow {
  id: Id;
  view: Id;
  /** The point the leader points at, in the view's projection coordinates. */
  p: [number, number];
  /** Edge of the frame at the free end of the leader; missing on older files. */
  end?: [number, number];
  /** Leader length in sheet millimetres; negative puts the frame below-left. */
  offset: number;
  symbol: DrawingGdtSymbol;
  /** Additional rows share the symbol cell: a composite frame. */
  rows?: DrawingFeatureRow[];
}

/** A shortened view: a band is removed and the two remaining parts are closed up. */
export interface DrawingViewBreak {
  orientation: 'horizontal' | 'vertical';
  /** Band limits along the projection, in model millimetres relative to the view centre. */
  start: number;
  end: number;
  /** Distance left between the two parts on the sheet, in model millimetres. */
  gap: number;
}

/** A closed region cut into a view to expose the geometry behind its front face. */
export interface DrawingViewBreakout {
  /** Rectangle in the view's projection coordinates, in model millimetres. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Fusion display styles the 2D drawing renderer can honour. */
export type DrawingViewDisplayStyle = 'hidden' | 'visible' | 'wireframe' | 'shaded' | 'shadedEdges';

export interface DrawingView {
  id: Id;
  kind: DrawingViewKind;
  /** Fusion's Display Style; `hidden` when missing keeps older documents drawing dashed hidden edges. */
  displayStyle?: DrawingViewDisplayStyle;
  /** Orthographic view projected from another view; it follows that view as it moves. */
  parent?: Id;
  /** Side of the parent this projected view sits on. */
  projection?: 'left' | 'right' | 'top' | 'bottom';
  /** Fusion's Break Alignment: the projected view no longer follows or lines up with its base. */
  breakAlignment?: boolean;
  /** Bands removed from this view to shorten it (Fusion Break View). */
  breaks?: DrawingViewBreak[];
  /** Centre of the view on the sheet, in sheet millimetres (y down). */
  x: number;
  y: number;
  hidden: boolean;
  /** Show overall width and height dimensions. */
  dims: boolean;
  /** Formatting of the overall width and height dimensions when `dims` is on. */
  dimFormats?: { width?: DrawingDimensionFormat; height?: DrawingDimensionFormat };
  /** Per-view scale (paper mm per model mm); the sheet scale when missing. */
  scale?: number;
  /** Draw centre marks on the circular edges that face this view. */
  centers?: boolean;
  /** Dimension circular edges with Fusion-style hole callouts (opt-in). */
  holes?: boolean;
  /** Assembly drawings: number the parts with balloons, matching the bill of materials. */
  balloons?: boolean;
  /** Section views: the cut plane. */
  section?: DrawingViewSection;
  /** Detail views: where the magnified window sits on its source view. */
  detail?: DrawingViewDetail;
  /** Auxiliary views: the planar face they look at square on. */
  auxiliary?: { face: FaceRef };
  /** Custom view label; the generated SECTION/DETAIL/AUXILIARY label when missing. */
  label?: string;
  /** Hide the label under the view (Fusion's Show Label switch). */
  showLabel?: boolean;
  /** Detail views: show the circular boundary on the source view. */
  showWindow?: boolean;
  /** Fusion browser eye: hidden views keep their settings but do not draw or export. */
  visible?: boolean;
  /** Sheet rotation applied to the view in 90° steps, as Fusion Rotate View. */
  rotation?: 0 | 90 | 180 | 270;
  /** Breakout regions cut into this view (Fusion Breakout View). */
  breakouts?: DrawingViewBreakout[];
}

/** One extra row of the GB change table (rows 2 and 3; row 1 is revision + date). */
export interface DrawingChangeRow {
  mark?: string;
  count?: string;
  zone?: string;
  fileNo?: string;
  sign?: string;
  date?: string;
}

/** Font family used for the sheet's lettering. */
export type DrawingFont = 'gb' | 'sans';

/**
 * Sheet-wide annotation style. Every value is in sheet millimetres, so the
 * settings stay meaningful whatever the sheet size or scale.
 */
export interface DrawingStyle {
  /** `gb` uses a long imitation-Song (长仿宋) stack, `sans` a neutral sans-serif. */
  font?: DrawingFont;
  /** Arrowhead length, 1–6 mm. */
  arrowSize?: number;
  /** Height of dimension and annotation lettering, 1.5–8 mm. */
  textHeight?: number;
  /** Clearance between the dimension line and its text/tolerance block, 0.2–4 mm. */
  lineGap?: number;
  /** Line width of dimension, leader and frame strokes, 0.09–0.7 mm. */
  lineWidth?: number;
}

/** A line, rectangle or circle drawn on the sheet in paper millimetres. */
export type DrawingSketchEntity =
  | { kind: 'line'; a: [number, number]; b: [number, number] }
  | { kind: 'rectangle'; a: [number, number]; b: [number, number] }
  | { kind: 'circle'; c: [number, number]; r: number };

/** A drawing sketch on the sheet, like Fusion's Create Sketch. */
export interface DrawingSketch {
  id: Id;
  entities: DrawingSketchEntity[];
}

/** A free-standing text note on the sheet, like Fusion's Text and Leader Text. */
export interface DrawingText {
  id: Id;
  /** Baseline anchor of the first line, in sheet millimetres (y down). */
  x: number;
  y: number;
  /** The note; line breaks make a paragraph. */
  text: string;
  /** Letter height in sheet millimetres; missing follows the sheet style. */
  height?: number;
  /** Draw the note in a bold face. */
  bold?: boolean;
  /** Rotation in degrees, positive counter-clockwise on the printed sheet. */
  angle?: number;
  /** Leader text: the model point the leader points at, in a view's coordinates. */
  leader?: { view: Id; p: [number, number] };
}

/** A revision cloud drawn around changed geometry, in sheet millimetres. */
export interface DrawingRevision {
  id: Id;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Optional revision letter shown beside the cloud. */
  label?: string;
}

/** Weld symbol types drawn on the reference line. */
export type DrawingWeldType = 'fillet' | 'square' | 'groove' | 'butt';

/** A weld symbol led from a projected edge. */
export interface DrawingWeld {
  id: Id;
  view: Id;
  /** The point the leader points at, in the view's projection coordinates. */
  p: [number, number];
  /** Where the leader meets the reference line; missing uses the offset. */
  end?: [number, number];
  /** Leader length in sheet millimetres; negative puts the symbol below-left. */
  offset: number;
  type: DrawingWeldType;
  /** Leg or groove size in millimetres. */
  size?: number;
  /** Weld length in millimetres. */
  length?: number;
}

export interface DrawingDoc {
  /** Drawing (document) number shown in the title block. */
  number?: string;
  /** Revision code shown in the title block. */
  revision?: string;
  /** Drawing company or department shown in the GB title block. */
  company?: string;
  /** Name in the CHECK cell of the GB signature table. */
  checkedBy?: string;
  /** Name in the PROCESS cell of the GB signature table. */
  processedBy?: string;
  /** Name in the STANDARD cell of the GB signature table. */
  standardizedBy?: string;
  /** Name in the APPROVE cell of the GB signature table. */
  approvedBy?: string;
  /** Stage mark (阶段标记), e.g. A, B or S. */
  stage?: string;
  /** Mass in kilograms shown in the GB title block. */
  weight?: string;
  /** Rows 2 and 3 of the GB change table, in order. */
  changeRows?: DrawingChangeRow[];
  /** Sheet-wide annotation style: font, arrow size, text height, gap and line width. */
  style?: DrawingStyle;
  /** Sheet border: GB/T 14689 binding-edge frame, or the plain 10 mm border. */
  frame?: 'gb' | 'none';
  sheet: SheetSize;
  landscape: boolean;
  /** A non-standard sheet size in millimetres; overrides sheet and landscape. */
  customSheet?: { w: number; h: number };
  /** Model to paper scale, e.g. 0.5 for 1:2. */
  scale: number;
  views: DrawingView[];
  /** Manual linear dimensions placed on this sheet. */
  dimensions?: DrawingDimension[];
  /** Manually placed centrelines and centre marks. */
  centerlines?: DrawingCenterline[];
  /** Edge extensions drawn past the ends of projected edges. */
  extensions?: DrawingEdgeExtension[];
  /** Hole tables placed on the sheet. */
  holeTables?: DrawingHoleTable[];
  /** Raster images placed on the sheet. */
  images?: DrawingImage[];
  /** Standard views keep their projection axes linked while dragged; missing means linked. */
  alignViews?: boolean;
  /** Orthographic projection convention: first angle (GB/ISO) or third angle (ASME). */
  projectionAngle?: 'first' | 'third';
  /** Draw the assembly parts list on the sheet; missing means shown. */
  showBom?: boolean;
  /** Draw the title block; missing means shown. */
  showTitleBlock?: boolean;
  /** Draw a change table separate from the title block; missing means not inserted. */
  showRevisionTable?: boolean;
  /** Place new views immediately at the first free spot instead of by clicking. */
  autoPlaceViews?: boolean;
  /** Place dimensions at a default offset instead of clicking their line position. */
  autoPlaceDimensions?: boolean;
  /** Tolerance callouts (feature-control frames) placed on this sheet. */
  callouts?: DrawingCallout[];
  /** GB/T 131 surface-roughness symbols placed on this sheet. */
  roughness?: DrawingRoughness[];
  /** Datum feature symbols placed on this sheet. */
  datums?: DrawingDatum[];
  /** Feature-control frames (geometric tolerances) placed on this sheet. */
  featureFrames?: DrawingFeatureControl[];
  /** Paper-space sketches drawn on this sheet. */
  sketches?: DrawingSketch[];
  /** Free-standing text notes, including leader text. */
  texts?: DrawingText[];
  /** Revision clouds around changed regions. */
  revisions?: DrawingRevision[];
  /** Weld symbols led from projected edges. */
  welds?: DrawingWeld[];
  /** Further sheets of the same drawing (the fields above are sheet 1). */
  sheets?: DrawingDoc[];
  title: string;
  drawnBy: string;
  notes: string;
}
