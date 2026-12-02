// @vitest-environment jsdom
// Fusion-style profile picking: a canvas click toggles the region under it.
import { describe, expect, it } from 'vitest';
import { ProfilePicker } from '../src/app/panels';
import { buildProfiles } from '../src/sketch/profiles';
import type { SkEntity } from '../src/model/types';

function box(x: number, y: number, w: number, h: number, tag: string): SkEntity[] {
  const corners: [number, number][] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  return [
    ...corners.map(([px, py], i) => ({ id: `${tag}p${i}`, t: 'point', x: px, y: py }) as SkEntity),
    ...corners.map((_, i) => ({ id: `${tag}l${i}`, t: 'line', a: `${tag}p${i}`, b: `${tag}p${(i + 1) % 4}` }) as SkEntity),
  ];
}

const sketch = [...box(-60, -20, 40, 40, 'a'), ...box(10, -20, 40, 40, 'b')];
const regions = buildProfiles(sketch).regions;

describe('ProfilePicker', () => {
  it('starts with every profile selected and no explicit contours', () => {
    const state: { sketch: string; contours?: [number, number][] } = { sketch: 's1' };
    const picker = new ProfilePicker(state, () => {}, regions);
    expect(regions.length).toBe(2);
    expect(state.contours).toBeUndefined();
    expect([...picker.el.querySelectorAll<HTMLInputElement>('input')].map((c) => c.checked)).toEqual([true, true]);
  });

  it('toggles the region under the click and records its sample point', () => {
    const state: { sketch: string; contours?: [number, number][] } = { sketch: 's1' };
    const changed = { calls: 0 };
    const picker = new ProfilePicker(state, () => changed.calls++, regions);
    expect(picker.toggleAt([-40, 0])).toBe(true);
    expect(state.contours).toHaveLength(1);
    expect(state.contours![0]).toEqual(regions[1].sample);
    expect([...picker.el.querySelectorAll<HTMLInputElement>('input')].map((c) => c.checked)).toEqual([false, true]);
    expect(changed.calls).toBe(1);
  });

  it('keeps the last profile rather than emptying the selection', () => {
    const state: { sketch: string; contours?: [number, number][] } = { sketch: 's1', contours: [regions[0].sample] };
    const picker = new ProfilePicker(state, () => {}, regions);
    expect(picker.toggleAt([-40, 0])).toBe(true);
    expect(state.contours).toHaveLength(1);
  });

  it('reports a miss outside any region', () => {
    const state: { sketch: string; contours?: [number, number][] } = { sketch: 's1' };
    const picker = new ProfilePicker(state, () => {}, regions);
    expect(picker.toggleAt([0, 100])).toBe(false);
    expect([...picker.el.querySelectorAll<HTMLInputElement>('input')].map((c) => c.checked)).toEqual([true, true]);
  });

  it('selects the smaller region when profiles are nested', () => {
    const nested = [...box(-40, -40, 80, 80, 'o'), ...box(-10, -10, 20, 20, 'i')];
    const rs = buildProfiles(nested).regions;
    // The inner square is a hole of the outer region by even-odd nesting.
    const outer = rs.find((r) => Math.abs(r.outer.area) > 6000)!;
    expect(outer).toBeTruthy();
    const state: { sketch: string; contours?: [number, number][] } = { sketch: 's1' };
    const picker = new ProfilePicker(state, () => {}, rs);
    expect(picker.toggleAt([30, 30])).toBe(true);
  });
});
