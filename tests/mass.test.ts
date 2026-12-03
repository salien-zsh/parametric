import { describe, expect, it } from 'vitest';
import { composeMass } from '../src/model/mass';
import { eigenSym3 } from '../src/model/tensor';

const cube = (density: number, center: [number, number, number]) => ({
  volume: 1000,
  density,
  center,
  inertia: [16666.6666667, 0, 0, 0, 16666.6666667, 0, 0, 0, 16666.6666667],
});

describe('assembly mass composition', () => {
  it('moves component tensors to the density-weighted centroid', () => {
    const composed = composeMass([cube(2000, [5, 5, 5]), cube(1000, [25, 5, 5])]);
    expect(composed.volume).toBe(2000);
    expect(composed.massKg).toBeCloseTo(0.003, 12);
    expect(composed.center[0]).toBeCloseTo(35 / 3, 9);
    expect(composed.center[1]).toBeCloseTo(5, 9);
    expect(composed.center[2]).toBeCloseTo(5, 9);
    expect(composed.inertia[0]).toBeCloseTo(0.05, 9);
    expect(composed.inertia[4]).toBeCloseTo(0.316666667, 8);
    expect(composed.inertia[8]).toBeCloseTo(0.316666667, 8);
    expect(composed.inertia[1]).toBeCloseTo(0, 12);
    expect(composed.inertia[5]).toBeCloseTo(0, 12);
  });

  it('returns principal moments of the composed tensor', () => {
    const composed = composeMass([cube(2000, [5, 5, 5]), cube(1000, [25, 5, 5])]);
    const principal = eigenSym3(composed.inertia).moments;
    expect(principal[0]).toBeCloseTo(0.05, 9);
    expect(principal[1]).toBeCloseTo(0.316666667, 8);
    expect(principal[2]).toBeCloseTo(0.316666667, 8);
  });
});
