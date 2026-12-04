/* eslint-disable @typescript-eslint/no-explicit-any */
// Feature regeneration. Features are applied in order to a single body.
// Every step is cached under a key chained from all previous features, so
// editing feature k rebuilds only k and what follows (like a history-based
// modeler should).
//
// Topological naming: each face is named after the feature (and sketch
// entity) that created its underlying surface. After every operation, faces
// of the new body inherit names from faces of the previous body (or of the
// tool) lying on the same surface. Edges are named by the pair of faces they
// separate. References stored in features (fillet edges, sketch faces...)
// use these names, so they survive dimension edits.

import * as R from 'replicad';
import type { Frame, Vec2, Vec3 } from '../math/vec';
import { add, cross, dist, dot, frameFrom, len, normalize, perpendicular, qAxisAngle, qRotate, scale, sub, toLocal, toWorld } from '../math/vec';
import { eigenSym3 } from '../model/tensor';
import type {
  AxisFeature, AxisRef, BaseFlangeFeature, BevelGearFeature, ChamferFeature, CircularPatternFeature, CoilFeature, DraftFeature, EdgeFlangeFeature, EdgeRef, ExtrudeFeature, FlatPatternFeature, FaceRef, Feature, MoveBodyFeature, OffsetFaceFeature, RibFeature, ScaleBodyFeature, SplitBodyFeature, ThreadFeature,
  FilletFeature, HoleFeature, Id, ImportFeature, SphereFeature, LinearPatternFeature, LoftFeature, MirrorFeature, PatternDir, PlaneFeature,
  PlaneRef, PointFeature, RevolveFeature, ShaftFeature, ShellFeature, SkDimension, SketchFeature, SpurGearFeature, SprocketFeature, SweepFeature,
  SyncBeltFeature, VBeltFeature, WormGearFeature,
} from '../model/types';
import { dependencies } from '../model/features';
import { BASE_FRAMES } from '../model/planes';
import { type Region, type Seg2, buildProfiles, inRegion, pointInPoly, segPolyline, sketchPoints } from '../sketch/profiles';
import { SketchIndex, splineBeziers } from '../sketch/geom';
import { hasExternal, resolveExternal } from '../sketch/external';
import { solveSketch } from '../sketch/solver';
import { measureDimension } from '../sketch/ops';
import type {
  BuildRequest, BuildResult, ComponentMass, EdgeInfo, FaceInfo, FeatureStatus, InterferenceHit, MassProperties, MeasureResult, MeasureTarget, MeshData,
  ProjectionRequest, ProjectionResult,
} from './protocol';
import {
  type EdgeDesc, type Sh, type SurfDesc, ShapeIndex, bbox, common, compound, cut, describeEdge, describeFace, faceMidPoint, fuse, getOc, gdir,
  hashOf, isEmpty, meshEdgesOf, meshShape, mirrored, planarFaceFrame, plane, pnt, rotated, sameSurface, scaled, sharesSurface, subShapes, translated,
  vertexPoint, volumeOf, wrap, xyz,
} from './occ';
import { type PtContext, buildBevelGear, buildSpurGear, buildSprocket, buildSyncBelt, buildVBelt, buildWormGear } from './pt';
import { tr } from '../i18n';

export { BASE_FRAMES };

export class FeatureError extends Error {}

// Thin (wall) extrudes and revolves are not built yet; failing beats
// silently making a solid where a wall was asked for.
// Built lazily: this module is imported by the worker before the UI hands it
// the interface language, so a constant read at import time would be wrong.
const thinUnsupported = () => tr("Thin features are not supported yet. Sketch the wall as two offset contours instead.");

interface NamedFace {
  shape: Sh;
  name: string;
  desc: SurfDesc;
  feature: Id;
}

interface NamedEdge {
  shape: Sh;
  name: string;
  desc: EdgeDesc;
  faces: number[];
}

interface Tool {
  shape: Sh;
  cut: boolean;
  faces: NamedFace[];
  /** Patterns and mirrors of bosses and cuts together: the copies of each seed, so a copy of them cuts what was cut. */
  parts?: Tool[];
}

interface State {
  body: Sh | null;
  /** Solids kept apart from the active body (new-body extrusions, split-off halves). */
  bodies: Sh[];
  /** Named faces of those extra bodies, kept when the active body is renamed. */
  extraFaces: NamedFace[];
  faces: NamedFace[];
  edges: NamedEdge[] | null;
  frames: Map<Id, Frame>;
  /** Construction axes and points, for references and display. */
  axes: Map<Id, { p: Vec3; d: Vec3 }>;
  points: Map<Id, Vec3>;
  sketches: Map<Id, SketchFeature>;
  /** Projected sketch entities whose model edge or vertex is gone, by sketch. */
  lostRefs: Map<Id, Id[]>;
  tools: Map<Id, Tool>;
  /** Sheet-metal settings inherited by edge flanges and the flat pattern. */
  sheet?: { thickness: number; bendRadius: number };
}

interface Step {
  key: string;
  state: State;
  status: FeatureStatus;
}

const emptyState = (): State => ({ body: null, bodies: [], extraFaces: [], faces: [], edges: null, frames: new Map(), axes: new Map(), points: new Map(), sketches: new Map(), lostRefs: new Map(), tools: new Map() });

const cloneState = (s: State): State => ({
  body: s.body,
  bodies: s.bodies,
  extraFaces: s.extraFaces,
  faces: s.faces,
  edges: s.edges,
  frames: new Map(s.frames),
  axes: new Map(s.axes),
  points: new Map(s.points),
  sketches: new Map(s.sketches),
  lostRefs: new Map(s.lostRefs),
  tools: new Map(s.tools),
  sheet: s.sheet,
});

/** The active body together with every extra body, for display, picking and mass properties. */
function displayShape(st: State): Sh | null {
  if (!st.body) return null;
  if (!st.bodies.length) return st.body;
  return compound([st.body, ...st.bodies]) as unknown as Sh;
}

const num = (p: unknown): number => {
  const v = typeof p === 'number' ? p : Number(p);
  if (!Number.isFinite(v)) throw new FeatureError(tr("A parameter has an invalid value"));
  return v;
};

/**
 * What a feature's geometry depends on, for the step cache key. Its name,
 * visibility and a sketch's display frame do not change the geometry, so
 * renaming or hiding a feature must not rebuild everything after it.
 */
function stepText(f: Feature): string {
  const { name: _name, hidden: _hidden, ...rest } = f;
  if (rest.type === 'sketch') delete (rest as Partial<SketchFeature>).frame;
  return JSON.stringify(rest);
}

const boxes = new WeakMap<Sh, ReturnType<typeof bbox>>();

/**
 * Bounding box of a shape, computed once per shape: shapes are never changed
 * in place, and an exact box of a filleted body takes hundreds of
 * milliseconds, which every rebuild (even a fully cached one) paid again.
 */
function boxOf(shape: Sh): ReturnType<typeof bbox> {
  let b = boxes.get(shape);
  if (b === undefined) boxes.set(shape, (b = bbox(shape)));
  return b;
}

/** 53-bit FNV-1a style hash of a string, as base36. */
export function hashString(s: string, seed = 0): string {
  let h1 = 0x811c9dc5 ^ seed, h2 = 0x1b873593 ^ seed;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822507);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 15), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 15), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * A huge half-space solid occupying the positive side of a plane. Cutting a
 * body with it removes exactly the material in front of that plane, which is
 * what section and break views need for any plane orientation.
 */
function halfSpaceBox(p: Vec3, n: Vec3, size: number): Sh {
  const normal = normalize(n);
  let box = R.makeBox([-size, -size, 0], [size, size, size]) as unknown as Sh;
  const axis = cross([0, 0, 1], normal);
  const axisLen = len(axis);
  if (axisLen > 1e-9) {
    const angle = (Math.acos(Math.max(-1, Math.min(1, normal[2]))) * 180) / Math.PI;
    box = (box as unknown as { rotate(a: number, c: Vec3, d: Vec3): Sh }).rotate(angle, [0, 0, 0], scale(axis, 1 / axisLen));
  } else if (normal[2] < 0) {
    box = (box as unknown as { rotate(a: number, c: Vec3, d: Vec3): Sh }).rotate(180, [0, 0, 0], [1, 0, 0]);
  }
  return (box as unknown as { translate(x: number, y: number, z: number): Sh }).translate(p[0], p[1], p[2]);
}

export class ModelBuilder {
  private steps: Step[] = [];
  private current: State = emptyState();
  private meshKey = '';
  private meshCache: { mesh: MeshData | null; faces: FaceInfo[]; edges: EdgeInfo[] } | null = null;
  /** One cached feature builder per placed component in an assembly. */
  private componentBuilders = new Map<Id, ModelBuilder>();
  private assemblyShapes = new Map<Id, Sh>();

  reset() {
    this.steps = [];
    this.meshKey = '';
    this.meshCache = null;
    this.importCache.clear();
    this.importVersions.clear();
    this.componentBuilders.clear();
    this.assemblyShapes.clear();
  }

  /** Position and type of every feature of the request being built. */
  private order = new Map<Id, { index: number; type: Feature['type'] }>();

  async build(req: BuildRequest): Promise<BuildResult> {
    if (req.components) return this.buildAssembly(req);
    const t0 = performance.now();
    this.order = new Map(req.features.map((f, index) => [f.id, { index, type: f.type }]));
    this.currentFeatures = req.features;
    let state = emptyState();
    let chain = 'root';
    const status: FeatureStatus[] = [];
    const upTo = Math.max(0, Math.min(req.upTo, req.features.length));
    // Suppressed features, and features built on them (their children are
    // suppressed with them rather than failing for want of their parent).
    const off = new Set<Id>();
    for (let i = 0; i < upTo; i++) {
      const f = req.features[i];
      const suppressed = !!f.suppressed || dependencies(f).some((d) => off.has(d));
      if (suppressed) off.add(f.id);
      const imported = f.type === 'import' ? ':' + this.importVersion(f.blob, req.blobs[f.blob]) : '';
      const key = hashString(chain + '\u0000' + stepText(f) + imported);
      const cached = this.steps[i];
      if (cached && cached.key === key) {
        state = cached.state;
        status.push(cached.status);
        chain = key;
        continue;
      }
      this.steps.length = i;
      const next = cloneState(state);
      let st: FeatureStatus = suppressed ? { id: f.id, ok: true, suppressed: true } : { id: f.id, ok: true };
      if (!suppressed) {
        try {
          this.warning = null;
          this.currentIndex = i;
          await this.apply(f, next, req);
          if (this.warning) st = { id: f.id, ok: true, warning: this.warning };
        } catch (e) {
          if (isFatal(e)) throw e;
          st = { id: f.id, ok: false, error: errorText(e) };
          // Keep frames of failed sketches/planes out; keep previous geometry.
          next.body = state.body;
          next.faces = state.faces;
          next.edges = state.edges;
        }
      }
      this.steps[i] = { key, state: next, status: st };
      state = next;
      status.push(st);
      chain = key;
    }
    for (let i = upTo; i < req.features.length; i++) status.push({ id: req.features[i].id, ok: true });
    this.current = state;
    // Imported shapes of parts no longer open (their file data is gone from
    // the request) would otherwise be kept for the life of the worker.
    for (const blob of [...this.importCache.keys()]) if (!(blob in req.blobs)) this.importCache.delete(blob);
    if (this.importVersions.size) {
      const referenced = new Set(req.features.flatMap((f) => f.type === 'import' ? [f.blob] : []));
      if (req.preview?.type === 'import') referenced.add(req.preview.blob);
      for (const blob of this.importVersions.keys()) if (!(blob in req.blobs) && !referenced.has(blob)) this.importVersions.delete(blob);
    }

    const meshKey = chain + ':' + req.quality;
    if (meshKey !== this.meshKey || !this.meshCache) {
      this.meshCache = this.meshState(state, req.quality);
      this.meshKey = meshKey;
    }
    const frames: Record<Id, Frame> = {};
    for (const [k, v] of state.frames) frames[k] = v;
    const axes: NonNullable<BuildResult['axes']> = {};
    for (const [k, v] of state.axes) axes[k] = v;
    const points: NonNullable<BuildResult['points']> = {};
    for (const [k, v] of state.points) points[k] = v;
    const sketches: NonNullable<BuildResult['sketches']> = {};
    const linked = (s: State, id: Id, sk: SketchFeature) => { if (hasExternal(sk)) sketches[id] = { entities: sk.entities, lost: s.lostRefs.get(id) ?? [] }; };
    for (const [k, v] of state.sketches) linked(state, k, v);
    // Frames of features beyond the rollback bar that were built before stay
    // useful for display; take them from the deepest cached step.
    const last = this.steps[this.steps.length - 1]?.state;
    if (last) for (const [k, v] of last.frames) if (!(k in frames)) frames[k] = v;

    const result: BuildResult = {
      mesh: this.meshCache.mesh,
      faces: this.meshCache.faces,
      edges: this.meshCache.edges,
      status,
      frames,
      axes,
      points,
      bbox: displayShape(state) ? boxOf(displayShape(state)!) : null,
      bodies: state.body ? 1 + state.bodies.length : 0,
      ms: performance.now() - t0,
      preview: null,
      sketches,
    };

    if (req.preview) {
      const p = cloneState(state);
      try {
        this.warning = null;
        const kind = await this.apply(req.preview, p, req);
        // Shown while the feature is edited, when it can still be fixed.
        if (this.warning) result.previewWarning = this.warning;
        if (kind === 'tool') {
          const tool = p.tools.get(req.preview.id);
          if (tool) result.preview = this.meshBody(tool.shape, req.quality);
          result.previewKind = 'tool';
        } else if (kind === 'body' && p.body) {
          result.preview = this.meshBody(p.body, req.quality);
          result.previewKind = 'body';
        }
        if (req.preview.type === 'sketch' || req.preview.type === 'plane') {
          const fr = p.frames.get(req.preview.id);
          if (fr) result.frames[req.preview.id] = fr;
        }
        if (req.preview.type === 'axis') {
          const ax = p.axes.get(req.preview.id);
          if (ax) result.axes![req.preview.id] = ax;
        }
        if (req.preview.type === 'point') {
          const pt = p.points.get(req.preview.id);
          if (pt) result.points![req.preview.id] = pt;
        }
        if (req.preview.type === 'sketch') {
          const sk = p.sketches.get(req.preview.id);
          if (sk) linked(p, req.preview.id, sk);
        }
      } catch (e) {
        if (isFatal(e)) throw e;
        result.previewError = errorText(e);
      }
    }
    return result;
  }

  /**
   * Rebuilds every placed part with its own feature cache, applies the
   * component's rigid transform and keeps the result as one compound body.
   * That lets the existing mesh, hidden-line projection, mass and STEP paths
   * work unchanged for assemblies.
   */
  private async buildAssembly(req: BuildRequest): Promise<BuildResult> {
    const t0 = performance.now();
    const components = req.components ?? [];
    const live = new Set(components.map((c) => c.id));
    for (const id of this.componentBuilders.keys()) if (!live.has(id)) this.componentBuilders.delete(id);
    const placed: Sh[] = [];
    /** Placed shapes with their component, for tagging faces and edges. */
    const placedParts: { id: Id; name: string; shape: Sh }[] = [];
    this.assemblyShapes.clear();
    const status: FeatureStatus[] = [];
    const componentResults: NonNullable<BuildResult['components']> = [];
    const keyParts: unknown[] = [];
    for (const component of components) {
      keyParts.push([component.id, component.visible, component.transform, component.upTo, component.features, Object.keys(component.blobs)]);
      if (!component.visible) {
        status.push({ id: component.id, ok: true, suppressed: true });
        componentResults.push({ id: component.id, name: component.name, ok: true, suppressed: true });
        continue;
      }
      let builder = this.componentBuilders.get(component.id);
      if (!builder) {
        builder = new ModelBuilder();
        this.componentBuilders.set(component.id, builder);
      }
      try {
        const built = await builder.build({
          features: component.features,
          upTo: component.upTo,
          blobs: component.blobs,
          quality: req.quality,
        });
        const failure = built.status.find((s) => !s.ok);
        if (!builder.current.body) {
          const error = failure?.error ?? tr("This component has no solid geometry.");
          status.push({ id: component.id, ok: false, error });
          componentResults.push({ id: component.id, name: component.name, ok: false, error });
          continue;
        }
        let shape = builder.current.body;
        const [rx, ry, rz] = component.transform.rotation.map((v) => (v * Math.PI) / 180);
        if (rx) shape = rotated(shape, [0, 0, 0], [1, 0, 0], rx);
        if (ry) shape = rotated(shape, [0, 0, 0], [0, 1, 0], ry);
        if (rz) shape = rotated(shape, [0, 0, 0], [0, 0, 1], rz);
        if (component.transform.position.some(Boolean)) shape = translated(shape, component.transform.position);
        placed.push(shape);
        placedParts.push({ id: component.id, name: component.name, shape });
        this.assemblyShapes.set(component.id, shape);
        if (failure) {
          status.push({ id: component.id, ok: false, error: failure.error });
          componentResults.push({ id: component.id, name: component.name, ok: false, error: failure.error });
        } else {
          status.push({ id: component.id, ok: true });
          componentResults.push({ id: component.id, name: component.name, ok: true });
        }
      } catch (e) {
        if (isFatal(e)) throw e;
        const error = errorText(e);
        status.push({ id: component.id, ok: false, error });
        componentResults.push({ id: component.id, name: component.name, ok: false, error });
      }
    }
    const body = placed.length ? (placed.length === 1 ? placed[0] : compound(placed)) : null;
    this.current = { ...emptyState(), body };
    const key = hashString(JSON.stringify(keyParts)) + ':' + req.quality;
    if (key !== this.meshKey || !this.meshCache) {
      this.meshCache = body
        ? this.meshAssembly(placedParts, req.quality)
        : { mesh: null, faces: [], edges: [] };
      this.meshKey = key;
    }
    return {
      mesh: this.meshCache.mesh,
      faces: this.meshCache.faces,
      edges: this.meshCache.edges,
      status,
      frames: {},
      axes: {},
      points: {},
      bbox: body ? boxOf(body) : null,
      ms: performance.now() - t0,
      preview: null,
      sketches: {},
      components: componentResults,
    };
  }

  // ---- feature dispatch ----

  /** Applies a feature to the state. Returns what a preview should show. */
  private async apply(f: Feature, st: State, req: BuildRequest): Promise<'tool' | 'body' | 'none'> {
    switch (f.type) {
      case 'sketch': {
        const frame = this.resolvePlane(f.plane, st);
        st.frames.set(f.id, frame);
        st.sketches.set(f.id, this.linkSketch(f, frame, st));
        return 'none';
      }
      case 'plane': this.applyPlane(f, st); return 'none';
      case 'axis': this.applyAxis(f, st); return 'none';
      case 'point': this.applyPoint(f, st); return 'none';
      case 'extrude': this.applyExtrude(f, st); return 'tool';
      case 'revolve': this.applyRevolve(f, st); return 'tool';
      case 'fillet': this.applyFillet(f, st); return 'body';
      case 'chamfer': this.applyChamfer(f, st); return 'body';
      case 'shell': this.applyShell(f, st); return 'body';
      case 'hole': this.applyHole(f, st); return 'tool';
      case 'linearPattern': this.applyLinearPattern(f, st); return 'tool';
      case 'circularPattern': this.applyCircularPattern(f, st); return 'tool';
      case 'mirror': this.applyMirror(f, st); return 'tool';
      case 'loft': this.applyLoft(f, st); return 'tool';
      case 'sweep': this.applySweep(f, st); return 'tool';
      case 'coil': this.applyCoil(f, st); return 'tool';
      case 'sphere': this.applySphere(f, st); return 'tool';
      case 'rib': this.applyRib(f, st); return 'tool';
      case 'thread': this.applyThread(f, st); return 'tool';
      case 'offsetFace': this.applyOffsetFace(f, st); return 'tool';
      case 'moveBody': this.applyMoveBody(f, st); return 'body';
      case 'scaleBody': this.applyScaleBody(f, st); return 'body';
      case 'splitBody': this.applySplitBody(f, st); return 'tool';
      case 'baseFlange': this.applyBaseFlange(f, st); return 'body';
      case 'edgeFlange': this.applyEdgeFlange(f, st); return 'tool';
      case 'flatPattern': this.applyFlatPattern(f, st); return 'body';
      case 'draft': this.applyDraft(f, st); return 'body';
      case 'shaft': this.applyShaft(f, st); return 'tool';
      case 'spurGear': this.applyTransmission(f, st); return 'tool';
      case 'bevelGear': this.applyTransmission(f, st); return 'tool';
      case 'wormGear': this.applyTransmission(f, st); return 'tool';
      case 'vBelt': this.applyTransmission(f, st); return 'tool';
      case 'syncBelt': this.applyTransmission(f, st); return 'tool';
      case 'sprocket': this.applyTransmission(f, st); return 'tool';
      case 'import': await this.applyImport(f, st, req); return 'body';
    }
  }

  /**
   * A sketch with geometry projected from the model, its projected entities
   * moved onto their model edges as the model now stands. When they moved,
   * the sketch is solved again so the geometry constrained to them follows.
   */
  private linkSketch(f: SketchFeature, frame: Frame, st: State): SketchFeature {
    if (!hasExternal(f)) return f;
    const sk = structuredClone(f);
    const find = (ref: EdgeRef) => {
      try {
        return this.edgesOf(st)[this.resolveEdge(ref, st)].desc;
      } catch (e) {
        if (e instanceof FeatureError) return null;
        throw e;
      }
    };
    const { moved, lost } = resolveExternal(sk, frame, find);
    if (lost.length) {
      st.lostRefs.set(f.id, lost);
      this.warning = lost.length === 1
        ? tr("A projected sketch entity lost its model edge and stays where it was. Delete it or project the edge again.")
        : `${lost.length} projected sketch entities lost their model edges and stay where they were. Delete them or project the edges again.`;
    } else st.lostRefs.delete(f.id);
    if (moved) {
      // Dimension values arrive evaluated; one that could not be keeps the size it has.
      const ix = new SketchIndex(sk.entities);
      const value = (d: SkDimension) => (typeof d.value === 'number' ? d.value : measureDimension(sk, d, ix));
      solveSketch(sk.entities, sk.constraints, { value, analyze: false });
    }
    return sk;
  }

  // ---- references ----

  resolvePlane(ref: PlaneRef | null, st: State): Frame {
    if (!ref) throw new FeatureError(tr("Select a plane or planar face"));
    if (ref.kind === 'base') return BASE_FRAMES[ref.plane];
    if (ref.kind === 'feature') {
      const f = st.frames.get(ref.id);
      if (!f) throw new FeatureError(tr("The reference plane is missing or failed to build"));
      return f;
    }
    const i = this.resolveFace(ref.face, st);
    const d = st.faces[i].desc;
    if (d.type !== 'plane') throw new FeatureError(tr("The selected face is not planar"));
    return planarFaceFrame(d);
  }

  private tol(st: State): number {
    if (!st.body) return 1e-6;
    const b = boxOf(st.body);
    return b ? Math.max(1e-7, dist(b.min, b.max) * 1e-7) : 1e-6;
  }

  resolveFace(ref: FaceRef, st: State): number {
    const cands: number[] = [];
    st.faces.forEach((f, i) => { if (f.name === ref.name) cands.push(i); });
    const near = (list: number[]) =>
      list.reduce((best, i) => (best < 0 || dist(st.faces[i].desc.center, ref.sig.c) < dist(st.faces[best].desc.center, ref.sig.c) ? i : best), -1);
    const fits = (d: SurfDesc) => d.type === ref.sig.type && (!ref.sig.n || dot(d.d, ref.sig.n) > 0.999);
    // A single face of that name is it, unless it is plainly another kind of
    // face (references saved before a naming fix): then the signature decides.
    if (cands.length === 1 && fits(st.faces[cands[0]].desc)) return cands[0];
    if (cands.length > 1) return near(cands);
    // Fallback: same type and orientation, nearest centre.
    const b = st.body ? boxOf(st.body) : null;
    const lim = b ? dist(b.min, b.max) * 0.05 : 1;
    const alt = st.faces
      .map((f, i) => ({ f, i }))
      .filter(({ f }) => fits(f.desc) && dist(f.desc.center, ref.sig.c) < lim);
    if (alt.length) return near(alt.map((a) => a.i));
    if (cands.length === 1) return cands[0];
    throw new FeatureError(tr("A referenced face no longer exists"));
  }

  resolveEdge(ref: EdgeRef, st: State): number {
    const edges = this.edgesOf(st);
    const exact = edges.flatMap((e, i) => (e.name === ref.name ? [i] : []));
    const near = (list: number[]) =>
      list.reduce((best, i) => (best < 0 || dist(edges[i].desc.mid, ref.sig.m) < dist(edges[best].desc.mid, ref.sig.m) ? i : best), -1);
    if (exact.length === 1) return exact[0];
    const base = ref.name.replace(/#\d+$/, '');
    const same = edges.flatMap((e, i) => (e.name.replace(/#\d+$/, '') === base ? [i] : []));
    if (same.length) return near(same);
    const b = st.body ? boxOf(st.body) : null;
    const lim = b ? dist(b.min, b.max) * 0.02 : 1;
    const alt = edges.flatMap((e, i) => (e.desc.type === ref.sig.type && dist(e.desc.mid, ref.sig.m) < lim ? [i] : []));
    if (alt.length) return near(alt);
    throw new FeatureError(tr("A referenced edge no longer exists"));
  }

  /** Point and unit direction of an axis reference. */
  resolveAxis(ref: AxisRef | null, st: State): { p: Vec3; d: Vec3 } {
    if (!ref) throw new FeatureError(tr("Select a direction or axis"));
    switch (ref.kind) {
      case 'base': return { p: [0, 0, 0], d: ref.axis === 'x' ? [1, 0, 0] : ref.axis === 'y' ? [0, 1, 0] : [0, 0, 1] };
      case 'edge': {
        const e = this.edgesOf(st)[this.resolveEdge(ref.edge, st)].desc;
        if (e.type === 'line') return { p: e.a, d: e.dir! };
        if (e.type === 'circle') return { p: e.center!, d: normalize(e.axis!) };
        throw new FeatureError(tr("The selected edge is not straight or circular"));
      }
      case 'face': {
        const f = st.faces[this.resolveFace(ref.face, st)].desc;
        if (f.type === 'plane') return { p: f.center, d: f.d };
        if (f.type === 'cylinder' || f.type === 'sphere') return { p: f.p, d: f.d };
        throw new FeatureError(tr("Select a planar or cylindrical face"));
      }
      case 'feature': {
        const ax = st.axes.get(ref.id);
        if (!ax) throw new FeatureError(tr("The construction axis is missing or failed to build"));
        return ax;
      }
      case 'sketchLine': {
        const sk = st.sketches.get(ref.sketch);
        const fr = st.frames.get(ref.sketch);
        if (!sk || !fr) throw new FeatureError(tr("The axis sketch is missing"));
        const ix = new SketchIndex(sk.entities);
        const l = ix.get(ref.entity);
        if (!l || l.t !== 'line') throw new FeatureError(tr("The axis line is missing"));
        const a = toWorld(fr, ix.pt(l.a)), b = toWorld(fr, ix.pt(l.b));
        return { p: a, d: normalize(sub(b, a)) };
      }
    }
  }

  edgesOf(st: State): NamedEdge[] {
    if (st.edges) return st.edges;
    const display = displayShape(st);
    if (!display) return (st.edges = []);
    const edges = subShapes(display, 'edge');
    const index = new ShapeIndex(edges);
    const adj: number[][] = edges.map(() => []);
    st.faces.forEach((f, fi) => {
      for (const e of subShapes(f.shape, 'edge')) {
        const j = index.find(e.wrapped);
        if (j >= 0 && !adj[j].includes(fi)) adj[j].push(fi);
      }
    });
    const named: NamedEdge[] = edges.map((shape, i) => {
      const desc = describeEdge(shape);
      const names = [...new Set(adj[i].map((fi) => st.faces[fi].name))].sort();
      return { shape, desc, faces: adj[i], name: names.join('|') || 'free' };
    });
    // Disambiguate edges sharing the same pair of faces by position.
    const groups = new Map<string, number[]>();
    named.forEach((e, i) => { const g = groups.get(e.name); if (g) g.push(i); else groups.set(e.name, [i]); });
    for (const [, ids] of groups) {
      if (ids.length < 2) continue;
      ids.sort((a, b) => cmpVec(named[a].desc.mid, named[b].desc.mid));
      ids.forEach((id, k) => { named[id].name += `#${k}`; });
    }
    return (st.edges = named);
  }

  // ---- naming ----

  private nameFaces(featId: Id, body: Sh, st: State, tool: NamedFace[], fallback?: (d: SurfDesc, k: number) => string): NamedFace[] {
    const tol = Math.max(this.tol(st), 1e-6);
    const prev = st.faces;
    let k = 0;
    const score = (d: SurfDesc, c: NamedFace) => dist(d.center, c.desc.center) / Math.sqrt(Math.max(c.desc.area, 1e-12));
    // Faces without an exact descriptor are compared by centre, which moves
    // when a later feature trims them: then their surface tells.
    const same = (shape: Sh, d: SurfDesc, c: NamedFace) =>
      sameSurface(d, c.desc, tol) || (!EXACT_SURFACES.has(d.type) && d.type === c.desc.type && sharesSurface(shape, c.shape));
    return subShapes(body, 'face').map((shape) => {
      const desc = describeFace(shape);
      let best: NamedFace | null = null, bestS = Infinity;
      for (const c of prev) {
        if (!same(shape, desc, c)) continue;
        const s = score(desc, c);
        if (s < bestS) { bestS = s; best = c; }
      }
      if (!best) {
        for (const c of tool) {
          if (!same(shape, desc, c)) continue;
          const s = score(desc, c);
          if (s < bestS) { bestS = s; best = c; }
        }
      }
      if (best) return { shape, desc, name: best.name, feature: best.feature };
      const name = fallback ? fallback(desc, k) : `${featId}:n${k}`;
      k++;
      return { shape, desc, name, feature: featId };
    });
  }

  private nameTool(featId: Id, tool: Sh, classify: (d: SurfDesc, k: number, shape: Sh) => string): NamedFace[] {
    return subShapes(tool, 'face').map((shape, k) => {
      const desc = describeFace(shape);
      return { shape, desc, name: `${featId}:${classify(desc, k, shape)}`, feature: featId };
    });
  }

  /** Combines a tool with the body and renames faces. */
  /** Fusion's Intersect: keep only the material shared by the body and the tool. */
  private applyIntersect(featId: Id, st: State, tool: Sh, toolFaces: NamedFace[]) {
    if (!st.body) throw new FeatureError(tr("There is no body to intersect with"));
    const body = common(st.body, tool);
    if (isEmpty(body)) throw new FeatureError(tr("The intersect leaves no material"));
    this.setFaces(st, this.nameFaces(featId, body, st, toolFaces));
    st.body = body;
    st.edges = null;
    st.tools.set(featId, { shape: tool, cut: false, faces: toolFaces });
  }

  /** Replaces the active body's names, keeping the extra bodies' faces. */
  private setFaces(st: State, named: NamedFace[]) {
    st.faces = [...named, ...st.extraFaces];
  }

  /** Adds a solid as an extra body instead of joining it to the active one. */
  private addBody(st: State, tool: Sh, faceNames: NamedFace[]) {
    const suffix = st.bodies.length + 1;
    const named = faceNames.map((nf, i) => ({ ...nf, name: `${nf.name}@b${suffix}.${i}` }));
    st.bodies = [...st.bodies, tool];
    st.extraFaces = [...st.extraFaces, ...named];
    st.faces = [...st.faces, ...named];
    st.edges = null;
  }

  private applyTool(featId: Id, st: State, tool: Sh, toolFaces: NamedFace[], isCut: boolean) {
    let body: Sh;
    if (isCut) {
      if (!st.body) throw new FeatureError(tr("There is no material to cut"));
      body = cut(st.body, tool);
      if (isEmpty(body)) throw new FeatureError(tr("The cut removes all material"));
      const v0 = volumeOf(st.body);
      if (v0 > 0 && volumeOf(body) >= v0 * (1 - 1e-9)) this.warning = tr("The cut does not remove any material. Check its direction.");
    } else {
      body = st.body ? fuse(st.body, tool) : tool;
    }
    this.setFaces(st, this.nameFaces(featId, body, st, toolFaces));
    st.body = body;
    st.edges = null;
    st.tools.set(featId, { shape: tool, cut: isCut, faces: toolFaces });
  }

  // ---- sketches to faces ----

  /** Non-fatal message for the feature being built. */
  private warning: string | null = null;
  /** The features being rebuilt and the index of the one being applied. */
  private currentFeatures: Feature[] = [];
  private currentIndex = 0;

  private sketchRegions(sketchId: Id, st: State, picks?: Vec2[]): { regions: Region[]; frame: Frame; sketch: SketchFeature } {
    const sketch = st.sketches.get(sketchId);
    const frame = st.frames.get(sketchId);
    if (!sketch || !frame) throw new FeatureError(tr("The profile sketch is missing or failed to build"));
    const prof = buildProfiles(sketch.entities, picks);
    // Selected regions are kept as points inside them; a sketch edit can
    // move a region off its point.
    const lost = picks?.length ? picks.filter((p) => !prof.all.some((r) => inRegion(p, r))).length : 0;
    if (lost && lost === picks!.length && prof.all.length) throw new FeatureError(tr("The selected regions are no longer in the sketch. Edit the feature and select them again."));
    if (!prof.regions.length) {
      throw new FeatureError(prof.openEnds.length ? tr("The sketch has open contours. Close the profile to use it.") : tr("The sketch has no closed profile"));
    }
    if (lost) this.warning = tr("A selected region is no longer in the sketch and was left out. Edit the feature and select the regions again.");
    else if (prof.openEnds.length && !picks?.length) this.warning = tr("Open contours in the sketch were ignored");
    else if (prof.crossing && !picks?.length) this.warning = tr("Contours that cross each other were combined. Trim them where they cross, or select the regions to use.");
    return { regions: prof.regions, frame, sketch };
  }

  private segEdge(s: Seg2, fr: Frame): any {
    const w = (p: Vec2) => toWorld(fr, p);
    switch (s.k) {
      case 'line': return R.makeLine(w(s.a), w(s.b));
      case 'arc': {
        const poly = segPolyline(s);
        const mid = poly[Math.floor(poly.length / 2)];
        return R.makeThreePointArc(w(s.a), w(mid), w(s.b));
      }
      case 'circle': return R.makeCircle(s.r, w(s.c), s.ccw ? fr.n : scale(fr.n, -1));
      case 'bez': return R.makeBezierCurve(s.p.map(w));
    }
  }

  private loopWire(segs: Seg2[], fr: Frame): any {
    return R.assembleWire(segs.map((s) => this.segEdge(s, fr)));
  }

  private regionFace(r: Region, fr: Frame): any {
    let face = R.makeFace(this.loopWire(r.outer.segs, fr));
    if (r.holes.length) face = R.addHolesInFace(face, r.holes.map((h) => this.loopWire(h.segs, fr)));
    return face;
  }

  private fuseAll(shapes: Sh[]): Sh {
    let acc = shapes[0];
    for (let i = 1; i < shapes.length; i++) acc = fuse(acc, shapes[i]);
    return acc;
  }

  /** Nearest profile segment to a sketch-plane point: used to name side faces. */
  private nearestSrc(regions: Region[], p: Vec2): string {
    let best = Infinity, src = 'x';
    for (const r of regions) {
      for (const loop of [r.outer, ...r.holes]) {
        for (const s of loop.segs) {
          // Arcs by their own sweep: two arcs of one circle are both at no
          // distance from a point on either if only the circle counts.
          const d = seg2Dist(p, s);
          if (d < best) { best = d; src = s.src ?? 'x'; }
        }
      }
    }
    return src;
  }

  // ---- features ----

  private applyPlane(f: PlaneFeature, st: State) {
    const kind = f.kind ?? 'offset';

    // Two straight edges: the plane through the first edge and along the second
    // (its normal is the cross product of the two directions).
    if (kind === 'twoEdges') {
      const refs = f.edges ?? [];
      if (refs.length < 2) throw new FeatureError(tr("Select two straight edges"));
      const edges = this.edgesOf(st);
      const e1 = edges[this.resolveEdge(refs[0], st)].desc;
      const e2 = edges[this.resolveEdge(refs[1], st)].desc;
      if (e1.type !== 'line' || e2.type !== 'line') throw new FeatureError(tr("Both edges must be straight"));
      const n = cross(e1.dir!, e2.dir!);
      if (len(n) < 1e-9) throw new FeatureError(tr("The two edges are parallel"));
      st.frames.set(f.id, frameFrom(e1.a, e1.dir!, scale(normalize(n), f.flip ? -1 : 1)));
      return;
    }

    // Three points: the plane through them.
    if (kind === 'threePoints') {
      const pts = f.points ?? [];
      if (pts.length < 3) throw new FeatureError(tr("Select three points"));
      const [p1, p2, p3] = pts;
      const n = cross(sub(p2, p1), sub(p3, p1));
      if (len(n) < 1e-9) throw new FeatureError(tr("The three points lie on one line"));
      st.frames.set(f.id, frameFrom(p1, sub(p2, p1), scale(normalize(n), f.flip ? -1 : 1)));
      return;
    }

    // Tangent plane: touches a curved face at a point (its centre by default).
    if (kind === 'tangent') {
      if (!f.face) throw new FeatureError(tr("Select a curved face to be tangent to"));
      const d = st.faces[this.resolveFace(f.face, st)].desc;
      st.frames.set(f.id, this.tangentFrame(d, f.point ?? null, f.flip));
      return;
    }

    const base = this.resolvePlane(f.ref, st);
    if (kind === 'midplane') {
      const other = this.resolvePlane(f.ref2 ?? null, st);
      if (Math.abs(dot(base.n, other.n)) < 1 - 1e-6) throw new FeatureError(tr("The two references of a midplane must be parallel"));
      // A point on the second plane, measured along the first plane's normal.
      const gap = dot(sub(other.o, base.o), base.n);
      st.frames.set(f.id, { ...base, o: add(base.o, scale(base.n, gap / 2)) });
      return;
    }
    if (kind === 'angle') {
      const ax = this.resolveAxis(f.axis ?? null, st);
      // Fusion rotates a copy of the reference plane about an axis lying in it.
      const dir = normalize(ax.d);
      const offDir = Math.abs(dot(dir, base.n));
      const offPoint = Math.abs(dot(sub(ax.p, base.o), base.n));
      if (offDir > 1e-6 || offPoint > 1e-6 * (1 + dist(ax.p, base.o))) {
        throw new FeatureError(tr("The axis of a plane at angle must lie in the reference plane"));
      }
      const angle = num(f.angle ?? 0) * (f.flip ? -1 : 1);
      const q = qAxisAngle(dir, (angle * Math.PI) / 180);
      const o = add(ax.p, qRotate(q, sub(base.o, ax.p)));
      st.frames.set(f.id, frameFrom(o, qRotate(q, base.x), qRotate(q, base.n)));
      return;
    }
    const off = num(f.offset) * (f.flip ? -1 : 1);
    st.frames.set(f.id, { ...base, o: add(base.o, scale(base.n, off)) });
  }

  /**
   * A plane tangent to a curved face at a point: the face's axis or centre
   * gives the outward normal, the point (its centre by default) where the
   * plane touches the surface. The plane's X axis follows a cylinder's axis.
   */
  /** A construction axis, like Fusion's axis types. */
  private applyAxis(f: AxisFeature, st: State) {
    const kind = f.kind ?? 'cylinder';
    const sign = f.flip ? -1 : 1;
    if (kind === 'cylinder') {
      if (!f.face) throw new FeatureError(tr("Select a cylindrical or conical face"));
      const d = st.faces[this.resolveFace(f.face, st)].desc;
      if (d.type !== 'cylinder' && d.type !== 'cone') throw new FeatureError(tr("That face has no axis. Pick a cylindrical or conical face"));
      st.axes.set(f.id, { p: d.p, d: scale(normalize(d.d), sign) });
      return;
    }
    if (kind === 'twoPoints') {
      const pts = f.points ?? [];
      if (pts.length < 2) throw new FeatureError(tr("Select two points"));
      const dir = sub(pts[1], pts[0]);
      if (len(dir) < 1e-9) throw new FeatureError(tr("The two points are the same point"));
      st.axes.set(f.id, { p: pts[0], d: scale(normalize(dir), sign) });
      return;
    }
    if (kind === 'edge') {
      if (!f.edge) throw new FeatureError(tr("Select a straight or circular edge"));
      const e = this.edgesOf(st)[this.resolveEdge(f.edge, st)].desc;
      if (e.type === 'line') {
        st.axes.set(f.id, { p: e.a, d: scale(e.dir!, sign) });
        return;
      }
      if (e.type === 'circle') {
        st.axes.set(f.id, { p: e.center!, d: scale(normalize(e.axis!), sign) });
        return;
      }
      throw new FeatureError(tr("The edge is not straight or circular"));
    }
    // Perpendicular to a plane, through a point.
    if (!f.ref) throw new FeatureError(tr("Select a plane or planar face"));
    if (!f.point) throw new FeatureError(tr("Select the point the axis starts at"));
    const fr = this.resolvePlane(f.ref, st);
    st.axes.set(f.id, { p: f.point, d: scale(fr.n, sign) });
  }

  /** A construction point, like Fusion's point types. */
  private applyPoint(f: PointFeature, st: State) {
    const kind = f.kind ?? 'vertex';
    if (kind === 'vertex') {
      if (!f.point) throw new FeatureError(tr("Select a vertex"));
      st.points.set(f.id, [...f.point]);
      return;
    }
    if (kind === 'midpoint') {
      if (!f.edge) throw new FeatureError(tr("Select a straight edge"));
      const e = this.edgesOf(st)[this.resolveEdge(f.edge, st)].desc;
      if (e.type !== 'line') throw new FeatureError(tr("The edge is not straight"));
      st.points.set(f.id, [...e.mid]);
      return;
    }
    if (kind === 'center') {
      if (!f.edge) throw new FeatureError(tr("Select a circular edge"));
      const e = this.edgesOf(st)[this.resolveEdge(f.edge, st)].desc;
      if (e.type === 'circle') {
        st.points.set(f.id, [...e.center!]);
        return;
      }
      if (e.type === 'ellipse') {
        st.points.set(f.id, [...(e.center ?? e.mid)]);
        return;
      }
      throw new FeatureError(tr("The edge is not a circle or arc"));
    }
    if (kind === 'faceCenter') {
      if (!f.face) throw new FeatureError(tr("Select a face"));
      st.points.set(f.id, [...st.faces[this.resolveFace(f.face, st)].desc.center]);
      return;
    }
    // Intersection of a straight edge with a plane.
    if (!f.edge2) throw new FeatureError(tr("Select a straight edge"));
    if (!f.plane) throw new FeatureError(tr("Select a plane or planar face"));
    const e = this.edgesOf(st)[this.resolveEdge(f.edge2, st)].desc;
    if (e.type !== 'line') throw new FeatureError(tr("The edge is not straight"));
    const fr = this.resolvePlane(f.plane, st);
    const den = dot(e.dir!, fr.n);
    if (Math.abs(den) < 1e-9) throw new FeatureError(tr("The edge runs along the plane, so they do not meet"));
    const t = dot(sub(fr.o, e.a), fr.n) / den;
    st.points.set(f.id, add(e.a, scale(e.dir!, t)));
  }

  private tangentFrame(d: SurfDesc, at: Vec3 | null, flip: boolean): Frame {
    if (d.type === 'plane') throw new FeatureError(tr("The selected face is planar. Use an offset plane instead"));
    const sign = flip ? -1 : 1;
    const p = at ?? d.center;
    if (d.type === 'sphere') {
      const radial = sub(p, d.center);
      const n = len(radial) < 1e-9 ? d.d : normalize(radial);
      return frameFrom(add(d.center, scale(n, d.r)), perpendicular(n), scale(n, sign));
    }
    // Cylinders, cones and tori: the normal is radial from the face axis.
    const axisPoint = d.p;
    const dir = normalize(d.d);
    const rel = sub(p, axisPoint);
    const axial = scale(dir, dot(rel, dir));
    const radial = sub(rel, axial);
    const away = len(radial) < 1e-9 ? perpendicular(dir) : normalize(radial);
    const radius = d.r > 1e-9 ? d.r : len(radial);
    const n = scale(away, sign);
    const touch = add(axisPoint, add(axial, scale(away, radius)));
    return frameFrom(touch, dir, n);
  }

  /** Distance from a plane point along dir to just past the far side of the body. */
  private throughAllDepth(st: State, origin: Vec3, dir: Vec3, cut = true): number {
    const b = st.body ? boxOf(st.body) : null;
    if (!b) {
      if (!cut) throw new FeatureError(tr("Through All needs a body to extrude through. Use Blind."));
      return 1000;
    }
    let far = 0;
    for (let i = 0; i < 8; i++) {
      const c: Vec3 = [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]];
      far = Math.max(far, dot(sub(c, origin), dir));
    }
    // A cut goes a little past the body, which avoids coincident faces in
    // the boolean; a boss stops at the far side of the body.
    return cut ? far + Math.max(1e-3, dist(b.min, b.max) * 0.01) : far;
  }

  private applyExtrude(f: ExtrudeFeature, st: State) {
    if (f.thin) throw new FeatureError(thinUnsupported());
    const { regions, frame } = this.sketchRegions(f.sketch, st, f.contours);
    // Fusion: a negative distance extrudes the other way, so the sign of the
    // depth is one more way to reverse the direction.
    const rawDepth = num(f.depth);
    const depthSign = f.end === 'throughAll' ? 1 : rawDepth < 0 ? -1 : 1;
    const sign = (f.cut ? -1 : 1) * (f.flip ? -1 : 1) * depthSign;
    const dir = scale(frame.n, sign);
    let d1: number;
    const noBody = tr("There is no body to extrude through in this direction. Reverse the direction or use Blind.");
    if (f.end === 'toObject') {
      if (!f.toFace) throw new FeatureError(tr("Select the face the extrusion should stop at"));
      const target = st.faces[this.resolveFace(f.toFace, st)].desc;
      if (target.type !== 'plane') throw new FeatureError(tr("An extrusion can stop at a planar face only"));
      const denom = dot(dir, target.d);
      if (Math.abs(denom) < 1e-9) throw new FeatureError(tr("The extrusion direction is parallel to the face it should stop at"));
      const distance = dot(sub(target.p, frame.o), target.d) / denom;
      if (!(distance > 0)) throw new FeatureError(tr("The face to stop at is not in front of the sketch. Reverse the direction or pick another face."));
      // A hair past the face so the result is a clean join rather than a skin.
      d1 = distance + 1e-4;
    } else d1 = f.end === 'throughAll' ? this.throughAllDepth(st, frame.o, dir, f.cut) : Math.abs(rawDepth);
    if (d1 <= 0) throw new FeatureError(f.end === 'throughAll' ? noBody : tr("Depth must be greater than zero"));
    let start = 0;
    let total = d1;
    if (f.end === 'midPlane') { start = -d1 / 2; total = d1; }
    else if (f.dir2) {
      const raw2 = f.dir2.end === 'throughAll' ? this.throughAllDepth(st, frame.o, scale(dir, -1), f.cut) : num(f.dir2.depth);
      const d2 = Math.abs(raw2);
      if (!(d2 > 0)) throw new FeatureError(f.dir2.end === 'throughAll' ? noBody : tr("Direction 2 depth must be greater than zero"));
      // A negative Direction 2 depth grows the same side as Direction 1.
      if (raw2 < 0) total = d1 + d2;
      else { start = -d2; total = d1 + d2; }
    }
    const startOffset = num(f.startOffset ?? 0);
    const draft = num(f.draft || 0);
    if (draft < 0) throw new FeatureError(tr("The draft angle cannot be negative. Use Draft outward to taper the other way."));
    if (startOffset && draft) throw new FeatureError(tr("A start offset cannot be combined with a draft"));
    if (startOffset) start += startOffset;
    d1 = total;
    const extrudeAll = (from: number, length: number, d: Vec3): Sh => {
      const pieces: Sh[] = [];
      for (const r of regions) {
        const face = this.regionFace(r, frame);
        let solid: Sh = R.basicFaceExtrusion(face, new R.Vector(scale(d, length))) as unknown as Sh;
        if (from !== 0) solid = translated(solid, scale(d, from));
        pieces.push(solid);
      }
      return pieces.length === 1 ? pieces[0] : this.fuseAll(pieces);
    };
    let tool: Sh;
    if (draft > 1e-9) {
      // A taper that closes the profile (or, outward, one of its holes)
      // before the end would carry on through the apex and widen again: a
      // cone would become an hourglass with no error.
      const inset = Math.max(total + start, -start) * Math.tan((draft * Math.PI) / 180);
      for (const r of regions) {
        const room = f.draftOutward ? Math.min(Infinity, ...r.holes.map((h) => inradius(h.segs, []))) : inradius(r.outer.segs, r.holes.map((h) => h.segs));
        if (inset >= room * (1 - 1e-9)) throw new FeatureError(tr("The draft closes the profile before the end of the extrusion. Use a smaller draft angle or depth."));
      }
      // Both directions taper away from the sketch plane, which keeps the
      // sketched profile (like other CAD systems do).
      const angle = draft * (f.draftOutward ? -1 : 1);
      tool = this.draftLateral(extrudeAll(0, total + start, dir), frame, dir, 0, angle);
      if (start < 0) {
        const back = scale(dir, -1);
        tool = fuse(tool, this.draftLateral(extrudeAll(0, -start, back), frame, back, 0, angle));
      }
    } else tool = extrudeAll(start, d1, dir);
    const classify = (d: SurfDesc, _k: number, shape: Sh) => {
      if (d.type === 'plane' && Math.abs(dot(d.d, frame.n)) > 1 - 1e-6) {
        const s = dot(sub(d.center, frame.o), dir);
        return Math.abs(s - start) < Math.abs(s - (start + d1)) ? 'cap0' : 'cap1';
      }
      return 'side:' + this.nearestSrc(regions, toLocal(frame, faceMidPoint(shape)));
    };
    const named = this.nameTool(f.id, tool, classify);
    if (f.newBody && !f.cut) { this.addBody(st, tool, named); return; }
    if (f.intersect && !f.cut) this.applyIntersect(f.id, st, tool, named);
    else this.applyTool(f.id, st, tool, named, f.cut);
  }

  private draftLateral(tool: Sh, fr: Frame, dir: Vec3, start: number, angleDeg: number): Sh {
    const oc = getOc();
    const origin = add(fr.o, scale(dir, start));
    const builder = new oc.BRepOffsetAPI_DraftAngle(tool.wrapped);
    const pln = plane(origin, dir);
    const gd = gdir(dir);
    try {
      for (const face of subShapes(tool, 'face')) {
        const d = describeFace(face);
        if (d.type === 'plane' && Math.abs(dot(d.d, dir)) > 1 - 1e-6) continue;
        builder.Add(face.wrapped, gd, (angleDeg * Math.PI) / 180, pln, true);
        if (!builder.AddDone()) throw new FeatureError(tr("Draft could not be applied to the profile"));
      }
      builder.Build();
      return wrap(builder.Shape());
    } catch (e) {
      if (e instanceof FeatureError) throw e;
      throw new FeatureError(tr("Draft could not be applied to the profile"));
    } finally {
      builder.delete();
      pln.delete();
      gd.delete();
    }
  }

  private applyRevolve(f: RevolveFeature, st: State) {
    if (f.thin) throw new FeatureError(thinUnsupported());
    const { regions, frame, sketch } = this.sketchRegions(f.sketch, st, f.contours);
    let axis: { p: Vec3; d: Vec3 };
    if (f.axis) axis = this.resolveAxis(f.axis, st);
    else {
      const ix = new SketchIndex(sketch.entities);
      const cl = sketch.entities.find((e) => e.t === 'line' && e.construction);
      if (!cl || cl.t !== 'line') throw new FeatureError(tr("Select an axis of revolution (or add a centerline to the sketch)"));
      const a = toWorld(frame, ix.pt(cl.a)), b = toWorld(frame, ix.pt(cl.b));
      axis = { p: a, d: normalize(sub(b, a)) };
    }
    let angle = num(f.angle);
    if (angle <= 0) throw new FeatureError(tr("Angle must be greater than zero"));
    angle = Math.min(angle, 360);
    // Map a 3D point back into the sketch plane by undoing the rotation.
    const a2 = toLocal(frame, axis.p);
    const b2 = toLocal(frame, add(axis.p, axis.d));
    const d2: Vec2 = [b2[0] - a2[0], b2[1] - a2[1]];
    const dl = Math.hypot(d2[0], d2[1]) || 1;
    d2[0] /= dl; d2[1] /= dl;
    const perp: Vec2 = [-d2[1], d2[0]];
    if (Math.abs(dot(axis.d, frame.n)) < 1e-6 && Math.abs(dot(sub(axis.p, frame.o), frame.n)) < 1e-6 * (1 + len(axis.p))) {
      // A profile on both sides of an in-plane axis would sweep through itself.
      let lo = 0, hi = 0, size = 0;
      for (const r of regions) {
        for (const q of r.outer.poly) {
          const s = (q[0] - a2[0]) * perp[0] + (q[1] - a2[1]) * perp[1];
          lo = Math.min(lo, s); hi = Math.max(hi, s); size = Math.max(size, Math.abs(s));
        }
      }
      const tol = 1e-6 * (1 + size);
      if (lo < -tol && hi > tol) throw new FeatureError(tr("The profile crosses the axis of revolution. Keep it on one side of the axis."));
    }
    const sgn = f.flip ? -1 : 1;
    const d = scale(axis.d, sgn);
    const pieces: Sh[] = [];
    for (const r of regions) {
      const face = this.regionFace(r, frame);
      let solid = R.revolution(face, axis.p, d, angle) as unknown as Sh;
      if (f.end === 'midPlane' && angle < 360) solid = rotated(solid, axis.p, d, (-angle * Math.PI) / 360);
      pieces.push(solid);
    }
    const tool = pieces.length === 1 ? pieces[0] : this.fuseAll(pieces);
    const s0 = regions[0].sample;
    const side = Math.sign((s0[0] - a2[0]) * perp[0] + (s0[1] - a2[1]) * perp[1]) || 1;
    // Mid-plane revolves were turned back by half the angle; undo that to
    // compare with the sketch plane.
    const back = f.end === 'midPlane' && angle < 360 ? (angle * Math.PI) / 360 : 0;
    const inPlane = (p: Vec3) => Math.abs(dot(sub(p, frame.o), frame.n)) < 1e-6 * (1 + len(p));
    const classify = (desc: SurfDesc, _k: number, shape: Sh) => {
      if (desc.type === 'plane' && Math.abs(dot(desc.d, axis.d)) < 1e-6) {
        return inPlane(rotatePoint(desc.center, axis.p, d, back)) ? 'cap0' : 'cap1';
      }
      // A full surface of revolution has its centroid on the axis, so locate
      // the face by the profile curve that generated it: its edge in the
      // sketch plane on the profile's side (the middle of that edge, as the
      // middle of its ends can lie on another curve, like the chord of an arc).
      const onSide = (q: Vec2) => side * ((q[0] - a2[0]) * perp[0] + (q[1] - a2[1]) * perp[1]) >= -1e-6 * (1 + Math.hypot(q[0], q[1]));
      for (const e of subShapes(shape, 'edge')) {
        const ed = describeEdge(e);
        const ends = [ed.a, ed.b, ed.mid].map((p) => rotatePoint(p, axis.p, d, back));
        if (!ends.every(inPlane)) continue;
        const mid = toLocal(frame, ends[2]);
        if (onSide(mid)) return 'side:' + this.nearestSrc(regions, mid);
      }
      const pts = subShapes(shape, 'vertex')
        .map((v) => rotatePoint(vertexPoint(v), axis.p, d, back))
        .filter(inPlane)
        .map((p) => toLocal(frame, p))
        .filter((q) => side * ((q[0] - a2[0]) * perp[0] + (q[1] - a2[1]) * perp[1]) >= -1e-6 * (1 + Math.hypot(q[0], q[1])));
      if (pts.length) {
        const c: Vec2 = [pts.reduce((a, q) => a + q[0], 0) / pts.length, pts.reduce((a, q) => a + q[1], 0) / pts.length];
        return 'side:' + this.nearestSrc(regions, c);
      }
      const v = sub(desc.center, axis.p);
      const axial = dot(v, axis.d);
      const rho = len(sub(v, scale(axis.d, axial)));
      const p: Vec2 = [a2[0] + d2[0] * axial + perp[0] * rho * side, a2[1] + d2[1] * axial + perp[1] * rho * side];
      return 'side:' + this.nearestSrc(regions, p);
    };
    const named = this.nameTool(f.id, tool, classify);
    if (f.intersect && !f.cut) this.applyIntersect(f.id, st, tool, named);
    else this.applyTool(f.id, st, tool, named, f.cut);
  }

  /** Edges selected directly plus every edge of the selected faces (`from`: edge to the selected face it came from). */
  private collectEdges(st: State, edges: EdgeRef[], faces: FaceRef[], from?: Map<number, number>): number[] {
    const all = this.edgesOf(st);
    const set = new Set<number>();
    for (const e of edges) set.add(this.resolveEdge(e, st));
    for (const fr of faces) {
      const fi = this.resolveFace(fr, st);
      all.forEach((e, i) => { if (e.faces.includes(fi)) { set.add(i); from?.set(i, fi); } });
    }
    if (!set.size) throw new FeatureError(tr("Select edges or faces"));
    return [...set];
  }

  private applyFillet(f: FilletFeature, st: State) {
    if (!st.body) throw new FeatureError(tr("There is no body to fillet"));
    const r = num(f.radius);
    if (r <= 0) throw new FeatureError(tr("Radius must be greater than zero"));
    const ids = this.collectEdges(st, f.edges, f.faces);
    const all = this.edgesOf(st);
    const oc = getOc();
    const builder = new oc.BRepFilletAPI_MakeFillet(st.body.wrapped, oc.ChFi3d_FilletShape.ChFi3d_Rational);
    let body: Sh;
    try {
      for (const i of ids) builder.Add(r, all[i].shape.wrapped);
      builder.Build();
      body = wrap(builder.Shape());
    } catch {
      throw new FeatureError(tr("The fillet could not be created. Try a smaller radius or fewer edges."));
    } finally {
      builder.delete();
    }
    // OpenCascade sometimes returns a degenerate solid instead of failing.
    if (degenerate(body, st.body)) throw new FeatureError(tr("The fillet could not be created. Try a smaller radius."));
    const mids = ids.map((i) => ({ m: all[i].desc.mid, name: all[i].name }));
    this.setFaces(st, this.nameFaces(f.id, body, st, [], (d) => `${f.id}:f:${nearestName(mids, d.center)}`));
    st.body = body;
    st.edges = null;
  }

  private applyChamfer(f: ChamferFeature, st: State) {
    if (!st.body) throw new FeatureError(tr("There is no body to chamfer"));
    const d1 = num(f.distance);
    if (d1 <= 0) throw new FeatureError(tr("Distance must be greater than zero"));
    const d2 = f.mode === 'twoDistance' ? num(f.distance2) : d1;
    if (d2 <= 0) throw new FeatureError(tr("Distance 2 must be greater than zero"));
    const angle = f.mode === 'distanceAngle' ? num(f.angle) : 45;
    if (!(angle > 0 && angle < 90)) throw new FeatureError(tr("The chamfer angle must be between 0 and 90 degrees"));
    const from = new Map<number, number>();
    const ids = this.collectEdges(st, f.edges, f.faces, from);
    const all = this.edgesOf(st);
    const oc = getOc();
    const builder = new oc.BRepFilletAPI_MakeChamfer(st.body.wrapped);
    let body: Sh;
    try {
      for (const i of ids) {
        const e = all[i];
        if (f.mode === 'distance') builder.Add(d1, e.shape.wrapped);
        else {
          // Distance 1 is measured on this face. Round a selected face it is
          // the neighbour of every edge (Flip: the face itself); it used to
          // depend on the order of the faces, so the chamfer changed sides
          // from one edge to the next.
          const sel = from.get(i);
          const fi = sel === undefined ? (e.faces[f.flip ? 1 : 0] ?? e.faces[0]) : f.flip ? sel : (e.faces.find((x) => x !== sel) ?? sel);
          const face = st.faces[fi].shape.wrapped;
          if (f.mode === 'twoDistance') builder.Add(d1, d2, e.shape.wrapped, face);
          else builder.AddDA(d1, (angle * Math.PI) / 180, e.shape.wrapped, face);
        }
      }
      builder.Build();
      body = wrap(builder.Shape());
    } catch {
      throw new FeatureError(tr("The chamfer could not be created. Try a smaller distance."));
    } finally {
      builder.delete();
    }
    if (degenerate(body, st.body)) throw new FeatureError(tr("The chamfer could not be created. Try a smaller distance."));
    const mids = ids.map((i) => ({ m: all[i].desc.mid, name: all[i].name }));
    this.setFaces(st, this.nameFaces(f.id, body, st, [], (d) => `${f.id}:c:${nearestName(mids, d.center)}`));
    st.body = body;
    st.edges = null;
  }

  private applyShell(f: ShellFeature, st: State) {
    if (!st.body) throw new FeatureError(tr("There is no body to shell"));
    const t = num(f.thickness);
    if (t <= 0) throw new FeatureError(tr("Thickness must be greater than zero"));
    const removed = f.faces.map((r) => st.faces[this.resolveFace(r, st)].shape);
    const solids = subShapes(st.body, 'solid');
    let body: Sh;
    if (solids.length <= 1) body = this.shellSolid(st.body, removed, t, f.outward, st);
    else {
      // Separate bodies are shelled one by one: those with a face to open,
      // or every one when the shell opens no face.
      body = compound(solids.map((solid) => {
        const own = subShapes(solid, 'face');
        const mine = removed.filter((r) => own.some((o) => o.wrapped.IsSame(r.wrapped)));
        return removed.length && !mine.length ? solid : this.shellSolid(solid, mine, t, f.outward, st);
      }));
    }
    const prev = st.faces;
    this.setFaces(st, this.nameFaces(f.id, body, st, [], (d) => {
      // Offset faces are parallel to an original face: name after it.
      let best = 'x', bd = Infinity;
      for (const p of prev) {
        if (p.desc.type !== d.type) continue;
        const par = d.type === 'plane' ? Math.abs(dot(p.desc.d, d.d)) > 1 - 1e-6 : d.type === 'cylinder' ? Math.abs(dot(p.desc.d, d.d)) > 1 - 1e-6 && dist(p.desc.p, d.p) < 1e-4 : true;
        if (!par) continue;
        const dd = dist(p.desc.center, d.center);
        if (dd < bd) { bd = dd; best = p.name; }
      }
      return `${f.id}:in:${best}`;
    }));
    st.body = body;
    st.edges = null;
  }

  /** Shells one solid, opening the given faces of it (none: a closed hollow solid). */
  private shellSolid(solid: Sh, removed: Sh[], t: number, outward: boolean, st: State): Sh {
    const oc = getOc();
    let body: Sh;
    if (!removed.length) {
      // No faces to open: a closed hollow part. The thick-solid builder
      // would return only the offset solid (the cavity), so offset the
      // whole body and take the material between the two surfaces.
      const builder = new oc.BRepOffsetAPI_MakeOffsetShape();
      const progress = new oc.Message_ProgressRange();
      try {
        builder.PerformByJoin(solid.wrapped, outward ? t : -t, 1e-3, oc.BRepOffset_Mode.BRepOffset_Skin, false, false, oc.GeomAbs_JoinType.GeomAbs_Arc, false, progress);
        let offset = wrap(builder.Shape());
        // The offset of a body with holes can come back as a closed shell.
        const shells = subShapes(offset, 'solid').length ? [] : subShapes(offset, 'shell');
        if (shells.length === 1) {
          const fix = new oc.ShapeFix_Solid();
          try { offset = wrap(fix.SolidFromShell(shells[0].wrapped)); } finally { fix.delete(); }
        }
        body = outward ? cut(offset, solid) : cut(solid, offset);
      } catch {
        throw shellError(st, t);
      } finally {
        builder.delete();
        progress.delete();
      }
    } else {
      const list = new oc.NCollection_List_TopoDS_Shape();
      for (const r of removed) list.Append(r.wrapped);
      const builder = new oc.BRepOffsetAPI_MakeThickSolid();
      try {
        builder.MakeThickSolidByJoin(solid.wrapped, list, outward ? t : -t, 1e-3, oc.BRepOffset_Mode.BRepOffset_Skin, false, false, oc.GeomAbs_JoinType.GeomAbs_Arc, false);
        builder.Build();
        body = wrap(builder.Shape());
      } catch {
        throw shellError(st, t);
      } finally {
        builder.delete();
        list.delete();
      }
    }
    // A thickness too large for the part can come back as a degenerate or
    // unchanged solid instead of an error. An inward shell always removes
    // material (an outward one is only the new walls, so any size goes).
    const v0 = volumeOf(solid);
    if (degenerate(body, solid) || (!outward && v0 > 0 && volumeOf(body) >= v0 * (1 - 1e-6))) throw shellError(st, t);
    return body;
  }

  private applyHole(f: HoleFeature, st: State) {
    const sketch = st.sketches.get(f.sketch);
    const frame = st.frames.get(f.sketch);
    if (!sketch || !frame) throw new FeatureError(tr("The hole position sketch is missing"));
    const pts = sketchPoints(sketch.entities);
    if (!pts.length) throw new FeatureError(tr("Add sketch points to place holes"));
    const nominalDiameter = num(f.diameter);
    const cutDiameter = f.kind === 'tapped' ? num(f.tapDrillDiameter ?? nominalDiameter * 0.85) : nominalDiameter;
    const r = cutDiameter / 2;
    if (r <= 0) throw new FeatureError(tr("Diameter must be greater than zero"));
    if (f.kind === 'tapped' && cutDiameter >= nominalDiameter) throw new FeatureError(tr("The tap drill diameter must be smaller than the thread diameter"));
    const cutDir = scale(frame.n, f.flip ? 1 : -1);
    let depth: number;
    if (f.end === 'throughAll') depth = this.throughAllDepth(st, frame.o, cutDir);
    else if (f.end === 'toObject') {
      if (!f.toFace) throw new FeatureError(tr("Select the face the hole should stop at"));
      const i = this.resolveFace(f.toFace, st);
      const target = st.faces[i].desc;
      if (target.type !== 'plane') throw new FeatureError(tr("A hole can stop at a planar face only"));
      const denom = dot(cutDir, target.d);
      if (Math.abs(denom) < 1e-9) throw new FeatureError(tr("The hole axis is parallel to the face it should stop at"));
      const distance = dot(sub(target.p, frame.o), target.d) / denom;
      if (!(distance > 0)) throw new FeatureError(tr("The face to stop at is not in front of the hole"));
      // A hair past the face so the opening is clean rather than a thin skin.
      depth = distance + 1e-4;
    } else depth = num(f.depth);
    if (depth <= 0) throw new FeatureError(tr("Depth must be greater than zero"));
    const tipAngle = num(f.tipAngle ?? 118);
    const tipHalf = (tipAngle * Math.PI) / 360;
    if (f.tip === 'drill' && (tipHalf <= 0 || tipHalf >= Math.PI / 2)) throw new FeatureError(tr("The drill point angle must be between 0 and 180 degrees"));
    const tipDepth = f.tip === 'drill' && f.end === 'blind' ? r / Math.tan(tipHalf) : 0;
    // Profile in (radius, depth) coordinates, revolved around the hole axis.
    const prof: [number, number][] = [];
    if (f.kind === 'counterbore') {
      const cr = num(f.cbDiameter) / 2, cd = num(f.cbDepth);
      if (cr <= r) throw new FeatureError(tr("The counterbore diameter must be larger than the hole"));
      if (cd <= 0) throw new FeatureError(tr("Counterbore depth must be greater than zero"));
      // A shallower hole would turn the profile back on itself and leave a
      // ring of material in the counterbore.
      if (f.end !== 'throughAll' && depth <= cd) throw new FeatureError(tr("The hole depth must be greater than the counterbore depth"));
      const d = Math.max(depth, cd + 1e-3);
      prof.push([0, 0], [cr, 0], [cr, cd], [r, cd], [r, d], [0, d + tipDepth]);
    } else if (f.kind === 'doubleCounterbore') {
      const cr = num(f.cbDiameter) / 2, cd = num(f.cbDepth);
      const cr2 = num(f.cb2Diameter ?? nominalDiameter * 2.4) / 2, cd2 = num(f.cb2Depth ?? nominalDiameter * 0.4);
      if (cr <= r) throw new FeatureError(tr("The counterbore diameter must be larger than the hole"));
      if (cr2 <= cr) throw new FeatureError(tr("The second counterbore diameter must be larger than the first"));
      if (cd2 <= 0) throw new FeatureError(tr("Second counterbore depth must be greater than zero"));
      if (cd <= cd2) throw new FeatureError(tr("The first counterbore depth must be greater than the second"));
      if (f.end !== 'throughAll' && depth <= cd) throw new FeatureError(tr("The hole depth must be greater than the counterbore depth"));
      const d = Math.max(depth, cd + 1e-3);
      prof.push([0, 0], [cr2, 0], [cr2, cd2], [cr, cd2], [cr, cd], [r, cd], [r, d], [0, d + tipDepth]);
    } else if (f.kind === 'countersink') {
      const sr = num(f.csDiameter) / 2;
      const half = (num(f.csAngle) * Math.PI) / 360;
      if (sr <= r) throw new FeatureError(tr("The countersink diameter must be larger than the hole"));
      if (half <= 0 || half >= Math.PI / 2) throw new FeatureError(tr("The countersink angle must be between 0 and 180 degrees"));
      const sd = (sr - r) / Math.tan(half);
      // Like a counterbore: a blind hole ending inside its countersink was
      // silently made deeper than asked.
      if (f.end !== 'throughAll' && depth <= sd) throw new FeatureError(tr("The hole depth must be greater than the countersink depth"));
      const bottom = Math.max(depth, sd + 1e-3);
      prof.push([0, 0], [sr, 0], [r, sd], [r, bottom], [0, bottom + tipDepth]);
    } else if (f.kind === 'counterdrill') {
      const cr = num(f.cdDiameter ?? nominalDiameter * 1.8) / 2, cd = num(f.cdDepth ?? nominalDiameter * 0.5);
      const half = (num(f.cdAngle ?? 90) * Math.PI) / 360;
      if (cr <= r) throw new FeatureError(tr("The counterdrill diameter must be larger than the hole"));
      if (cd <= 0) throw new FeatureError(tr("Counterdrill depth must be greater than zero"));
      if (half <= 0 || half >= Math.PI / 2) throw new FeatureError(tr("The counterdrill angle must be between 0 and 180 degrees"));
      const taper = (cr - r) / Math.tan(half);
      if (f.end !== 'throughAll' && depth <= cd + taper) throw new FeatureError(tr("The hole depth must be greater than the counterdrill depth"));
      const d = Math.max(depth, cd + taper + 1e-3);
      prof.push([0, 0], [cr, 0], [cr, cd], [r, cd + taper], [r, d], [0, d + tipDepth]);
    } else if (f.kind === 'spotface') {
      const sr = num(f.sfDiameter ?? nominalDiameter * 1.8) / 2, sd = num(f.sfDepth ?? nominalDiameter * 0.4);
      if (sr <= r) throw new FeatureError(tr("The spotface diameter must be larger than the hole"));
      if (sd <= 0) throw new FeatureError(tr("Spotface depth must be greater than zero"));
      if (f.end !== 'throughAll' && depth <= sd) throw new FeatureError(tr("The hole depth must be greater than the spotface depth"));
      const d = Math.max(depth, sd + 1e-3);
      prof.push([0, 0], [sr, 0], [sr, sd], [r, sd], [r, d], [0, d + tipDepth]);
    } else {
      if (f.kind === 'tapped') this.warning = tr("Tapped holes are shown by their tap drill diameter; the thread form is not modeled.");
      prof.push([0, 0], [r, 0], [r, depth], [0, depth + tipDepth]);
    }
    // Small tip so the top face sits slightly above the surface for a clean cut.
    const dir = scale(frame.n, f.flip ? 1 : -1);
    const tools: Sh[] = [];
    const named: NamedFace[] = [];
    for (const p of pts) {
      const c = toWorld(frame, [p.x, p.y]);
      const xAxis = frame.x;
      const p3 = (q: [number, number]) => add(add(c, scale(xAxis, q[0])), scale(dir, q[1]));
      const edges = prof.map((q, i) => R.makeLine(p3(q), p3(prof[(i + 1) % prof.length])));
      const face = R.makeFace(R.assembleWire(edges));
      const tool = R.revolution(face, c, dir, 360) as unknown as Sh;
      tools.push(tool);
      named.push(...this.nameTool(f.id, tool, (_d, k) => `${p.id}:${k}`));
    }
    const tool = tools.length === 1 ? tools[0] : compound(tools);
    this.applyTool(f.id, st, tool, named, true);
  }

  private seedTools(featId: Id, seeds: Id[], st: State): Tool[] {
    if (!seeds.length) throw new FeatureError(tr("Select features to pattern"));
    return seeds.flatMap((id) => {
      const t = st.tools.get(id);
      if (t) return t.parts ?? [t];
      // Say why: the seed is gone, later in the tree, failed, or of a kind
      // that adds no tool body.
      const at = this.order.get(id);
      if (at === undefined) throw new FeatureError(tr("A seed feature no longer exists"));
      if (at.index > (this.order.get(featId)?.index ?? Infinity)) throw new FeatureError(tr("A seed feature comes after this feature in the tree"));
      if (SEED_TYPES.has(at.type)) throw new FeatureError(tr("A seed feature failed to build"));
      throw new FeatureError(tr("A seed feature cannot be patterned (only extrudes, revolves, holes, lofts, sweeps and patterns)"));
    });
  }

  /** Applies transformed copies of seed tools (in seed order). */
  private applyInstances(featId: Id, st: State, seeds: Tool[], transforms: ((s: Sh) => Sh)[]) {
    if (!transforms.length) throw new FeatureError(tr("The pattern has no instances"));
    const parts: Tool[] = [];
    let body = st.body;
    for (const seed of seeds) {
      const inst: Sh[] = [];
      const named: NamedFace[] = [];
      transforms.forEach((tf, i) => {
        const s = tf(seed.shape);
        inst.push(s);
        const faces = subShapes(s, 'face');
        faces.forEach((shape, k) => {
          const base = seed.faces[k]?.name ?? `${featId}:n${k}`;
          named.push({ shape, desc: describeFace(shape), name: `${base}@${featId}.${i + 1}`, feature: featId });
        });
      });
      const tool = inst.length === 1 ? inst[0] : compound(inst);
      if (seed.cut) {
        if (!body) throw new FeatureError(tr("There is no material to cut"));
        const v0 = volumeOf(body);
        body = cut(body, tool);
        if (v0 > 0 && !isEmpty(body) && volumeOf(body) >= v0 * (1 - 1e-9)) this.warning = tr("The copies of a cut do not remove any material. Check the direction and spacing.");
      } else body = body ? fuse(body, tool) : tool;
      parts.push({ shape: tool, cut: seed.cut, faces: named });
    }
    if (!body || isEmpty(body)) throw new FeatureError(tr("The pattern removed all material"));
    const allNamed = parts.flatMap((p) => p.faces);
    this.setFaces(st, this.nameFaces(featId, body, st, allNamed));
    st.body = body;
    st.edges = null;
    const tool = parts.length === 1 ? parts[0].shape : compound(parts.map((p) => p.shape));
    const mixed = parts.some((p) => p.cut) && parts.some((p) => !p.cut);
    st.tools.set(featId, { shape: tool, cut: parts.every((p) => p.cut), faces: allNamed, ...(mixed ? { parts } : {}) });
  }

  private dirVector(d: PatternDir, st: State): Vec3 {
    const ax = this.resolveAxis(d.ref, st);
    return scale(ax.d, d.flip ? -1 : 1);
  }

  private applyLinearPattern(f: LinearPatternFeature, st: State) {
    const seeds = this.seedTools(f.id, f.seeds, st);
    const n1 = Math.round(num(f.dir1.count));
    if (n1 < 1 || n1 > 1000) throw new FeatureError(tr("Instance count must be between 1 and 1000"));
    const v1 = scale(this.dirVector(f.dir1, st), num(f.dir1.spacing));
    // Zero spacing stacks every instance on the seed: nothing would change.
    if (n1 > 1 && len(v1) < 1e-9) throw new FeatureError(tr("Direction 1 spacing must not be zero"));
    let n2 = 1;
    let v2: Vec3 = [0, 0, 0];
    if (f.dir2) {
      n2 = Math.round(num(f.dir2.count));
      if (n2 < 1 || n2 > 1000) throw new FeatureError(tr("Instance count must be between 1 and 1000"));
      v2 = scale(this.dirVector(f.dir2, st), num(f.dir2.spacing));
      if (n2 > 1 && len(v2) < 1e-9) throw new FeatureError(tr("Direction 2 spacing must not be zero"));
    }
    if (n1 * n2 > 2000) throw new FeatureError(tr("Too many instances (maximum 2000)"));
    const tfs: ((s: Sh) => Sh)[] = [];
    for (let i = 0; i < n1; i++) {
      for (let j = 0; j < n2; j++) {
        if (i === 0 && j === 0) continue;
        const v = add(scale(v1, i), scale(v2, j));
        tfs.push((s) => translated(s, v));
      }
    }
    this.applyInstances(f.id, st, seeds, tfs);
  }

  private applyCircularPattern(f: CircularPatternFeature, st: State) {
    const seeds = this.seedTools(f.id, f.seeds, st);
    const ax = this.resolveAxis(f.axis, st);
    const n = Math.round(num(f.count));
    if (n < 2 || n > 1000) throw new FeatureError(tr("Instance count must be between 2 and 1000"));
    const total = num(f.angle);
    const step = f.equal ? (Math.abs(total - 360) < 1e-9 ? total / n : total / (n - 1)) : total;
    const d = scale(ax.d, f.flip ? -1 : 1);
    const tfs: ((s: Sh) => Sh)[] = [];
    for (let i = 1; i < n; i++) {
      // An instance a whole number of turns round lands on the seed (0° or 360° spacing).
      const turns = (step * i) / 360;
      if (Math.abs(turns - Math.round(turns)) < 1e-9) throw new FeatureError(tr("Pattern instances fall on top of each other. Check the angle."));
      const a = (step * i * Math.PI) / 180;
      tfs.push((s) => rotated(s, ax.p, d, a));
    }
    this.applyInstances(f.id, st, seeds, tfs);
  }

  private applyMirror(f: MirrorFeature, st: State) {
    const fr = this.resolvePlane(f.plane, st);
    if (!f.seeds.length) {
      if (!st.body) throw new FeatureError(tr("There is no body to mirror"));
      const m = mirrored(st.body, fr.o, fr.n);
      const tf = this.nameTool(f.id, m, (_d, k) => `m${k}`);
      // Name mirrored faces after their originals.
      const orig = st.faces;
      tf.forEach((t, k) => { if (orig[k]) t.name = `${orig[k].name}@${f.id}`; });
      this.applyTool(f.id, st, m, tf, false);
      return;
    }
    this.applyInstances(f.id, st, this.seedTools(f.id, f.seeds, st), [(s) => mirrored(s, fr.o, fr.n)]);
  }

  /** The first closed region of a profile sketch, as an outer wire and hole wires. */
  private profileLoops(sketchId: Id, st: State): { outer: Seg2[]; holes: Seg2[][]; frame: Frame; extra: boolean } {
    const { regions, frame } = this.sketchRegions(sketchId, st);
    const r = regions[0];
    return { outer: r.outer.segs, holes: r.holes.map((h) => h.segs), frame, extra: regions.length > 1 };
  }

  private static get EXTRA_CONTOURS() { return tr("Only the first closed contour of each profile was used; the other contours were ignored"); }

  private applyLoft(f: LoftFeature, st: State) {
    if (f.profiles.length < 2) throw new FeatureError(tr("Select at least two profiles"));
    const profs = f.profiles.map((id) => this.profileLoops(id, st));
    // Inner loops make a hollow loft when every profile has exactly one
    // (more than one cannot be matched between profiles reliably).
    const hollow = profs.every((p) => p.holes.length === 1);
    if (profs.some((p) => p.extra) || (!hollow && profs.some((p) => p.holes.length))) this.warning = ModelBuilder.EXTRA_CONTOURS;
    const failed = tr("The loft could not be created from these profiles");
    let tool: Sh;
    try {
      tool = R.loft(profs.map((p) => this.loopWire(p.outer, p.frame)), { ruled: f.ruled }) as unknown as Sh;
    } catch {
      throw new FeatureError(failed);
    }
    if (flat(tool)) throw new FeatureError(failed);
    if (hollow) {
      let core: Sh;
      try {
        core = R.loft(profs.map((p) => this.loopWire(p.holes[0], p.frame)), { ruled: f.ruled }) as unknown as Sh;
      } catch {
        throw new FeatureError(failed);
      }
      tool = cut(tool, core);
      if (isEmpty(tool) || flat(tool)) throw new FeatureError(failed);
    }
    this.applyTool(f.id, st, tool, this.nameTool(f.id, tool, (_d, k) => `l${k}`), f.cut);
  }

  /**
   * A coil: a circular profile swept along a helix about the profile sketch's
   * origin. The profile's distance from that origin is the coil radius.
   */
  private applySphere(f: SphereFeature, st: State) {
    const radius = num(f.radius);
    if (!(radius > 0)) throw new FeatureError(tr('The sphere radius must be greater than zero'));
    const ball = R.makeSphere(radius).translate(f.center[0], f.center[1], f.center[2]);
    const tool = ball as unknown as Sh;
    this.applyTool(f.id, st, tool, this.nameTool(f.id, tool, (_d, k) => `s${k}`), false);
  }

  private applyCoil(f: CoilFeature, st: State) {
    if (!f.profile) throw new FeatureError(tr("Select the profile sketch"));
    const sk = st.sketches.get(f.profile);
    const fr = st.frames.get(f.profile);
    if (!sk || !fr) throw new FeatureError(tr("The profile sketch is missing or failed to build"));
    const circles = sk.entities.filter((e) => e.t === 'circle' && !e.construction) as { c: string; r: number }[];
    if (circles.length !== 1) throw new FeatureError(tr("Coil needs a sketch with one circle"));
    const circle = circles[0];
    const ix = new SketchIndex(sk.entities);
    const centre = ix.pt(circle.c);
    const helixRadius = Math.hypot(centre[0], centre[1]);
    if (helixRadius < 1e-6) throw new FeatureError(tr("Draw the circle away from the sketch origin: the origin is the coil axis"));
    const pitch = num(f.pitch);
    if (!(pitch > 0)) throw new FeatureError(tr("The pitch must be greater than zero"));
    const turns = f.byHeight ? num(f.height) / pitch : num(f.revolutions);
    if (!(turns > 0)) throw new FeatureError(tr("The coil needs at least one turn"));
    const height = f.byHeight ? num(f.height) : pitch * turns;
    const helix = R.makeHelix(pitch, height, helixRadius, [...fr.o], [...fr.n], f.left);
    // Start the swept circle at the helix start, square to its tangent.
    const start = helix.startPoint;
    const tan0 = helix.tangentAt(0);
    const tangent = normalize([tan0.x, tan0.y, tan0.z]);
    let u = cross(tangent, fr.n);
    if (len(u) < 1e-9) u = perpendicular(tangent);
    u = normalize(u);
    const v = normalize(cross(tangent, u));
    const radius = circle.r;
    const points: Vec3[] = [];
    for (let i = 0; i < 48; i++) {
      const a = (Math.PI * 2 * i) / 48;
      const c = Math.cos(a) * radius, s2 = Math.sin(a) * radius;
      points.push([
        start.x + u[0] * c + v[0] * s2,
        start.y + u[1] * c + v[1] * s2,
        start.z + u[2] * c + v[2] * s2,
      ]);
    }
    const profile = R.makePolygon(points) as unknown as R.Face;
    let tool: Sh;
    try {
      tool = R.genericSweep(profile.outerWire(), helix, { frenet: true }) as unknown as Sh;
    } catch {
      throw new FeatureError(tr("The coil could not be swept. Check the profile and the pitch."));
    }
    if (isEmpty(tool)) throw new FeatureError(tr("The coil could not be swept. Check the profile and the pitch."));
    this.applyTool(f.id, st, tool, this.nameTool(f.id, tool, (_d, k) => `c${k}`), f.cut);
  }

  /**
   * A rib: every straight line of the sketch becomes a wall of the given
   * thickness, extruded along the sketch normal (symmetrically if asked).
   */
  private applyRib(f: RibFeature, st: State) {
    if (!f.sketch) throw new FeatureError(tr("Select the sketch with the rib lines"));
    const sk = st.sketches.get(f.sketch);
    const fr = st.frames.get(f.sketch);
    if (!sk || !fr) throw new FeatureError(tr("The rib sketch is missing or failed to build"));
    const thickness = num(f.thickness);
    const depth = num(f.depth);
    if (!(thickness > 0)) throw new FeatureError(tr("The rib thickness must be greater than zero"));
    if (!(depth > 0)) throw new FeatureError(tr("The rib depth must be greater than zero"));
    const ix = new SketchIndex(sk.entities);
    const normal: Vec3 = f.flip ? scale(fr.n, -1) : fr.n;
    const from: Vec3 = f.symmetric ? scale(normal, -depth / 2) : [0, 0, 0];
    const walls: Sh[] = [];
    for (const e of sk.entities) {
      if (e.t !== 'line' || e.construction) continue;
      const a = ix.pt(e.a);
      const b = ix.pt(e.b);
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const length = Math.hypot(dx, dy);
      if (length < 1e-9) continue;
      const nx = (-dy / length) * (thickness / 2);
      const ny = (dx / length) * (thickness / 2);
      const loop: [number, number][] = [
        [a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny],
      ];
      const points = loop.map((q) => add(toWorld(fr, q), from));
      const face = R.makePolygon(points) as unknown as R.Face;
      walls.push(R.basicFaceExtrusion(face, new R.Vector(scale(normal, depth))) as unknown as Sh);
    }
    if (!walls.length) throw new FeatureError(tr("The rib sketch has no straight lines"));
    const tool = this.fuseAll(walls);
    if (isEmpty(tool)) throw new FeatureError(tr("The rib could not be built"));
    this.applyTool(f.id, st, tool, this.nameTool(f.id, tool, (_d, k) => `r${k}`), f.cut);
  }

  /**
   * Direct edit: push a planar face along its normal. Positive adds a slab
   * over the face, negative cuts a layer out of it.
   */
  private applyOffsetFace(f: OffsetFaceFeature, st: State) {
    if (!f.face) throw new FeatureError(tr("Select a planar face to offset"));
    if (!st.body) throw new FeatureError(tr("There is no body to edit"));
    const nf = st.faces[this.resolveFace(f.face, st)];
    const d = nf.desc;
    if (d.type !== 'plane') throw new FeatureError(tr("Offset Face works on planar faces"));
    const off = num(f.offset);
    if (Math.abs(off) < 1e-9) throw new FeatureError(tr("The offset must not be zero"));
    const replicadFace = nf.shape as unknown as R.Face;
    const outer = replicadFace.clone().outerWire();
    let profile = R.makeFace(outer) as unknown as R.Face;
    const holes = replicadFace.clone().innerWires();
    if (holes.length) profile = R.addHolesInFace(profile, holes) as unknown as R.Face;
    const slab = R.basicFaceExtrusion(profile, new R.Vector(scale(d.d, off))) as unknown as Sh;
    if (isEmpty(slab)) throw new FeatureError(tr("The face could not be offset"));
    this.applyTool(f.id, st, slab, this.nameTool(f.id, slab, (_d, k) => `o${k}`), off < 0);
  }

  /** Thickens a sketch profile into a sheet-metal body (base flange). */
  private applyBaseFlange(f: BaseFlangeFeature, st: State) {
    const thickness = num(f.thickness);
    const bendRadius = num(f.bendRadius ?? 0);
    if (!(thickness > 0)) throw new FeatureError(tr("The sheet thickness must be greater than zero"));
    if (bendRadius < 0) throw new FeatureError(tr("The bend radius cannot be negative"));
    const { regions, frame } = this.sketchRegions(f.sketch, st, f.contours);
    const dir = scale(frame.n, f.flip ? -1 : 1);
    const pieces: Sh[] = regions.map((r) => R.basicFaceExtrusion(this.regionFace(r, frame), new R.Vector(scale(dir, thickness))) as unknown as Sh);
    const tool = pieces.length === 1 ? pieces[0] : this.fuseAll(pieces);
    if (isEmpty(tool)) throw new FeatureError(tr("The flange could not be created"));
    const named = this.nameTool(f.id, tool, (_d, k) => `s${k}`);
    st.tools.set(f.id, { shape: tool, cut: false, faces: named });
    st.sheet = { thickness, bendRadius };
    // With an existing body the flange becomes its own body, like Fusion.
    if (st.body) { this.addBody(st, tool, named); return; }
    st.body = tool;
    this.setFaces(st, named);
    st.edges = null;
  }

  /**
   * Bends a wall up along a straight edge of the sheet: a bend block filling
   * the corner plus a wall of the sheet thickness at the bend angle.
   */
  private applyEdgeFlange(f: EdgeFlangeFeature, st: State) {
    if (!st.body) throw new FeatureError(tr("There is no sheet-metal body to flange"));
    const edge = this.edgesOf(st)[this.resolveEdge(f.edge, st)];
    const d = edge.desc;
    if (d.type !== 'line' || !d.dir) throw new FeatureError(tr("Edge flanges need a straight edge"));
    const dir = normalize(d.dir);
    const a = d.a;
    const mid: Vec3 = [(a[0] + d.b[0]) / 2, (a[1] + d.b[1]) / 2, (a[2] + d.b[2]) / 2];
    const lenEdge = dist(a, d.b);
    if (!(lenEdge > 1e-6)) throw new FeatureError(tr("The selected edge is too short"));
    // The sheet face is the largest planar face the edge separates from a side face.
    const faceIdx = edge.faces.filter((i) => st.faces[i]?.desc.type === 'plane')
      .sort((i, j) => st.faces[j].desc.area - st.faces[i].desc.area)[0];
    if (faceIdx == null) throw new FeatureError(tr("Select an edge between the sheet face and a side face"));
    const desc = st.faces[faceIdx].desc;
    const n = normalize(desc.d);
    const sDir = this.edgeOutward(mid, desc.center, n, dir);
    const thickness = st.sheet?.thickness ?? num(f.thickness ?? 2);
    if (!(thickness > 0)) throw new FeatureError(tr("The sheet thickness must be greater than zero"));
    const length = num(f.length);
    if (!(length > 0)) throw new FeatureError(tr("The flange length must be greater than zero"));
    const angle = (Math.max(0, Math.min(180, num(f.angle ?? 90))) * Math.PI) / 180;
    const up = f.flip ? scale(n, -1) : n;
    const faceAt = (s: number, z: number): Vec3 => add(a, add(scale(sDir, s), scale(up, z)));
    const prism = (points: Vec3[]): Sh => R.basicFaceExtrusion(R.makePolygon(points) as unknown as R.Face, new R.Vector(scale(dir, lenEdge))) as unknown as Sh;
    const bendRadius = Math.max(0, st.sheet?.bendRadius ?? 0);
    let tool: Sh;
    if (!f.flip && bendRadius > 1e-6) {
      // Rounded bend: concentric inner (r) and outer (r + t) arcs, then the wall.
      const r = Math.min(bendRadius, Math.max(length, 1) * 2);
      const R = r + thickness;
      const end = angle - Math.PI / 2;
      const arc = (rad: number, alpha: number): [number, number] => [-r + rad * Math.cos(alpha), r + rad * Math.sin(alpha)];
      const pts: [number, number][] = [[-r, -thickness]];
      if (end > -Math.PI / 2 + 1e-6) {
        const steps = 8;
        for (let i = 1; i <= steps; i++) {
          const alpha = -Math.PI / 2 + ((end + Math.PI / 2) * i) / steps;
          pts.push(arc(R, alpha));
        }
      }
      const outerEnd = arc(R, end);
      const innerEnd = arc(r, end);
      const W2: [number, number] = [Math.cos(angle), Math.sin(angle)];
      pts.push([outerEnd[0] + W2[0] * length, outerEnd[1] + W2[1] * length]);
      pts.push([innerEnd[0] + W2[0] * length, innerEnd[1] + W2[1] * length]);
      pts.push(innerEnd);
      if (end > -Math.PI / 2 + 1e-6) {
        const steps = 8;
        for (let i = steps - 1; i >= 1; i--) {
          const alpha = -Math.PI / 2 + ((end + Math.PI / 2) * i) / steps;
          pts.push(arc(r, alpha));
        }
      }
      pts.push([-r, 0]);
      tool = prism(pts.map(([sv, zv]) => add(a, add(scale(sDir, sv), scale(n, zv)))));
    } else {
      const up = f.flip ? scale(n, -1) : n;
      const Wf = add(scale(sDir, Math.cos(angle)), scale(up, Math.sin(angle)));
      const Nwf = add(scale(sDir, Math.sin(angle)), scale(up, -Math.cos(angle)));
      const p0 = faceAt(0, 0);
      const p1 = add(p0, scale(Nwf, thickness));
      const p2 = add(p1, scale(Wf, length));
      const p3 = add(p0, scale(Wf, length));
      const m = scale(n, -1);
      const q0 = a;
      const q1 = add(a, scale(sDir, thickness));
      const q2 = add(q1, scale(m, thickness));
      const q3 = add(a, scale(m, thickness));
      tool = fuse(prism([p0, p1, p2, p3]), prism([q0, q1, q2, q3]));
    }
    if (isEmpty(tool)) throw new FeatureError(tr("The edge flange could not be created"));
    this.applyTool(f.id, st, tool, this.nameTool(f.id, tool, (_d, k) => `e${k}`), false);
  }

  /** Direction in the face plane pointing away from its material, square to the edge. */
  private edgeOutward(mid: Vec3, center: Vec3, n: Vec3, dir: Vec3): Vec3 {
    let out = sub(mid, center);
    out = sub(out, scale(n, dot(out, n)));
    if (len(out) < 1e-6) out = cross(dir, n);
    out = sub(out, scale(dir, dot(out, dir)));
    if (len(out) < 1e-6) out = cross(dir, n);
    return normalize(out);
  }

  /**
   * Unfolds the sheet: the base flange profile plus a flat strip for every edge
   * flange, each strip extended by its bend allowance (angle × (r + K·t)).
   */
  private applyFlatPattern(f: FlatPatternFeature, st: State) {
    const before = this.currentFeatures.slice(0, this.currentIndex);
    let base: BaseFlangeFeature | null = null;
    for (const x of before) if (x.type === 'baseFlange') base = x;
    if (!base) throw new FeatureError(tr("Add a base flange before the flat pattern"));
    const { regions, frame } = this.sketchRegions(base.sketch, st, base.contours);
    const thickness = num(base.thickness);
    if (!(thickness > 0)) throw new FeatureError(tr("The sheet thickness must be greater than zero"));
    const k = Math.max(0, Math.min(1, num(f.kFactor ?? 0.5)));
    const dir = scale(frame.n, base.flip ? -1 : 1);
    const toWorld = (u: number, v: number): Vec3 => add(frame.o, add(scale(frame.x, u), scale(frame.y, v)));
    const to2d = (p: Vec3): [number, number] => [dot(sub(p, frame.o), frame.x), dot(sub(p, frame.o), frame.y)];
    const pieces: Sh[] = [];
    const extrude = (points: Vec3[]): Sh => R.basicFaceExtrusion(R.makePolygon(points) as unknown as R.Face, new R.Vector(scale(dir, thickness))) as unknown as Sh;
    for (const r of regions) pieces.push(R.basicFaceExtrusion(this.regionFace(r, frame), new R.Vector(scale(dir, thickness))) as unknown as Sh);
    // A rough centre of the base region, to point each strip outward.
    const first = regions[0];
    let cu = 0, cv = 0;
    if (first) for (const p of first.outer.poly) { cu += p[0]; cv += p[1]; }
    if (first?.outer.poly.length) { cu /= first.outer.poly.length; cv /= first.outer.poly.length; }
    for (const ef of before) {
      if (ef.type !== 'edgeFlange') continue;
      const edge = this.edgesOf(st)[this.resolveEdge(ef.edge, st)];
      const d = edge.desc;
      if (d.type !== 'line' || !d.dir) continue;
      const a2 = to2d(d.a);
      const b2 = to2d(d.b);
      const ex = b2[0] - a2[0], ey = b2[1] - a2[1];
      const el = Math.hypot(ex, ey);
      if (el < 1e-6) continue;
      const ux = ex / el, uy = ey / el;
      let nx = -uy, ny = ux;
      const mx = (a2[0] + b2[0]) / 2 - cu, my = (a2[1] + b2[1]) / 2 - cv;
      if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
      const rBend = st.sheet?.bendRadius ?? thickness;
      const angle = (Math.max(0, Math.min(180, num(ef.angle ?? 90))) * Math.PI) / 180;
      const flat = num(ef.length) + angle * (rBend + k * thickness);
      // Start inside the base by one thickness so the union is watertight.
      const su = -thickness;
      const poly2: [number, number][] = [
        [a2[0] + nx * su, a2[1] + ny * su],
        [b2[0] + nx * su, b2[1] + ny * su],
        [b2[0] + nx * flat, b2[1] + ny * flat],
        [a2[0] + nx * flat, a2[1] + ny * flat],
      ];
      pieces.push(extrude(poly2.map(([u, v]) => toWorld(u, v))));
    }
    const flatBody = pieces.length === 1 ? pieces[0] : this.fuseAll(pieces);
    if (isEmpty(flatBody)) throw new FeatureError(tr("The flat pattern could not be created"));
    st.body = flatBody;
    this.setFaces(st, this.nameFaces(f.id, flatBody, st, [], (_d, k2) => `fp${k2}`));
    st.edges = null;
  }

  /** Splits the body with an axis-aligned plane and keeps the requested side. */
  private applySplitBody(f: SplitBodyFeature, st: State) {
    if (!st.body) throw new FeatureError(tr("There is no body to split"));
    const b = bbox(st.body);
    if (!b) throw new FeatureError(tr("There is no body to split"));
    const index = f.axis === 'x' ? 0 : f.axis === 'y' ? 1 : 2;
    const off = num(f.offset);
    const pad = Math.max(10, len(sub(b.max, b.min)) * 2);
    const min: Vec3 = [b.min[0] - pad, b.min[1] - pad, b.min[2] - pad];
    const max: Vec3 = [b.max[0] + pad, b.max[1] + pad, b.max[2] + pad];
    // Remove the material on the discarded side.
    if (!f.flip) max[index] = Math.min(max[index], off);
    else min[index] = Math.max(min[index], off);
    if (!(max[index] > min[index])) throw new FeatureError(tr("The split plane does not pass through the body"));
    const tool = R.makeBox(min, max) as unknown as Sh;
    if (f.keepBoth) {
      // The other half stays as a second body instead of being discarded.
      const discarded = common(st.body, tool);
      if (!isEmpty(discarded)) {
        this.applyTool(f.id, st, tool, this.nameTool(f.id, tool, (_d, k) => `p${k}`), true);
        this.addBody(st, discarded, this.nameTool(f.id, discarded, (_d, k) => `b${k}`));
        return;
      }
    }
    this.applyTool(f.id, st, tool, this.nameTool(f.id, tool, (_d, k) => `p${k}`), true);
  }

  /** Uniformly scales the whole body about the world origin, keeping face names. */
  private applyScaleBody(f: ScaleBodyFeature, st: State) {
    if (!st.body) throw new FeatureError(tr("There is no body to scale"));
    const factor = num(f.factor);
    if (!(factor > 0)) throw new FeatureError(tr("The scale factor must be greater than zero"));
    if (Math.abs(factor - 1) < 1e-12) return;
    const at: Vec3 = [0, 0, 0];
    st.body = scaled(st.body, at, factor);
    st.bodies = st.bodies.map((b) => scaled(b, at, factor));
    const scaleFace = (nf: typeof st.faces[number]) => {
      const desc = { ...nf.desc, p: scale(nf.desc.p, factor), center: scale(nf.desc.center, factor), area: nf.desc.area * factor * factor } as typeof nf.desc;
      if ('r' in nf.desc && typeof nf.desc.r === 'number') (desc as { r: number }).r = nf.desc.r * factor;
      return { ...nf, shape: scaled(nf.shape, at, factor), desc };
    };
    const primary = st.faces.slice(0, st.faces.length - st.extraFaces.length).map(scaleFace);
    st.extraFaces = st.extraFaces.map(scaleFace);
    st.faces = [...primary, ...st.extraFaces];
    st.edges = null;
  }

  /** Moves and rotates the whole body, keeping every face name attached to its face. */
  private applyMoveBody(f: MoveBodyFeature, st: State) {
    if (!st.body) throw new FeatureError(tr("There is no body to move"));
    const v: Vec3 = [num(f.dx), num(f.dy), num(f.dz)];
    const rotX = num(f.rotX ?? 0), rotY = num(f.rotY ?? 0), rotZ = num(f.rotZ ?? 0);
    const rotate = (p: Vec3): Vec3 => {
      let [x, y, z] = p;
      if (rotX) { const a = (rotX * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); [y, z] = [y * c - z * s, y * s + z * c]; }
      if (rotY) { const a = (rotY * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); [x, z] = [x * c + z * s, -x * s + z * c]; }
      if (rotZ) { const a = (rotZ * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); [x, y] = [x * c - y * s, x * s + y * c]; }
      return [x, y, z];
    };
    const rotateShape = (shape: Sh): Sh => {
      let out = shape;
      const axes: [Vec3, number][] = [[[1, 0, 0], rotX], [[0, 1, 0], rotY], [[0, 0, 1], rotZ]];
      for (const [axis, angle] of axes) if (angle) out = rotated(out, [0, 0, 0], axis, (angle * Math.PI) / 180);
      return out;
    };
    if (len(v) > 1e-12) st.body = translated(st.body, v);
    if (rotX || rotY || rotZ) st.body = rotateShape(st.body);
    if (len(v) > 1e-12) st.bodies = st.bodies.map((b) => translated(b, v));
    if (rotX || rotY || rotZ) st.bodies = st.bodies.map(rotateShape);
    const moveFace = (nf: typeof st.faces[number]) => {
      let shape = nf.shape;
      if (len(v) > 1e-12) shape = translated(shape, v);
      shape = rotateShape(shape);
      return {
        ...nf,
        shape,
        desc: { ...nf.desc, p: rotate(add(nf.desc.p, v)), center: rotate(add(nf.desc.center, v)), d: rotate(nf.desc.d) },
      };
    };
    const primary = st.faces.slice(0, st.faces.length - st.extraFaces.length).map(moveFace);
    st.extraFaces = st.extraFaces.map(moveFace);
    st.faces = [...primary, ...st.extraFaces];
    st.edges = null;
  }

  /** A thread: a triangular groove swept along a helix on a cylindrical face and cut in. */
  private applyThread(f: ThreadFeature, st: State) {
    if (!f.face) throw new FeatureError(tr("Select a cylindrical face to thread"));
    const desc = st.faces[this.resolveFace(f.face, st)].desc;
    if (desc.type !== 'cylinder' || !desc.r) throw new FeatureError(tr("Threads are cut into cylindrical faces"));
    const pitch = num(f.pitch);
    const length = num(f.length);
    const depth = num(f.depth);
    if (!(pitch > 0) || !(length > 0) || !(depth > 0)) throw new FeatureError(tr("The thread pitch, length and depth must be greater than zero"));
    if (depth >= desc.r * 0.9) throw new FeatureError(tr("The thread depth is too large for this radius"));
    const axis: Vec3 = [...desc.p];
    const dir = normalize(desc.d);
    const helix = R.makeHelix(pitch, length, desc.r, [...axis], [...dir], f.left);
    const start = helix.startPoint;
    const s3: Vec3 = [start.x, start.y, start.z];
    const tan = helix.tangentAt(0);
    const tangent = normalize([tan.x, tan.y, tan.z]);
    const radial = normalize(sub(s3, axis));
    let axial = normalize(cross(tangent, radial));
    if (dot(axial, dir) < 0) axial = scale(axial, -1);
    // A 60 degree groove: apex inside the surface, base outside it.
    const apex = add(s3, scale(radial, -depth));
    const base1 = add(add(s3, scale(radial, depth * 0.35)), scale(axial, pitch * 0.32));
    const base2 = add(add(s3, scale(radial, depth * 0.35)), scale(axial, -pitch * 0.32));
    const profile = R.makePolygon([apex, base1, base2]) as unknown as R.Face;
    let tool: Sh;
    try {
      tool = R.genericSweep(profile.outerWire(), helix, { frenet: true }) as unknown as Sh;
    } catch {
      throw new FeatureError(tr("The thread could not be swept. Check the pitch and the thread depth."));
    }
    if (isEmpty(tool)) throw new FeatureError(tr("The thread could not be swept. Check the pitch and the thread depth."));
    this.applyTool(f.id, st, tool, this.nameTool(f.id, tool, (_d, k) => `t${k}`), true);
  }

  private applySweep(f: SweepFeature, st: State) {
    if (!f.profile || !f.path) throw new FeatureError(tr("Select a profile and a path"));
    const prof = this.profileLoops(f.profile, st);
    if (prof.extra) this.warning = ModelBuilder.EXTRA_CONTOURS;
    const pathSk = st.sketches.get(f.path);
    const pathFr = st.frames.get(f.path);
    if (!pathSk || !pathFr) throw new FeatureError(tr("The path sketch is missing"));
    const ix = new SketchIndex(pathSk.entities);
    // Path pieces with their sketch end points (none for closed curves).
    const pieces: { edges: any[]; a?: Vec2; b?: Vec2 }[] = [];
    for (const e of pathSk.entities) {
      if (e.construction) continue;
      const w = (id: string) => toWorld(pathFr, ix.pt(id));
      if (e.t === 'line') pieces.push({ edges: [R.makeLine(w(e.a), w(e.b))], a: ix.pt(e.a), b: ix.pt(e.b) });
      else if (e.t === 'arc') {
        const c = ix.pt(e.c), a = ix.pt(e.a), b = ix.pt(e.b);
        const r = Math.hypot(a[0] - c[0], a[1] - c[1]);
        const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
        let a1 = Math.atan2(b[1] - c[1], b[0] - c[0]);
        if (a1 <= a0) a1 += 2 * Math.PI;
        const am = (a0 + a1) / 2;
        pieces.push({ edges: [R.makeThreePointArc(w(e.a), toWorld(pathFr, [c[0] + r * Math.cos(am), c[1] + r * Math.sin(am)]), w(e.b))], a, b });
      } else if (e.t === 'spline') {
        const pts = e.pts.map((p) => ix.pt(p));
        pieces.push({ edges: splineBeziers(pts).map((bz) => R.makeBezierCurve(bz.map((p) => toWorld(pathFr, p)))), a: pts[0], b: pts[pts.length - 1] });
      } else if (e.t === 'circle') pieces.push({ edges: [R.makeCircle(e.r, toWorld(pathFr, ix.pt(e.c)), pathFr.n)] });
    }
    const edges = chainPieces(pieces).flatMap((p) => p.edges);
    if (!edges.length) throw new FeatureError(tr("The path sketch is empty"));
    let tool: Sh;
    try {
      const spine = R.assembleWire(edges);
      tool = R.genericSweep(this.loopWire(prof.outer, prof.frame), spine, { frenet: true }) as unknown as Sh;
      // Inner loops of the profile are swept too and removed (a tube profile makes a pipe).
      for (const h of prof.holes) tool = cut(tool, R.genericSweep(this.loopWire(h, prof.frame), R.assembleWire(edges), { frenet: true }) as unknown as Sh);
    } catch {
      throw new FeatureError(sweepFailed());
    }
    // A path in the profile's plane sweeps a solid without volume.
    if (isEmpty(tool) || flat(tool)) throw new FeatureError(sweepFailed());
    this.applyTool(f.id, st, tool, this.nameTool(f.id, tool, (_d, k) => `s${k}`), f.cut);
  }

  /**
   * A stepped shaft along +X: a half profile in the XY plane revolved about the
   * axis, with optional 45-degree end chamfers and one keyway cut into a
   * segment. Used by the mechanical shaft designer.
   */
  private applyShaft(f: ShaftFeature, st: State) {
    const segments = f.segments.map((s) => ({ d: num(s.diameter), l: num(s.length) }));
    if (!segments.length) throw new FeatureError(tr("Add at least one shaft segment"));
    for (const s of segments) {
      if (!(s.d > 0)) throw new FeatureError(tr("Shaft diameters must be greater than zero"));
      if (!(s.l > 0)) throw new FeatureError(tr("Shaft segment lengths must be greater than zero"));
    }
    const chamfer = Math.max(0, num(f.endChamfer ?? 0));
    const firstR = segments[0].d / 2, lastR = segments[segments.length - 1].d / 2;
    if (chamfer > 0 && (chamfer >= firstR || chamfer >= lastR)) throw new FeatureError(tr("The end chamfer must be smaller than the shaft radius"));
    if (chamfer > 0 && (chamfer >= segments[0].l * 0.45 || chamfer >= segments[segments.length - 1].l * 0.45)) {
      throw new FeatureError(tr("The end chamfer is too long for the end segment"));
    }
    const pts: [number, number][] = [[0, 0]];
    if (chamfer > 0) pts.push([0, firstR - chamfer], [chamfer, firstR]);
    else pts.push([0, firstR]);
    let x = 0;
    let previousR = firstR;
    for (const [i, s] of segments.entries()) {
      const r = s.d / 2;
      if (i > 0 && Math.abs(r - previousR) > 1e-9) pts.push([x, previousR], [x, r]);
      const last = i === segments.length - 1;
      const end = last && chamfer > 0 ? x + s.l - chamfer : x + s.l;
      pts.push([end, r]);
      if (last && chamfer > 0) pts.push([x + s.l, r - chamfer]);
      x += s.l;
      previousR = r;
    }
    pts.push([x, 0]);
    const clean = pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-9);
    const edges = clean.map((p, i) => R.makeLine([p[0], p[1], 0], [clean[(i + 1) % clean.length][0], clean[(i + 1) % clean.length][1], 0]));
    const face = R.makeFace(R.assembleWire(edges));
    let tool = R.revolution(face, [0, 0, 0], [1, 0, 0], 360) as unknown as Sh;

    const k = f.keyway;
    if (k) {
      const index = Math.trunc(Number(k.segment));
      const seg = segments[index];
      if (!seg) throw new FeatureError(tr("Select the segment that carries the keyway"));
      const width = num(k.width), depth = num(k.depth), length = num(k.length);
      if (!(width > 0) || !(depth > 0) || !(length > 0)) throw new FeatureError(tr("Keyway width, depth and length must be greater than zero"));
      if (depth >= seg.d / 2) throw new FeatureError(tr("Keyway depth must be less than the shaft radius"));
      if (width >= seg.d) throw new FeatureError(tr("Keyway width must be less than the shaft diameter"));
      if (length > seg.l) throw new FeatureError(tr("Keyway length cannot be longer than its segment"));
      if (length < width) throw new FeatureError(tr("Keyway length must be at least its width"));
      let start = 0;
      for (let i = 0; i < index; i++) start += segments[i].l;
      const half = width / 2;
      const x0 = start + (seg.l - length) / 2;
      const x1 = x0 + length;
      const y0 = seg.d / 2 - depth;
      const height = depth + 1;
      const box = R.makeBox([x0 + half, y0, -half], [x1 - half, seg.d / 2 + 1, half]);
      const rounded = fuse(
        fuse(box, R.makeCylinder(half, height, [x0 + half, y0, 0], [0, 1, 0])),
        R.makeCylinder(half, height, [x1 - half, y0, 0], [0, 1, 0]),
      );
      tool = cut(tool, rounded);
    }
    const named = this.nameTool(f.id, tool, (_d, i) => `s${i}`);
    this.applyTool(f.id, st, tool, named, false);
  }

  /**
   * Power-transmission generators: gears, worm drives, belt drives and
   * sprockets. Each builder returns one solid, or a compound of the parts of a
   * drive (the two sheaves and the belt), which is added like any boss tool.
   */
  private applyTransmission(f: SpurGearFeature | BevelGearFeature | WormGearFeature | VBeltFeature | SyncBeltFeature | SprocketFeature, st: State) {
    const ctx: PtContext = { num, fail: (message: string) => { throw new FeatureError(message); } };
    let tool: Sh;
    try {
      switch (f.type) {
        case 'spurGear': tool = buildSpurGear(ctx, f); break;
        case 'bevelGear': tool = buildBevelGear(ctx, f); break;
        case 'wormGear': tool = buildWormGear(ctx, f); break;
        case 'vBelt': tool = buildVBelt(ctx, f); break;
        case 'syncBelt': tool = buildSyncBelt(ctx, f); break;
        case 'sprocket': tool = buildSprocket(ctx, f); break;
      }
    } catch (e) {
      if (e instanceof FeatureError) throw e;
      throw new FeatureError(tr("The transmission could not be built from these values"));
    }
    if (isEmpty(tool)) throw new FeatureError(tr("The transmission could not be built from these values"));
    const named = this.nameTool(f.id, tool, (_d, k) => `p${k}`);
    this.applyTool(f.id, st, tool, named, false);
  }

  private applyDraft(f: DraftFeature, st: State) {
    if (!st.body) throw new FeatureError(tr("There is no body to draft"));
    if (!f.faces.length) throw new FeatureError(tr("Select faces to draft"));
    const fr = this.resolvePlane(f.neutral, st);
    const oc = getOc();
    const dir = scale(fr.n, f.flip ? -1 : 1);
    const selected = f.faces.map((r) => st.faces[this.resolveFace(r, st)]);
    const builder = new oc.BRepOffsetAPI_DraftAngle(st.body.wrapped);
    const pln = plane(fr.o, dir);
    const gd = gdir(dir);
    let body: Sh;
    try {
      for (const sel of selected) {
        builder.Add(sel.shape.wrapped, gd, (num(f.angle) * Math.PI) / 180, pln, true);
        if (!builder.AddDone()) throw new FeatureError(tr("Draft cannot be applied to one of the faces"));
      }
      builder.Build();
      body = wrap(builder.Shape());
    } catch (e) {
      if (e instanceof FeatureError) throw e;
      throw new FeatureError(tr("The draft could not be created"));
    } finally {
      builder.delete();
      pln.delete();
      gd.delete();
    }
    if (degenerate(body, st.body)) throw new FeatureError(tr("The draft could not be created"));
    // A drafted face is named after the face it was made from, not by its
    // place in the body: drafting one more face must not rename the others
    // (which would move a later fillet on one of their edges to another edge).
    const mids = selected.map((s) => ({ m: s.desc.center, name: s.name }));
    this.setFaces(st, this.nameFaces(f.id, body, st, [], (d) => `${f.id}:d:${nearestName(mids, d.center)}`));
    st.body = body;
    st.edges = null;
  }

  private importCache = new Map<Id, Sh>();
  private importVersions = new Map<Id, { text: string | undefined; version: number }>();
  private importSerial = 0;

  /** A file key is local to its document; another part may reuse it for other data. */
  private importVersion(blob: Id, text: string | undefined): number {
    const previous = this.importVersions.get(blob);
    if (previous && previous.text === text) return previous.version;
    const version = ++this.importSerial;
    this.importVersions.set(blob, { text, version });
    this.importCache.delete(blob);
    return version;
  }

  private async applyImport(f: ImportFeature, st: State, req: BuildRequest) {
    // Preview imports do not pass through the main step-cache key.
    this.importVersion(f.blob, req.blobs[f.blob]);
    let shape = this.importCache.get(f.blob);
    if (!shape) {
      const text = req.blobs[f.blob];
      if (!text) throw new FeatureError(tr("The imported file data is missing"));
      shape = f.format === 'brep' ? (R.deserializeShape(text) as unknown as Sh) : await readStepCached(text);
      this.importCache.set(f.blob, shape);
    }
    const named = this.nameTool(f.id, shape, (_d, k) => `i${k}`);
    this.applyTool(f.id, st, shape, named, false);
  }

  // ---- output ----

  private meshParams(shape: Sh, quality: number): { tol: number; ang: number } {
    const b = boxOf(shape);
    const diag = b ? dist(b.min, b.max) : 1;
    const q = Math.max(0, Math.min(2, quality));
    return { tol: Math.max(diag * [0.002, 0.0006, 0.0002][q], 1e-4), ang: [0.5, 0.25, 0.12][q] };
  }

  private meshBody(shape: Sh, quality: number): MeshData {
    const { tol, ang } = this.meshParams(shape, quality);
    const m = meshShape(shape, tol, ang);
    const e = meshEdgesOf(shape, tol, ang);
    return {
      positions: m.positions,
      normals: m.normals,
      indices: m.indices,
      vertexFace: new Float32Array(m.positions.length / 3),
      edgePositions: e.lines,
      edgeIds: new Float32Array(e.lines.length / 3),
      vertices: new Float32Array(0),
    };
  }

  /**
   * Mesh of an assembly. Every component keeps its own face and edge lists,
   * named after the component, so a pick selects the component and a joint can
   * grip one of its faces or edges.
   */
  private meshAssembly(parts: { id: Id; name: string; shape: Sh }[], quality: number): { mesh: MeshData | null; faces: FaceInfo[]; edges: EdgeInfo[] } {
    const faces: FaceInfo[] = [];
    const edges: EdgeInfo[] = [];
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    const vertexFace: number[] = [];
    const edgePositions: number[] = [];
    const edgeIds: number[] = [];
    const vertices: number[] = [];
    for (const part of parts) {
      const faceShapes = subShapes(part.shape, 'face');
      const faceBase = faces.length;
      faceShapes.forEach((shape, i) => {
        const d = describeFace(shape);
        const info: FaceInfo = { name: `${part.id}/f${i}`, type: d.type, center: d.center, area: d.area, feature: part.id, component: part.id };
        if (d.type === 'plane') { info.normal = d.d; info.frame = planarFaceFrame(d); }
        if (d.type === 'cylinder' || d.type === 'cone' || d.type === 'sphere') { info.axis = { p: d.p, d: d.d }; info.radius = d.r; }
        faces.push(info);
      });
      const edgeShapes = subShapes(part.shape, 'edge');
      const edgeBase = edges.length;
      edgeShapes.forEach((shape, i) => {
        const d = describeEdge(shape);
        edges.push({
          name: `${part.id}/e${i}`, type: d.type, a: d.a, b: d.b, mid: d.mid, length: d.length, faces: [],
          dir: d.dir, center: d.center, axis: d.axis, radius: d.radius, component: part.id,
        });
      });
      const { tol, ang } = this.meshParams(part.shape, quality);
      const m = meshShape(part.shape, tol, ang);
      const vBase = positions.length / 3;
      positions.push(...m.positions);
      normals.push(...m.normals);
      for (const t of m.indices) indices.push(t + vBase);
      const faceOf = new Float32Array(m.positions.length / 3);
      const faceIndex = new ShapeIndex(faceShapes);
      const claimed = new Set<number>();
      for (let g = 0; g + 2 < m.faceGroups.length; g += 3) {
        const start = m.faceGroups[g], count = m.faceGroups[g + 1], hash = m.faceGroups[g + 2];
        const cands = faceIndex.findHash(hash);
        const fi = cands.find((c) => !claimed.has(c)) ?? cands[0] ?? 0;
        claimed.add(fi);
        for (let t = start; t < start + count; t++) faceOf[m.indices[t]] = faceBase + fi;
      }
      for (const v of faceOf) vertexFace.push(v);
      const em = meshEdgesOf(part.shape, tol, ang);
      const edgeIndex = new ShapeIndex(edgeShapes);
      const claimedE = new Set<number>();
      for (let g = 0; g + 2 < em.groups.length; g += 3) {
        const start = em.groups[g], count = em.groups[g + 1], hash = em.groups[g + 2];
        const cands = edgeIndex.findHash(hash);
        const ei = cands.find((c) => !claimedE.has(c)) ?? cands[0] ?? 0;
        claimedE.add(ei);
        for (let k = start; k < start + count; k++) {
          edgePositions.push(em.lines[k * 3], em.lines[k * 3 + 1], em.lines[k * 3 + 2]);
          edgeIds.push(edgeBase + ei);
        }
      }
      for (const p of subShapes(part.shape, 'vertex').map(vertexPoint)) vertices.push(p[0], p[1], p[2]);
    }
    const mesh: MeshData = {
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      indices: new Uint32Array(indices),
      vertexFace: new Float32Array(vertexFace),
      edgePositions: new Float32Array(edgePositions),
      edgeIds: new Float32Array(edgeIds),
      vertices: new Float32Array(vertices),
    };
    return { mesh, faces, edges };
  }

  private meshState(st: State, quality: number): { mesh: MeshData | null; faces: FaceInfo[]; edges: EdgeInfo[] } {
    const display = displayShape(st);
    if (!display) return { mesh: null, faces: [], edges: [] };
    const { tol, ang } = this.meshParams(display, quality);
    const m = meshShape(display, tol, ang);
    const faceIndex = new ShapeIndex(st.faces.map((f) => f.shape));
    const vertexFace = new Float32Array(m.positions.length / 3);
    const claimed = new Set<number>();
    for (let g = 0; g + 2 < m.faceGroups.length; g += 3) {
      const start = m.faceGroups[g], count = m.faceGroups[g + 1], hash = m.faceGroups[g + 2];
      const cands = faceIndex.findHash(hash);
      const fi = cands.find((c) => !claimed.has(c)) ?? cands[0] ?? 0;
      claimed.add(fi);
      for (let t = start; t < start + count; t++) vertexFace[m.indices[t]] = fi;
    }
    const edges = this.edgesOf(st);
    const edgeIndex = new ShapeIndex(edges.map((e) => e.shape));
    const em = meshEdgesOf(display, tol, ang);
    // Seam edges (a periodic face meeting itself) are not drawn.
    const periodic = new Set(['cylinder', 'cone', 'sphere', 'torus', 'revolution']);
    const isSeam = (ei: number) => {
      const e = edges[ei];
      return !!e && e.faces.length === 1 && periodic.has(st.faces[e.faces[0]]?.desc.type);
    };
    const keptLines: number[] = [];
    const keptIds: number[] = [];
    const claimedE = new Set<number>();
    for (let g = 0; g + 2 < em.groups.length; g += 3) {
      const start = em.groups[g], count = em.groups[g + 1], hash = em.groups[g + 2];
      const cands = edgeIndex.findHash(hash);
      const ei = cands.find((c) => !claimedE.has(c)) ?? cands[0] ?? 0;
      claimedE.add(ei);
      if (isSeam(ei)) continue;
      for (let k = start; k < start + count; k++) {
        keptLines.push(em.lines[k * 3], em.lines[k * 3 + 1], em.lines[k * 3 + 2]);
        keptIds.push(ei);
      }
    }
    const edgeLines = new Float32Array(keptLines);
    const edgeIds = new Float32Array(keptIds);
    const verts = subShapes(display, 'vertex').map(vertexPoint);
    const vertices = new Float32Array(verts.length * 3);
    verts.forEach((p, i) => vertices.set(p, i * 3));
    const faces: FaceInfo[] = st.faces.map((f) => {
      const d = f.desc;
      const info: FaceInfo = { name: f.name, type: d.type, center: d.center, area: d.area, feature: f.feature };
      if (d.type === 'plane') { info.normal = d.d; info.frame = planarFaceFrame(d); }
      if (d.type === 'cylinder' || d.type === 'sphere') { info.axis = { p: d.p, d: d.d }; info.radius = d.r; }
      return info;
    });
    const edgeInfos: EdgeInfo[] = edges.map((e) => ({
      name: e.name,
      type: e.desc.type,
      a: e.desc.a,
      b: e.desc.b,
      mid: e.desc.mid,
      length: e.desc.length,
      faces: e.faces,
      dir: e.desc.dir,
      center: e.desc.center,
      axis: e.desc.axis,
      radius: e.desc.radius,
    }));
    return {
      mesh: { positions: m.positions, normals: m.normals, indices: m.indices, vertexFace, edgePositions: edgeLines, edgeIds, vertices },
      faces,
      edges: edgeInfos,
    };
  }

  // ---- drawings ----

  /** Hidden-line removal projections of the current body. */
  project(views: ProjectionRequest[]): ProjectionResult[] {
    const body = displayShape(this.current);
    const flat = (p: string[] | string[][]) => (p as (string | string[])[]).flat();
    return views.map((v) => {
      if (!body) return { id: v.id, visible: [], hidden: [], bounds: null };
      // A section view removes the material in front of the cut plane, then
      // projects what is left and hatches the face the cut left behind.
      let shape = body;
      const cutSpec = v.cut;
      if (cutSpec) {
        const n = normalize(cutSpec.n);
        const b = bbox(body);
        if (b) {
          const size = Math.max(10, len(sub(b.max, b.min))) * 4;
          shape = cut(body, halfSpaceBox(cutSpec.p, n, size));
          // Fusion's Section depth: only a slab behind the cut plane stays.
          if (cutSpec.depthMode === 'distance' && cutSpec.depth != null) {
            const back = scale(n, cutSpec.depth);
            shape = cut(shape, halfSpaceBox(sub(cutSpec.p, back), scale(n, -1), size));
          }
        }
      }
      const u = normalize(v.x);
      const up = normalize(cross(v.dir, u));
      const breakSpecs = v.breaks?.length ? v.breaks : null;
      const verticalBreak = breakSpecs?.[0]?.orientation === 'vertical';
      const axis = verticalBreak ? up : u;
      const breakBands: { orientation: 'horizontal' | 'vertical'; start: number; end: number }[] = [];
      const pieces: { shape: Sh; shift: number }[] = [];
      const boundsSource = bbox(shape);
      if (breakSpecs && boundsSource) {
        let spanMin = Infinity, spanMax = -Infinity;
        for (const x of [boundsSource.min[0], boundsSource.max[0]])
          for (const y of [boundsSource.min[1], boundsSource.max[1]])
            for (const z of [boundsSource.min[2], boundsSource.max[2]]) {
              const q = x * axis[0] + y * axis[1] + z * axis[2];
              spanMin = Math.min(spanMin, q); spanMax = Math.max(spanMax, q);
            }
        const size = Math.max(10, len(sub(boundsSource.max, boundsSource.min))) * 4;
        // Kept bands and how far each one has to slide to close the removed
        // material up to the requested gap. Starts are relative to the view
        // centre; adding the centre's projection makes them absolute.
        const origin = v.breakOrigin ?? 0;
        const sorted = [...breakSpecs].map((b) => ({ ...b, start: b.start + origin, end: b.end + origin })).sort((a, b) => a.start - b.start);
        let cursor = spanMin, shift = 0;
        const bands: [number, number, number][] = [];
        for (const br of sorted) {
          const a = Math.max(spanMin, br.start), z = Math.min(spanMax, br.end);
          if (z <= cursor) continue;
          if (a > cursor) bands.push([cursor, a, shift]);
          const width = z - a;
          const gap = Math.min(br.gap, Math.max(0, width - 1e-4));
          if (verticalBreak) breakBands.push({ orientation: 'vertical', start: -a + shift - gap, end: -a + shift });
          else breakBands.push({ orientation: 'horizontal', start: a - shift, end: a - shift + gap });
          shift += width - gap;
          cursor = z;
        }
        if (cursor < spanMax) bands.push([cursor, spanMax, shift]);
        for (const [lo, hi, s] of bands) {
          let piece = shape;
          if (lo > spanMin + 1e-6) piece = cut(piece, halfSpaceBox(scale(axis, lo), scale(axis, -1), size));
          if (hi < spanMax - 1e-6) piece = cut(piece, halfSpaceBox(scale(axis, hi), axis, size));
          pieces.push({ shape: piece, shift: s });
        }
      } else {
        pieces.push({ shape, shift: 0 });
      }
      const visible: string[] = [];
      const hidden: string[] = [];
      const section: string[] = [];
      let bounds: [number, number, number, number] | null = null;
      const mergeBounds = (b: [number, number, number, number] | null) => {
        if (!b) return;
        bounds = bounds
          ? [Math.min(bounds[0], b[0]), Math.min(bounds[1], b[1]), Math.max(bounds[2], b[2]), Math.max(bounds[3], b[3])]
          : b;
      };
      type WireLike = { edges: { pointAt(t?: number): { x: number; y: number; z: number } }[]; delete(): void };
      type FaceLike = { clone(): { outerWire(): WireLike; innerWires(): WireLike[]; delete(): void } };
      for (const piece of pieces) {
        const cam = new R.ProjectionCamera(
          [axis[0] * piece.shift, axis[1] * piece.shift, axis[2] * piece.shift],
          v.dir,
          v.x,
        );
        try {
          const projection = R.drawProjection(piece.shape as unknown as R.AnyShape, cam);
          visible.push(...flat(projection.visible.toSVGPaths()));
          hidden.push(...flat(projection.hidden.toSVGPaths()));
          try {
            const b = projection.visible.boundingBox.bounds;
            // Drawing y is up; SVG paths are emitted with y down.
            mergeBounds([b[0][0], -b[1][1], b[1][0], -b[0][1]]);
          } catch {
            // A piece may collapse to nothing; its bounds are simply ignored.
          }
          if (cutSpec) {
            const n = normalize(cutSpec.n);
            const cutFaces = subShapes(piece.shape, 'face').filter((face) => {
              const d = describeFace(face);
              return d.type === 'plane' && dot(d.d, n) > 0.999 && Math.abs(dot(sub(d.center, cutSpec.p), n)) < 1e-4;
            });
            const shiftX = verticalBreak ? 0 : piece.shift;
            const shiftY = verticalBreak ? piece.shift : 0;
            const flat2 = (p: Vec3): [number, number] => [dot(p, u) - shiftX, -dot(p, up) + shiftY];
            for (const face of cutFaces) {
              // subShapes hands back replicad faces; outerWire()/innerWires()
              // consume the face they are called on, so each call gets a clone.
              const rf = face as unknown as FaceLike;
              const outer = rf.clone().outerWire();
              const inners = rf.clone().innerWires();
              for (const wire of [outer, ...inners]) {
                const pts: [number, number][] = [];
                for (const edge of wire.edges) {
                  const steps = 24;
                  for (let i = 0; i <= steps; i++) {
                    const q = edge.pointAt(i / steps);
                    pts.push(flat2([q.x, q.y, q.z]));
                  }
                }
                if (pts.length >= 3) {
                  section.push('M ' + pts.map((q, i) => `${i ? 'L ' : ''}${q[0].toFixed(4)} ${q[1].toFixed(4)}`).join(' ') + ' Z');
                }
                wire.delete();
              }
            }
          }
        } finally {
          cam.delete();
        }
      }
      if (cutSpec?.depthMode === 'cutOnly') {
        // Fusion's "Cut only" depth shows the section face and nothing behind it.
        visible.length = 0;
        hidden.length = 0;
        visible.push(...section);
        const nums = section.join(' ').match(/-?\d+(?:\.\d+)?/g);
        if (nums?.length && nums.length % 2 === 0) {
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (let i = 0; i < nums.length; i += 2) {
            const x = Number(nums[i]), y = Number(nums[i + 1]);
            minX = Math.min(minX, x); maxX = Math.max(maxX, x);
            minY = Math.min(minY, y); maxY = Math.max(maxY, y);
          }
          bounds = [minX, minY, maxX, maxY];
        } else {
          bounds = null;
        }
      }
      return { id: v.id, visible, hidden, section, breakBands, bounds };
    });
  }

  // ---- evaluation ----

  massProperties(): MassProperties | null {
    const body = displayShape(this.current);
    if (!body) return null;
    const oc = getOc();
    const props = new oc.GProp_GProps();
    const sprops = new oc.GProp_GProps();
    try {
      oc.BRepGProp.VolumeProperties(body.wrapped, props, true, false, false);
      oc.BRepGProp.SurfaceProperties(body.wrapped, sprops, true, false);
      const c = props.CentreOfMass();
      const center = xyz(c);
      c.delete();
      const moment = (d: Vec3) => {
        const gp = pnt(center), gd = gdir(d);
        const ax = new oc.gp_Ax1(gp, gd);
        const v = props.MomentOfInertia(ax);
        ax.delete(); gp.delete(); gd.delete();
        return v;
      };
      const ixx = moment([1, 0, 0]), iyy = moment([0, 1, 0]), izz = moment([0, 0, 1]);
      const s = Math.SQRT1_2;
      const ixy = moment([s, s, 0]) - (ixx + iyy) / 2;
      const iyz = moment([0, s, s]) - (iyy + izz) / 2;
      const ixz = moment([s, 0, s]) - (ixx + izz) / 2;
      const inertia = [ixx, ixy, ixz, ixy, iyy, iyz, ixz, iyz, izz];
      return { volume: props.Mass(), area: sprops.Mass(), center, inertia, principal: eigenSym3(inertia) };
    } finally {
      props.delete();
      sprops.delete();
    }
  }

  /** Volume, surface area and centroid of each placed assembly component. */
  componentMassProperties(): ComponentMass[] {
    const oc = getOc();
    const out: ComponentMass[] = [];
    for (const [id, shape] of this.assemblyShapes) {
      const props = new oc.GProp_GProps();
      const sprops = new oc.GProp_GProps();
      try {
        oc.BRepGProp.VolumeProperties(shape.wrapped, props, true, false, false);
        oc.BRepGProp.SurfaceProperties(shape.wrapped, sprops, true, false);
        const volume = props.Mass();
        if (Math.abs(volume) < 1e-9) continue;
        const c = props.CentreOfMass();
        const center = xyz(c);
        c.delete();
        const moment = (d: Vec3) => {
          const gp = pnt(center), gd = gdir(d);
          const ax = new oc.gp_Ax1(gp, gd);
          const v = props.MomentOfInertia(ax);
          ax.delete(); gp.delete(); gd.delete();
          return v;
        };
        const ixx = moment([1, 0, 0]), iyy = moment([0, 1, 0]), izz = moment([0, 0, 1]);
        const sq = Math.SQRT1_2;
        const ixy = moment([sq, sq, 0]) - (ixx + iyy) / 2;
        const iyz = moment([0, sq, sq]) - (iyy + izz) / 2;
        const ixz = moment([sq, 0, sq]) - (ixx + izz) / 2;
        out.push({
          id,
          volume: Math.abs(volume),
          area: sprops.Mass(),
          center,
          inertia: [ixx, ixy, ixz, ixy, iyy, iyz, ixz, iyz, izz],
        });
      } finally {
        props.delete();
        sprops.delete();
      }
    }
    return out;
  }

  /** Pairwise solid intersections between the visible assembly components. */
  checkInterference(): InterferenceHit[] {
    const entries = [...this.assemblyShapes.entries()];
    const hits: InterferenceHit[] = [];
    const eps = 1e-6;
    const boxes = entries.map(([, shape]) => (shape as unknown as { boundingBox: { bounds: [[number, number, number], [number, number, number]] } }).boundingBox.bounds);
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        // A bounding-box rejection first: exact booleans are expensive, and
        // parts that do not share a box cannot share material.
        const ba = boxes[i], bb = boxes[j];
        if (ba[1][0] <= bb[0][0] + eps || bb[1][0] <= ba[0][0] + eps
          || ba[1][1] <= bb[0][1] + eps || bb[1][1] <= ba[0][1] + eps
          || ba[1][2] <= bb[0][2] + eps || bb[1][2] <= ba[0][2] + eps) continue;
        const [a, shapeA] = entries[i];
        const [b, shapeB] = entries[j];
        let overlap: Sh | null = null;
        try {
          overlap = common(shapeA, shapeB);
          if (isEmpty(overlap)) continue;
          const volume = Math.abs(volumeOf(overlap));
          if (volume > 1e-6) hits.push({ a, b, volume });
        } finally {
          // Replicad shapes own native handles; the binding has no public delete
          // here, so the temporary intersection is released with the worker.
          void overlap;
        }
      }
    }
    return hits;
  }

  measure(a: MeasureTarget, b: MeasureTarget): MeasureResult {
    const oc = getOc();
    const shapeOf = (t: MeasureTarget): Sh => {
      if (t.kind === 'vertex') {
        const gp = pnt(t.p);
        const mv = new oc.BRepBuilderAPI_MakeVertex(gp);
        const v = wrap(mv.Vertex());
        mv.delete();
        gp.delete();
        return v;
      }
      if (t.kind === 'face') {
        const f = this.current.faces[t.index];
        if (!f) throw new FeatureError(tr('Face not found'));
        return f.shape;
      }
      const e = this.edgesOf(this.current)[t.index];
      if (!e) throw new FeatureError(tr('Edge not found'));
      return e.shape;
    };
    const s1 = shapeOf(a), s2 = shapeOf(b);
    // The bindings do not expose Extrema_ExtFlag, so the long constructor
    // cannot be called: load the shapes and run it explicitly.
    const ext = new oc.BRepExtrema_DistShapeShape();
    const progress = new oc.Message_ProgressRange();
    try {
      ext.LoadS1(s1.wrapped);
      ext.LoadS2(s2.wrapped);
      ext.Perform(progress);
      if (!ext.IsDone() || ext.NbSolution() < 1) throw new FeatureError(tr("Distance could not be computed"));
      const p1 = ext.PointOnShape1(1), p2 = ext.PointOnShape2(1);
      const out = { distance: ext.Value(), p1: xyz(p1), p2: xyz(p2) };
      p1.delete(); p2.delete();
      return out;
    } finally {
      ext.delete();
      progress.delete();
    }
  }

  exportStep(): Uint8Array {
    const body = displayShape(this.current);
    if (!body) throw new FeatureError(tr("There is no geometry to export"));
    const oc = getOc();
    const writer = new oc.STEPControl_Writer();
    oc.Interface_Static.SetIVal('write.step.schema', 5);
    oc.Interface_Static.SetCVal('write.step.unit', 'MM');
    const progress = new oc.Message_ProgressRange();
    try {
      writer.Transfer(body.wrapped, oc.STEPControl_StepModelType.STEPControl_AsIs, true, progress);
      const done = writer.Write('/export.step');
      if (done !== oc.IFSelect_ReturnStatus.IFSelect_RetDone) throw new FeatureError(tr('STEP export failed'));
      const data: Uint8Array = oc.FS.readFile('/export.step');
      oc.FS.unlink('/export.step');
      return data;
    } finally {
      writer.delete();
      progress.delete();
    }
  }

  exportBrep(): string {
    const body = displayShape(this.current);
    if (!body) throw new FeatureError(tr("There is no geometry to export"));
    return getOc().BRepToolsWrapper.Write(body.wrapped);
  }

  /** Binary STL of the current body. */
  exportStl(quality: number): Uint8Array {
    const body = displayShape(this.current);
    if (!body) throw new FeatureError(tr("There is no geometry to export"));
    const { tol, ang } = this.meshParams(body, Math.max(1, quality));
    const m = meshShape(body, tol * 0.5, ang * 0.5);
    const tris = m.indices.length / 3;
    const buf = new ArrayBuffer(84 + tris * 50);
    const dv = new DataView(buf);
    const header = 'Parametric binary STL';
    for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
    dv.setUint32(80, tris, true);
    let o = 84;
    const P = m.positions;
    for (let t = 0; t < tris; t++) {
      const i0 = m.indices[t * 3] * 3, i1 = m.indices[t * 3 + 1] * 3, i2 = m.indices[t * 3 + 2] * 3;
      const ux = P[i1] - P[i0], uy = P[i1 + 1] - P[i0 + 1], uz = P[i1 + 2] - P[i0 + 2];
      const vx = P[i2] - P[i0], vy = P[i2 + 1] - P[i0 + 1], vz = P[i2 + 2] - P[i0 + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      dv.setFloat32(o, nx, true); dv.setFloat32(o + 4, ny, true); dv.setFloat32(o + 8, nz, true);
      o += 12;
      for (const i of [i0, i1, i2]) {
        dv.setFloat32(o, P[i], true); dv.setFloat32(o + 4, P[i + 1], true); dv.setFloat32(o + 8, P[i + 2], true);
        o += 12;
      }
      dv.setUint16(o, 0, true);
      o += 2;
    }
    return new Uint8Array(buf);
  }

  /** Current body volume (used by tests). */
  get hasBody(): boolean {
    return !!this.current.body;
  }

  faceCount(): number {
    return this.current.faces.length;
  }

  faceNames(): string[] {
    return this.current.faces.map((f) => f.name);
  }

  edgeNames(): string[] {
    return this.edgesOf(this.current).map((e) => e.name);
  }

  /** Hash of the body's topology (for tests). */
  topologyHash(): number {
    return this.current.body ? hashOf(this.current.body.wrapped) : 0;
  }
}

/**
 * Recently read STEP files by content. Checking an import reads the file,
 * and the build that follows reuses that shape instead of reading it again
 * (seconds for a large file).
 */
const stepCache = new Map<string, Sh>();

async function readStepCached(text: string): Promise<Sh> {
  const key = `${hashString(text)}:${text.length}`;
  let shape = stepCache.get(key);
  if (shape) stepCache.delete(key);
  else shape = await readStep(text);
  stepCache.set(key, shape);
  while (stepCache.size > 3) stepCache.delete(stepCache.keys().next().value!);
  return shape;
}

/** Null when the STEP text reads into geometry, else a readable error. */
export async function checkStep(text: string): Promise<string | null> {
  try {
    await readStepCached(text);
    return null;
  } catch (e) {
    return errorText(e);
  }
}

async function readStep(text: string): Promise<Sh> {
  const oc = getOc();
  const name = `/import-${Date.now()}.step`;
  oc.FS.writeFile(name, text);
  const reader = new oc.STEPControl_Reader();
  const progress = new oc.Message_ProgressRange();
  try {
    if (reader.ReadFile(name) !== oc.IFSelect_ReturnStatus.IFSelect_RetDone) throw new FeatureError(tr("The STEP file could not be read"));
    reader.TransferRoots(progress);
    const shape = wrap(reader.OneShape());
    if (isEmpty(shape)) throw new FeatureError(tr("The STEP file contains no geometry"));
    return shape;
  } finally {
    reader.delete();
    progress.delete();
    try { oc.FS.unlink(name); } catch { /* already removed */ }
  }
}

/** A WebAssembly trap or abort: the OpenCascade module can no longer be used. */
export function isFatal(e: unknown): boolean {
  return typeof WebAssembly !== 'undefined' && e instanceof WebAssembly.RuntimeError;
}

export function errorText(e: unknown): string {
  if (e instanceof FeatureError) return e.message;
  if (e instanceof Error) return e.message || tr("The feature could not be built");
  if (typeof e === 'string' && e) return e;
  // OpenCascade exceptions surface as numbers or WebAssembly.Exception objects.
  return tr("The geometry kernel could not build this feature");
}

/**
 * Orders path pieces end to end (sketch entities come in drawing order,
 * and a wire is assembled edge by edge, so a piece drawn out of order was
 * silently left out of the path).
 */
function chainPieces<T extends { a?: Vec2; b?: Vec2 }>(pieces: T[]): T[] {
  if (pieces.length < 2) return pieces;
  if (pieces.some((p) => !p.a || !p.b)) throw new FeatureError(tr("A closed path must be a single curve"));
  let size = 0;
  for (const p of pieces) size = Math.max(size, Math.abs(p.a![0]), Math.abs(p.a![1]), Math.abs(p.b![0]), Math.abs(p.b![1]));
  const tol = 1e-6 * (1 + size);
  const same = (p: Vec2, q: Vec2) => Math.hypot(p[0] - q[0], p[1] - q[1]) < tol;
  const rest = pieces.slice(1);
  const chain = [pieces[0]];
  let head = pieces[0].a!, tail = pieces[0].b!;
  while (rest.length) {
    const i = rest.findIndex((p) => same(p.a!, tail) || same(p.b!, tail) || same(p.a!, head) || same(p.b!, head));
    if (i < 0) throw new FeatureError(tr("The path must be one connected chain of curves"));
    const [p] = rest.splice(i, 1);
    if (same(p.a!, tail)) { chain.push(p); tail = p.b!; }
    else if (same(p.b!, tail)) { chain.push(p); tail = p.a!; }
    else if (same(p.a!, head)) { chain.unshift(p); head = p.b!; }
    else { chain.unshift(p); head = p.a!; }
  }
  return chain;
}

/**
 * Why a shell failed. A wall as thick as a fillet's radius (or any round
 * face's) collapses that face when it is offset, which OpenCascade cannot do.
 */
function shellError(st: State, t: number): FeatureError {
  const round = st.faces.some((f) => (f.desc.type === 'cylinder' || f.desc.type === 'sphere') && f.desc.r <= t * (1 + 1e-9));
  return new FeatureError(round
    ? tr("The shell could not be created. Make it thinner than the radius of the fillets and rounded faces.")
    : tr("The shell could not be created. Try a smaller thickness."));
}

/** Surface types that sameSurface compares exactly. */
const EXACT_SURFACES = new Set(['plane', 'cylinder', 'sphere']);

/** Features whose tool body patterns and mirrors can copy. */
const SEED_TYPES = new Set<Feature['type']>(['extrude', 'revolve', 'hole', 'loft', 'sweep', 'import', 'linearPattern', 'circularPattern', 'mirror']);

const sweepFailed = () => tr("The sweep could not be created. The profile should start at the path and be roughly perpendicular to it.");

/** True when a generated solid has no volume to speak of. */
function flat(tool: Sh): boolean {
  const b = bbox(tool);
  const size = b ? dist(b.min, b.max) : 0;
  return !(Math.abs(volumeOf(tool)) > size ** 3 * 1e-9);
}

/** True when an operation on a solid left no material (empty, flat or inside-out). */
function degenerate(body: Sh, before: Sh): boolean {
  if (isEmpty(body)) return true;
  // Bodies without volume (imported surfaces) cannot be checked this way.
  const v0 = Math.abs(volumeOf(before));
  return v0 > 0 && !(volumeOf(body) > v0 * 1e-6);
}

/** Rotates a point about an axis through p with unit direction d. */
function rotatePoint(q: Vec3, p: Vec3, d: Vec3, angle: number): Vec3 {
  if (!angle) return q;
  const v = sub(q, p);
  const c = Math.cos(angle), s = Math.sin(angle), k = dot(d, v);
  const x: Vec3 = [d[1] * v[2] - d[2] * v[1], d[2] * v[0] - d[0] * v[2], d[0] * v[1] - d[1] * v[0]];
  return add(p, add(add(scale(v, c), scale(x, s)), scale(d, k * (1 - c))));
}

/** Distance from a point to a profile segment. */
function seg2Dist(p: Vec2, s: Seg2): number {
  if (s.k === 'line') return segDist(p, s.a, s.b);
  if (s.k === 'circle') return Math.abs(Math.hypot(p[0] - s.c[0], p[1] - s.c[1]) - s.r);
  if (s.k === 'arc') {
    // On the arc's sweep: distance to its circle; otherwise to an end.
    const ang = (q: Vec2) => Math.atan2(q[1] - s.c[1], q[0] - s.c[0]);
    const turn = (from: number, to: number) => { let d = (s.ccw ? to - from : from - to) % (2 * Math.PI); if (d < 0) d += 2 * Math.PI; return d; };
    if (turn(ang(s.a), ang(p)) <= turn(ang(s.a), ang(s.b))) return Math.abs(Math.hypot(p[0] - s.c[0], p[1] - s.c[1]) - s.r);
    return Math.min(Math.hypot(p[0] - s.a[0], p[1] - s.a[1]), Math.hypot(p[0] - s.b[0], p[1] - s.b[1]));
  }
  const poly = segPolyline(s);
  let d = Infinity;
  for (let i = 0; i + 1 < poly.length; i++) d = Math.min(d, segDist(p, poly[i], poly[i + 1]));
  return d;
}

/**
 * Radius of the largest circle inside a loop (and outside its holes): how
 * far the profile can be inset before it vanishes. A grid search refined by
 * pattern search; it can only come out slightly small.
 */
function inradius(outer: Seg2[], holes: Seg2[][]): number {
  const outerPoly = outer.flatMap(segPolyline);
  const holePolys = holes.map((h) => h.flatMap(segPolyline));
  const segs = [...outer, ...holes.flat()];
  const inside = (p: Vec2) => pointInPoly(p, outerPoly) && !holePolys.some((h) => pointInPoly(p, h));
  const room = (p: Vec2) => (inside(p) ? Math.min(...segs.map((s) => seg2Dist(p, s))) : -1);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of outerPoly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const n = 32;
  let best: Vec2 = [(x0 + x1) / 2, (y0 + y1) / 2], bestR = room(best);
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) {
      const p: Vec2 = [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * j) / n];
      const r = room(p);
      if (r > bestR) { best = p; bestR = r; }
    }
  }
  const size = Math.max(x1 - x0, y1 - y0);
  for (let step = size / n; step > size * 1e-9;) {
    let moved = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const p: Vec2 = [best[0] + dx * step, best[1] + dy * step];
      const r = room(p);
      if (r > bestR) { best = p; bestR = r; moved = true; }
    }
    if (!moved) step /= 2;
  }
  return Math.max(0, bestR);
}

function segDist(p: Vec2, a: Vec2, b: Vec2): number {
  const abx = b[0] - a[0], aby = b[1] - a[1];
  const l2 = abx * abx + aby * aby;
  let t = l2 ? ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - a[0] - abx * t, p[1] - a[1] - aby * t);
}

function nearestName(list: { m: Vec3; name: string }[], p: Vec3): string {
  let best = list[0]?.name ?? 'x', bd = Infinity;
  for (const e of list) {
    const d = dist(e.m, p);
    if (d < bd) { bd = d; best = e.name; }
  }
  return best;
}

function cmpVec(a: Vec3, b: Vec3): number {
  for (let i = 0; i < 3; i++) {
    const d = Math.round(a[i] * 1e6) - Math.round(b[i] * 1e6);
    if (d) return d;
  }
  return 0;
}

/** Eigen decomposition of a symmetric 3x3 matrix (Jacobi rotations). */

