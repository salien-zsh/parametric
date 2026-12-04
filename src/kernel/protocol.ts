// Messages exchanged with the geometry worker. Mesh arrays are transferred
// (not copied) to keep large models cheap to update.

import type { Frame, Vec3 } from '../math/vec';
import type { ComponentTransform, Feature, Id, SkEntity } from '../model/types';
import type { Lang } from '../i18n';

/** Features with every Param already evaluated to a number. */
export type ResolvedFeature = Feature;

export interface AssemblyBuildComponent {
  id: Id;
  name: string;
  features: ResolvedFeature[];
  upTo: number;
  blobs: Record<Id, string>;
  transform: ComponentTransform;
  visible: boolean;
}

export interface BuildRequest {
  features: ResolvedFeature[];
  /** Number of features to build (rollback position). */
  upTo: number;
  /** Large payloads referenced by import features. */
  blobs: Record<Id, string>;
  /** Mesh quality: 0 coarse, 1 normal, 2 fine. */
  quality: number;
  /** Optional preview: build this feature on top of the result without caching. */
  preview?: ResolvedFeature | null;
  /** Assembly rebuild: each part is rebuilt independently, then placed. */
  components?: AssemblyBuildComponent[];
}

export interface FaceInfo {
  name: string;
  type: string;
  center: Vec3;
  area: number;
  /** Planar faces: outward normal and a frame suitable for sketching. */
  normal?: Vec3;
  frame?: Frame;
  /** Cylindrical/conical/spherical faces: axis and radius. */
  axis?: { p: Vec3; d: Vec3 };
  radius?: number;
  /** Feature that last named this face. */
  feature: Id;
  /** Assembly components: the component that owns the face. */
  component?: Id;
}

export interface EdgeInfo {
  name: string;
  type: string;
  a: Vec3;
  b: Vec3;
  mid: Vec3;
  length: number;
  faces: number[];
  /** Line edges: direction. Circular edges: centre, axis and radius. */
  dir?: Vec3;
  center?: Vec3;
  axis?: Vec3;
  radius?: number;
  /** Assembly components: the component that owns the edge. */
  component?: Id;
}

export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  /** Face index of every vertex. */
  vertexFace: Float32Array;
  /** Pairs of points, one segment per pair. */
  edgePositions: Float32Array;
  /** Edge index of every segment end point. */
  edgeIds: Float32Array;
  /** Unique topological vertices. */
  vertices: Float32Array;
}

export interface FeatureStatus {
  id: Id;
  ok: boolean;
  error?: string;
  warning?: string;
  /** Not built: suppressed, or built on a suppressed feature. */
  suppressed?: boolean;
}

export interface BuildResult {
  mesh: MeshData | null;
  /** The body's mesh is the one sent with the previous result (mesh is then null). */
  meshUnchanged?: boolean;
  faces: FaceInfo[];
  edges: EdgeInfo[];
  status: FeatureStatus[];
  /** Resolved frames of sketches and reference planes. */
  frames: Record<Id, Frame>;
  /** Construction axes and points resolved by the rebuild. */
  axes?: Record<Id, { p: Vec3; d: Vec3 }>;
  points?: Record<Id, Vec3>;
  /** Resolved axes used by features (for display). */
  bbox: { min: Vec3; max: Vec3 } | null;
  /** How many separate solids the part has (1 unless bodies were kept apart). */
  bodies?: number;
  /**
   * Sketches with geometry projected from the model, as built: projected
   * entities moved onto their model edges and the sketch solved again. `lost`
   * lists projected entities whose edge or vertex is gone.
   */
  sketches?: Record<Id, { entities: SkEntity[]; lost: Id[] }>;
  /** Milliseconds spent building (excluding cached steps). */
  ms: number;
  /** Preview tool body for the feature being edited. */
  preview: MeshData | null;
  /** 'tool': draw over the body; 'body': replaces the body while editing. */
  previewKind?: 'tool' | 'body';
  previewError?: string;
  /** Non-fatal problem of the previewed feature (a cut that removes nothing...). */
  previewWarning?: string;
  /** Per-component assembly status. */
  components?: { id: Id; name: string; ok: boolean; error?: string; suppressed?: boolean }[];
}

export interface MassProperties {
  volume: number;
  area: number;
  center: Vec3;
  /** Inertia tensor about the centre of mass (per unit density), row-major 3x3. */
  inertia: number[];
  principal: { moments: Vec3; axes: [Vec3, Vec3, Vec3] };
}

/** Volume, area and geometric centroid of one placed assembly component. */
export interface ComponentMass {
  id: Id;
  volume: number;
  area: number;
  center: Vec3;
  /** Inertia about the component centroid at unit density, row-major 3x3, mm^5. */
  inertia: number[];
}

export interface InterferenceHit {
  a: Id;
  b: Id;
  volume: number;
}

export type MeasureTarget =
  | { kind: 'face'; index: number }
  | { kind: 'edge'; index: number }
  | { kind: 'vertex'; p: Vec3 };

export interface MeasureResult {
  distance: number;
  p1: Vec3;
  p2: Vec3;
}

export interface ProjectionRequest {
  id: string;
  /** Direction from the model toward the viewer. */
  dir: Vec3;
  /** Paper x axis in model space. */
  x: Vec3;
  /** Section view: remove the half in front of this plane before projecting. */
  cut?: { p: Vec3; n: Vec3; depthMode?: 'full' | 'cutOnly' | 'distance'; depth?: number };
  /** Break view: remove these bands, then close the remaining parts up. */
  breaks?: { orientation: 'horizontal' | 'vertical'; start: number; end: number; gap: number }[];
  /** Projection-coordinate origin the relative break starts are measured from. */
  breakOrigin?: number;
}

export interface ProjectionResult {
  id: string;
  /** SVG path data in model millimetres, y pointing down. */
  visible: string[];
  hidden: string[];
  /** Section views: the cut face outlines, in the same space as the visible paths. */
  section?: string[];
  /** Break views: the closed-up bands, in the same space as the visible paths. */
  breakBands?: { orientation: 'horizontal' | 'vertical'; start: number; end: number }[];
  /** [minX, minY, maxX, maxY] of the visible lines (y down). */
  bounds: [number, number, number, number] | null;
}

export type WorkerRequest =
  /** `lang` carries the UI language: a worker has no localStorage to read it from. */
  | { id: number; type: 'init'; lang: Lang }
  | { id: number; type: 'reset' }
  /**
   * req.blobs holds only file data the worker does not have yet; `blobs`
   * lists every id still in use (the worker drops the rest).
   */
  | { id: number; type: 'build'; req: BuildRequest; blobs: Id[] }
  | { id: number; type: 'mass' }
  | { id: number; type: 'project'; views: ProjectionRequest[] }
  | { id: number; type: 'measure'; a: MeasureTarget; b: MeasureTarget }
  | { id: number; type: 'interference' }
  | { id: number; type: 'componentMass' }
  | { id: number; type: 'export'; format: 'step' | 'stl' | 'brep'; quality: number }
  | { id: number; type: 'checkImport'; format: 'step'; text: string }
  | { id: number; type: 'convertSolidWorks'; data: Uint8Array; name: string }
  /** Development builds only: fail on purpose to test recovery. */
  | { id: number; type: 'debugFail'; mode: 'hang' | 'abort' | 'crash' };

export type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  /** fatal: the OpenCascade module aborted and the worker must be replaced. */
  | { id: number; ok: false; error: string; fatal?: boolean };
