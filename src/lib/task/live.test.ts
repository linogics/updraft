import { destination, type LatLon } from '@linogics/updraft-analysis/domain/geo';
import type { Fix } from '@linogics/updraft-analysis/domain/model';
import type { TaskMeta, TaskPoint } from '@linogics/updraft-analysis/task/model';
import { optimiseTaskRoute } from '@linogics/updraft-analysis/task/route';
import { newScan, scoreTaskFlight } from '@linogics/updraft-analysis/task/scoring';
import { describe, expect, it } from 'vitest';

import { type LiveMemo, liveRanking, type LiveStanding, liveStanding } from './live';

const DAY = Date.UTC(2026, 6, 15);
const T0 = DAY + 10 * 3600_000;
const ORIGIN: LatLon = { lat: 47.5, lon: 11.1 };
const at = (x: number): LatLon => destination(ORIGIN, 90, x);

/** East at 10 m/s from the origin, 1 Hz, for `secs` seconds. */
const east = (secs: number): Fix[] =>
  Array.from({ length: secs + 1 }, (_, s) => ({ t: T0 + s * 1000, ...at(s * 10), alt: 1500 }));

const POINTS: TaskPoint[] = [
  { ...at(0), type: 'takeoff', radius: 400 },
  { ...at(0), type: 'sss', radius: 1000 },
  { ...at(5000), radius: 400 },
  { ...at(8000), type: 'ess', radius: 400 },
  { ...at(9000), radius: 400 }
];
const TASK: TaskMeta = {
  sss: { type: 'elapsed', direction: 'exit', gates: [] },
  goal: { type: 'cylinder', deadline: null }
};
const route = optimiseTaskRoute(POINTS, TASK);

function setup(secs: number) {
  const fixes = east(secs);
  const result = scoreTaskFlight(fixes, POINTS, TASK);
  const memo: LiveMemo = { at: -2, fromFix: -1, scan: newScan(0) };

  return { fixes, result, stand: (s: number) => liveStanding(fixes, result, route, POINTS, T0 + s * 1000, memo) };
}

describe('liveStanding', () => {
  it('is before takeoff ahead of the first fix', () => {
    const { stand } = setup(1000);
    expect(stand(-5).status).toBe('before-takeoff');
  });

  it('is not started inside the start cylinder, with the way to the start edge', () => {
    const { stand } = setup(1000);
    const s = stand(20);
    expect(s.status).toBe('not-started');
    expect(s.nextPoint).toBe(1);
    expect(s.progress).toBe(0);
    expect(s.toGoal).toBeGreaterThan(8000);
  });

  it('races towards the next turnpoint after the start', () => {
    const { stand } = setup(1000);
    const s = stand(300);
    expect(s.status).toBe('racing');
    expect(s.nextPoint).toBe(2);
    // 3000 m flown, the cylinder edge is 5000 - 400 - 3000 away.
    expect(s.toNext).toBeGreaterThan(1500);
    expect(s.toNext).toBeLessThan(1700);
    expect(s.progress).toBeGreaterThan(2500);
  });

  it('freezes the speed time at the ESS and ends in goal', () => {
    const { stand, result } = setup(1000);
    const ess = stand(850);
    expect(ess.status).toBe('ess');
    expect(ess.speedTime).toBe(result.speedTime);

    const goal = stand(950);
    expect(goal.status).toBe('goal');
    expect(goal.toGoal).toBe(0);
    expect(goal.progress).toBe(route.distance);
  });

  it('lands with the distance of the result when the goal is missed', () => {
    const { stand, result } = setup(600);
    const s = stand(700);
    expect(s.status).toBe('landed');
    expect(s.progress).toBeCloseTo(result.distance, 6);
  });

  it('never loses progress while time moves forward and matches a fresh scan', () => {
    const { fixes, result, stand } = setup(1000);
    let prev = 0;
    for (let s = 0; s <= 1000; s += 7) {
      const p = stand(s).progress;
      expect(p).toBeGreaterThanOrEqual(prev);
      expect(p).toBeCloseTo(liveStanding(fixes, result, route, POINTS, T0 + s * 1000).progress, 6);
      prev = p;
    }
  });

  it('recovers when time is moved back', () => {
    const { stand } = setup(1000);
    const early = stand(300).progress;
    stand(600);
    expect(stand(300).progress).toBeCloseTo(early, 6);
  });
});

describe('liveRanking', () => {
  const st = (o: Partial<LiveStanding>): LiveStanding => ({
    status: 'racing',
    nextPoint: 2,
    toNext: 0,
    toGoal: 0,
    progress: 0,
    speedTime: null,
    essTime: null,
    goalTime: null,
    ...o
  });

  it('puts goal, then ESS, then distance, then pilots who did not start', () => {
    const late = st({ status: 'goal', goalTime: 20 });
    const early = st({ status: 'goal', goalTime: 10 });
    const ess = st({ status: 'ess', essTime: 5, progress: 8000 });
    const far = st({ progress: 6000 });
    const near = st({ progress: 3000 });
    const none = st({ status: 'not-started' });
    const before = st({ status: 'before-takeoff' });
    expect(liveRanking([none, near, late, far, before, ess, early])).toEqual([
      early,
      late,
      ess,
      far,
      near,
      none,
      before
    ]);
  });
});

it('stands a pilot on a task with the takeoff last', () => {
  const points: TaskPoint[] = [
    { ...at(0), radius: 400 },
    { ...at(9000), type: 'takeoff', radius: 400 }
  ];
  const task: TaskMeta = { sss: null, goal: TASK.goal };
  const fixes = east(1000);
  const result = scoreTaskFlight(fixes, points, task);
  const s = liveStanding(fixes, result, optimiseTaskRoute(points, task), points, T0 + 950_000);

  expect(s.status).toBe('goal');
});
