import { destination, type LatLon } from '@linogics/updraft-analysis/domain/geo';
import type { Fix } from '@linogics/updraft-analysis/domain/model';
import { describe, expect, it } from 'vitest';

import type { TaskMeta, TaskPoint } from './model.ts';
import { optimiseTaskRoute } from './route.ts';
import { scoreTaskFlight } from './scoring.ts';

const DAY = Date.UTC(2026, 6, 15);
const T0 = DAY + 10 * 3600_000;
const ORIGIN: LatLon = { lat: 47.5, lon: 11.1 };

/** Point `x` metres east and `y` metres north of the origin. */
const at = (x: number, y = 0): LatLon => destination(destination(ORIGIN, 90, x), 0, y);
const clock = (h: number, m: number, s = 0) =>
  `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;

/** Track through waypoints `[seconds, x, y]`, one fix per `dt` seconds. */
function fly(way: [number, number, number?][], dt = 1): Fix[] {
  const out: Fix[] = [];
  for (let i = 1; i < way.length; i++) {
    const [s0, x0, y0 = 0] = way[i - 1];
    const [s1, x1, y1 = 0] = way[i];
    for (let s = s0; s < s1 || (i === way.length - 1 && s === s1); s += dt) {
      const f = (s - s0) / (s1 - s0);
      out.push({ t: T0 + s * 1000, ...at(x0 + f * (x1 - x0), y0 + f * (y1 - y0)), alt: 1500 });
    }
  }

  return out;
}

/** Launch and SSS at the origin, turnpoint 5 km and goal 9 km east. */
const POINTS: TaskPoint[] = [
  { ...at(0), type: 'takeoff', radius: 400 },
  { ...at(0), type: 'sss', radius: 1000 },
  { ...at(5000), radius: 400 },
  { ...at(9000), radius: 400 }
];
const task = (over: Partial<TaskMeta> = {}, sss: Partial<NonNullable<TaskMeta['sss']>> = {}): TaskMeta => ({
  sss: { type: 'elapsed', direction: 'exit', gates: [], ...sss },
  goal: { type: 'cylinder', deadline: null },
  ...over
});
/** East at 10 m/s, goal after 860 s. */
const EAST: [number, number][] = [
  [0, 0],
  [1000, 10_000]
];
const score = (way: [number, number, number?][], t: TaskMeta, pts = POINTS, dt = 1) =>
  scoreTaskFlight(fly(way, dt), pts, t);
const sec = (ms: number | null) => (ms === null ? null : (ms - T0) / 1000);

describe('start', () => {
  it('takes the crossing time of an exit start, with no gates', () => {
    const r = score(EAST, task());
    expect(r.started).toBe(true);
    expect(r.gate).toBeNull();
    expect(sec(r.startTime)).toBeCloseTo(100, 0);
    expect(r.tags[0]).toMatchObject({ point: 1 });
  });

  it('uses the latest gate before the crossing in a race', () => {
    const r = score(EAST, task({}, { type: 'race', gates: [clock(10, 1), clock(10, 0, 30), clock(10, 5)] }));
    expect(r.gate).toBe(T0 + 60_000);
    expect(r.startTime).toBe(r.gate);
    expect(sec(r.tags[0].time)).toBeCloseTo(100, 0);
  });

  it('does not start when the exit comes before the first gate', () => {
    const r = score(EAST, task({}, { type: 'race', gates: [clock(10, 5)] }));
    expect(r).toMatchObject({ started: false, startTime: null, tags: [], distance: 0, lastTag: -1, inGoal: false });
  });

  it('starts at a later exit, after the gate', () => {
    const way: [number, number][] = [
      [0, 0],
      [100, 500],
      [200, 0],
      [300, 1500],
      [1000, 8000]
    ];
    const r = score(way, task({}, { type: 'race', gates: [clock(10, 2)] }));
    expect(r.started).toBe(true);
    // Exits at 100 s (before the gate) and again near 266 s.
    expect(sec(r.tags[0].time)).toBeGreaterThan(200);
    expect(r.gate).toBe(T0 + 120_000);
  });

  it('counts the last start before the first turnpoint as a restart', () => {
    const way: [number, number][] = [
      [0, 0],
      [100, 1200],
      [150, 0],
      [250, 1500],
      [900, 9000]
    ];
    const r = score(way, task());
    // First exit near 83 s, second near 190 s.
    expect(sec(r.startTime)).toBeGreaterThan(150);
    expect(r.inGoal).toBe(true);
  });

  it('ignores a start after the first turnpoint was tagged', () => {
    const way: [number, number][] = [
      [0, 0],
      [200, 2000],
      [500, 5000],
      [550, 0],
      [650, 2000],
      [1500, 10_000]
    ];
    const r = score(way, task());
    expect(sec(r.startTime)).toBeLessThan(120);
  });

  it('starts when entering the cylinder for an enter start', () => {
    const pts: TaskPoint[] = [POINTS[0], { ...at(3000), type: 'sss', radius: 500 }, POINTS[2], POINTS[3]];
    const r = score(EAST, task({}, { direction: 'enter' }), pts);
    expect(sec(r.startTime)).toBeCloseTo(250, 0);
  });

  it('does not start when an enter start is only left', () => {
    expect(score(EAST, task({}, { direction: 'enter' })).started).toBe(false);
  });

  it('starts at the first fix without an SSS', () => {
    const pts: TaskPoint[] = [POINTS[0], POINTS[2], POINTS[3]];
    const r = score(EAST, { sss: null, goal: { type: 'cylinder', deadline: null } }, pts);
    expect(r.started).toBe(true);
    expect(sec(r.startTime)).toBe(0);
    expect(r.tags.map((t) => t.point)).toEqual([1, 2]);
    expect(r.inGoal).toBe(true);
  });
});

describe('turnpoints and goal', () => {
  it('tags in order and interpolates the crossing time between sparse fixes', () => {
    const r = score(EAST, task(), POINTS, 10);
    // The turnpoint at 5000 m with 400 m radius and 0.1% tolerance is entered at 4599.6 m.
    expect(sec(r.tags[1].time)).toBeCloseTo(459.96, 0);
    expect(r.tags[1].point).toBe(2);
    expect(r.tags[1].fix).toBe(46);
    expect(sec(r.goalTime)).toBeCloseTo(859.96, 0);
    expect(r.inGoal).toBe(true);
    expect(r.lastTag).toBe(3);
  });

  it('gives a pilot in goal the full optimised task distance', () => {
    const r = score(EAST, task());
    expect(r.distance).toBeCloseTo(optimiseTaskRoute(POINTS, task()).distance, 3);
  });

  it('does not tag a turnpoint that was missed', () => {
    const way: [number, number, number][] = [
      [0, 0, 0],
      [200, 2000, 0],
      [500, 5000, 3000],
      [1000, 9000, 0]
    ];
    const r = score(way, task());
    expect(r.tags.map((t) => t.point)).toEqual([1]);
    expect(r.inGoal).toBe(false);
    expect(r.goalTime).toBeNull();
    expect(r.lastTag).toBe(1);
  });

  it('ignores a goal passed before the turnpoint', () => {
    const way: [number, number, number][] = [
      [0, 0, 0],
      [100, 1500, 0],
      [200, 9000, 1500],
      [300, 9000, 6000],
      [400, 5000, 6000],
      [500, 5000, 0],
      [600, 9000, 0]
    ];
    // Goal first at 9000/1500: 1500 m from the centre, outside. Then the turnpoint, then goal.
    const r = score(way, task());
    expect(r.tags.map((t) => t.point)).toEqual([1, 2, 3]);
    expect(r.goalTime!).toBeGreaterThan(r.tags[1].time);
  });

  it('crosses a goal line', () => {
    const t = task({ goal: { type: 'line', deadline: null } });
    const hit = score(EAST, t);
    expect(hit.inGoal).toBe(true);
    // The line stands at the goal centre, 9000 m.
    expect(sec(hit.goalTime)).toBeCloseTo(900, 0);

    // 500 m north of the goal passes the cylinder edge, but the line is only 400 m either side of the centre.
    const way: [number, number, number][] = [
      [0, 0, 0],
      [450, 4500, 0],
      [550, 4500, 500],
      [1000, 9500, 500]
    ];
    expect(score(way, t).inGoal).toBe(false);
  });

  it('does not count a goal reached after the deadline', () => {
    const r = score(EAST, task({ goal: { type: 'cylinder', deadline: clock(10, 10) } }));
    expect(r.inGoal).toBe(false);
    expect(r.goalTime).toBeNull();
    expect(r.distance).toBeLessThan(optimiseTaskRoute(POINTS, task()).distance);
  });

  it('reads the speed section time from the ESS', () => {
    const pts: TaskPoint[] = [POINTS[0], POINTS[1], POINTS[2], { ...at(8000), type: 'ess', radius: 400 }, POINTS[3]];
    const r = score(EAST, task({}, { type: 'race', gates: [clock(10, 1, 0)] }), pts);
    expect(sec(r.essTime)).toBeCloseTo(760 - 0.4, 0);
    expect(r.speedTime).toBe(r.essTime! - (T0 + 60_000));
    expect(r.inGoal).toBe(true);
  });

  it('has no speed time without an ESS', () => {
    expect(score(EAST, task()).speedTime).toBeNull();
  });
});

describe('distance', () => {
  it('measures a land-out along the optimised route', () => {
    const r = score(
      [
        [0, 0],
        [700, 7000]
      ],
      task()
    );
    expect(r.inGoal).toBe(false);
    expect(r.lastTag).toBe(2);
    // The route touches the goal cylinder at 8600 m.
    expect(r.distance).toBeGreaterThan(6900);
    expect(r.distance).toBeLessThan(7100);
  });

  it('counts the best fix after the last tag, not the last one', () => {
    const r = score(
      [
        [0, 0],
        [700, 7000],
        [800, 6000]
      ],
      task()
    );
    expect(r.distance).toBeGreaterThan(6900);
    expect(r.distance).toBeLessThan(7100);
  });

  it('never gives less than what the tags are worth', () => {
    const r = score(
      [
        [0, 0],
        [200, 2000],
        [300, 500]
      ],
      task()
    );
    expect(r.distance).toBeGreaterThanOrEqual(0);
    expect(r.distance).toBeLessThanOrEqual(optimiseTaskRoute(POINTS, task()).distance);
  });

  it('returns an empty result for no fixes', () => {
    expect(scoreTaskFlight([], POINTS, task()).started).toBe(false);
  });
});

describe('a takeoff that is not the first point', () => {
  const west = { ...at(0), radius: 400 };

  it('counts like any point when it is last', () => {
    const r = score(EAST, task({ sss: null }), [west, { ...at(20_000), type: 'takeoff', radius: 400 }]);

    expect(r.inGoal).toBe(false);
    expect(r.distance).toBeGreaterThan(5000);
  });

  it('counts like any point in the middle', () => {
    const points: TaskPoint[] = [west, { ...at(5000), type: 'takeoff', radius: 400 }, { ...at(9000), radius: 400 }];

    expect(score(EAST, task({ sss: null }), points).tags.map((t) => t.point)).toEqual([0, 1, 2]);
  });
});
