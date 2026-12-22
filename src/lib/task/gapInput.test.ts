import { destination, distance, type LatLon } from '@linogics/updraft-analysis/domain/geo';
import type { Fix } from '@linogics/updraft-analysis/domain/model';
import type { TaskMeta, TaskPoint } from '@linogics/updraft-analysis/task/model';
import { optimiseTaskRoute } from '@linogics/updraft-analysis/task/route';
import { scoreTaskFlight } from '@linogics/updraft-analysis/task/scoring';
import { describe, expect, it } from 'vitest';

import { gapPilot, gapTask, leadSteps, speedDistance } from './gapInput';

const T0 = Date.UTC(2026, 6, 15, 10);
const ORIGIN: LatLon = { lat: 47.5, lon: 11.1 };
const at = (x: number): LatLon => destination(ORIGIN, 90, x);

// Start cylinder at the origin, end of speed section 5 km east and goal 9 km east.
const POINTS: TaskPoint[] = [
  { ...at(0), type: 'takeoff', radius: 400 },
  { ...at(0), type: 'sss', radius: 1000 },
  { ...at(5000), type: 'ess', radius: 400 },
  { ...at(9000), radius: 400 }
];
const TASK: TaskMeta = {
  sss: { type: 'race', direction: 'exit', gates: ['10:00:00'] },
  goal: { type: 'cylinder', deadline: null }
};
const route = optimiseTaskRoute(POINTS, TASK);
/** East at `speed` m/s for `km` kilometres, one fix per second. */
const fly = (km: number, speed = 10): Fix[] =>
  Array.from({ length: (km * 1000) / speed + 1 }, (_, i) => ({ t: T0 + i * 1000, ...at(i * speed), alt: 1500 }));
const score = (fixes: Fix[]) => scoreTaskFlight(fixes, POINTS, TASK, T0);

describe('speedDistance', () => {
  it('runs from the start touch point to the end of speed section touch point', () => {
    expect(speedDistance(route, POINTS)).toBeCloseTo(distance(route.path[1], route.path[2]), 6);
    expect(speedDistance(route, POINTS)).toBeGreaterThan(3000);
  });

  it('is 0 without a start or without an end of speed section', () => {
    expect(
      speedDistance(
        route,
        POINTS.map((p) => ({ ...p, type: p.type === 'sss' ? undefined : p.type }))
      )
    ).toBe(0);
    expect(
      speedDistance(
        route,
        POINTS.map((p) => ({ ...p, type: p.type === 'ess' ? undefined : p.type }))
      )
    ).toBe(0);
  });
});

describe('leadSteps', () => {
  it('only goes down, from the start to zero at the end of speed section', () => {
    const fixes = fly(9);
    const steps = leadSteps(fixes, score(fixes), route, POINTS, null);
    expect(steps.length).toBeGreaterThan(10);
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i].togo).toBeLessThan(steps[i - 1].togo);
      expect(steps[i].t).toBeGreaterThanOrEqual(steps[i - 1].t);
    }

    expect(steps[0].togo).toBeLessThanOrEqual(speedDistance(route, POINTS));
    expect(steps.at(-1)).toEqual({ t: score(fixes).essTime, togo: 0 });
  });

  it('samples every 10 s and stops where the track ends', () => {
    const fixes = fly(2);
    const steps = leadSteps(fixes, score(fixes), route, POINTS, null);
    expect(steps.every((s, i) => i === 0 || s.t - steps[i - 1].t >= 10_000)).toBe(true);
    expect(steps.at(-1)!.togo).toBeGreaterThan(0);
  });

  it('is empty for a pilot who did not start', () => {
    const away = fly(2).map((f) => ({ ...f, ...destination(ORIGIN, 270, 20_000) }));
    expect(leadSteps(away, score(away), route, POINTS, null)).toEqual([]);
  });
});

describe('gapPilot and gapTask', () => {
  it('ends a pilot who reached the end of speed section there and others at the last fix', () => {
    const far = fly(9);
    const short = fly(2);
    expect(gapPilot('a', far, score(far), route, POINTS, TASK).endTime).toBe(score(far).essTime);
    expect(gapPilot('b', short, score(short), route, POINTS, TASK).endTime).toBe(short.at(-1)!.t);
  });

  it('takes the first gate as the first start of a race', () => {
    const fixes = fly(9);
    const t = gapTask(route, POINTS, TASK, [score(fixes)], T0);
    expect(t.firstStart).toBe(T0);
    expect(t.speedDistance).toBe(speedDistance(route, POINTS));
    expect(t.distance).toBe(route.distance);
  });

  it('takes the earliest start of the pilots without gates', () => {
    const fixes = fly(9);
    const t = gapTask(
      route,
      POINTS,
      { ...TASK, sss: { type: 'elapsed', direction: 'exit', gates: [] } },
      [score(fixes)],
      T0
    );
    expect(t.firstStart).toBe(score(fixes).startTime);
  });
});
