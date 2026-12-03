import type { Vec3 } from '../math/vec';

/** One solid body taking part in an assembly-level mass roll-up. */
export interface MassBody {
  volume: number;
  /** kg/m³. */
  density: number;
  /** Geometric centroid, assembly coordinates in mm. */
  center: Vec3;
  /** Inertia about the centroid at unit density, row-major 3x3, mm^5. */
  inertia: number[];
}

export interface ComposedMass {
  volume: number;
  massKg: number;
  center: Vec3;
  /** Inertia about the composed centre of mass, row-major 3x3, kg·mm². */
  inertia: number[];
}

/** Combine bodies of different densities, shifting each tensor to the common centroid. */
export function composeMass(bodies: MassBody[]): ComposedMass {
  const volume = bodies.reduce((sum, b) => sum + b.volume, 0);
  const weightedVolume = bodies.reduce((sum, b) => sum + b.volume * b.density, 0);
  const massKg = weightedVolume * 1e-9;
  const center: Vec3 = weightedVolume > 0
    ? bodies.reduce<Vec3>((sum, b) => [
      sum[0] + b.center[0] * b.volume * b.density,
      sum[1] + b.center[1] * b.volume * b.density,
      sum[2] + b.center[2] * b.volume * b.density,
    ], [0, 0, 0]).map((v) => v / weightedVolume) as Vec3
    : volume > 0
      ? bodies.reduce<Vec3>((sum, b) => [
        sum[0] + b.center[0] * b.volume,
        sum[1] + b.center[1] * b.volume,
        sum[2] + b.center[2] * b.volume,
      ], [0, 0, 0]).map((v) => v / volume) as Vec3
      : [0, 0, 0];
  const inertia = new Array<number>(9).fill(0);
  for (const b of bodies) {
    const m = b.volume * 1e-9 * b.density;
    const scale = b.density * 1e-9;
    const d: Vec3 = [b.center[0] - center[0], b.center[1] - center[1], b.center[2] - center[2]];
    const d2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        inertia[r * 3 + c] += scale * (b.inertia[r * 3 + c] ?? 0);
        inertia[r * 3 + c] += r === c ? m * (d2 - d[r] * d[r]) : -m * d[r] * d[c];
      }
    }
  }
  return { volume, massKg, center, inertia };
}
