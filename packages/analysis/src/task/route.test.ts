import { destination } from '@linogics/updraft-analysis/domain/geo';
import { describe, expect, it } from 'vitest';

import { DEFAULT_TASK, type TaskPoint } from './model.ts';
import { goalLine, optimiseTaskRoute } from './route.ts';

const A = { lat: 47, lon: 8 };
const at = (bearing: number, m: number, radius?: number): TaskPoint => ({
  ...destination(A, bearing, m),
  ...(radius && { radius })
});
const line = { ...DEFAULT_TASK, goal: { type: 'line' as const, deadline: null } };

describe('optimiseTaskRoute', () => {
  it('stops at the edge of a goal cylinder', () => {
    const r = optimiseTaskRoute([{ ...A, radius: 100 }, at(90, 10_000, 1000)], DEFAULT_TASK);
    expect(r.distance).toBeCloseTo(9000, -1);
    expect(r.path).toHaveLength(2);
  });

  it('cuts through collinear cylinders', () => {
    const r = optimiseTaskRoute([A, at(90, 5000, 500), at(90, 10_000, 500)], DEFAULT_TASK);
    expect(r.distance).toBeCloseTo(9500, -1);
  });

  it('cuts the corner of a turn', () => {
    const pts = [A, at(90, 10_000, 2000), at(0, 10_000, 100)];
    const centres = 10_000 + Math.hypot(10_000, 10_000);
    const r = optimiseTaskRoute(pts, DEFAULT_TASK);
    expect(r.distance).toBeLessThan(centres - 2000);
    expect(r.distance).toBeGreaterThan(centres - 2100 - 2000);
  });

  it('touches the middle of a goal line', () => {
    const r = optimiseTaskRoute([A, at(90, 10_000, 1000)], line);
    expect(r.distance).toBeCloseTo(10_000, -1);
    const g = goalLine([A, at(90, 10_000, 1000)], line)!;
    expect(g).toHaveLength(2);
  });

  it('does not add length when the leg crosses a cylinder', () => {
    const r = optimiseTaskRoute([A, at(90, 5000, 6000), at(90, 10_000, 100)], DEFAULT_TASK);
    expect(r.distance).toBeCloseTo(9900, -1);
  });

  it('is stable when run again on its own path', () => {
    const pts = [A, at(60, 8000, 1500), at(10, 12_000, 800), at(300, 5000, 400)];
    const first = optimiseTaskRoute(pts, DEFAULT_TASK);
    const again = optimiseTaskRoute(pts, DEFAULT_TASK);
    expect(again.distance).toBe(first.distance);
    expect(first.distance).toBeGreaterThan(0);
  });

  it('has no line for a cylinder goal', () => {
    expect(goalLine([A, at(90, 1000)], DEFAULT_TASK)).toBeNull();
  });
});
