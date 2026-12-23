import { describe, expect, it } from 'vitest';

import { destination } from '../domain/geo.ts';
import type { Fix } from '../domain/model.ts';
import { straight } from '../domain/testing/tracks.ts';
import type { TaskPoint } from '../task/model.ts';
import { type ClubTaskFlight, compareClubTaskResults, rankClubTask, scoreClubTaskFlight } from './task.ts';

const DATE = '2026-07-15';
const T0 = Date.parse(`${DATE}T10:00:00Z`);
const A = { lat: 47.5, lon: 11.1 };
/** A point `m` metres east of the start. */
const east = (m: number, more: Partial<TaskPoint> = {}): TaskPoint => ({ ...destination(A, 90, m), ...more });
const task = (points: TaskPoint[], more: object = {}) => ({
  points,
  task: { sss: null, goal: { type: 'cylinder', deadline: null } },
  speed: 30,
  league: 'XContest',
  ...more
});
const plain = task([east(0), east(10_000)]);

/** Flies east at 10 m/s from the first point. */
const track = (seconds: number, t = T0, start = A): Fix[] =>
  straight({ t, ...start, alt: 1500 }, { headingDeg: 90, speed: 10, climb: 0, duration: seconds });
const flight = (fixes: Fix[], date = DATE) => ({ fixes, date });
const score = (data: unknown, fixes: Fix[]) => scoreClubTaskFlight(data, flight(fixes));

/** Standing at the start for `seconds` before the track. */
const waited = (seconds: number, fixes: Fix[]): Fix[] => [
  ...Array.from({ length: seconds }, (_, i) => ({ ...fixes[0], t: fixes[0].t - (seconds - i) * 1000 })),
  ...fixes
];

describe('scoreClubTaskFlight', () => {
  it('gives a pilot in goal the time from takeoff and the task distance', () => {
    const r = score(plain, waited(300, track(1200)))!;

    expect(r.inGoal).toBe(true);
    expect(r.distanceKm).toBeCloseTo(9.6, 1);
    expect(r.timeMs! / 1000).toBeCloseTo(960, -1);
  });

  it('gives a pilot short of goal the distance and no time', () => {
    const r = score(plain, track(600))!;

    expect(r).toMatchObject({ inGoal: false, timeMs: null });
    expect(r.distanceKm).toBeCloseTo(6, 1);
  });

  it('counts the time from the start to the end of speed section', () => {
    const data = task([east(0), east(5000, { type: 'ess' }), east(10_000)]);

    expect(score(data, track(1200))!.timeMs! / 1000).toBeCloseTo(460, -1);
  });

  it('counts the time from the gate on the day of the flight', () => {
    const points = [east(0, { type: 'sss', radius: 1000 }), east(10_000)];
    const sss = { type: 'race', direction: 'exit', gates: ['10:00:00'] };
    const data = task(points, { task: { sss, goal: { type: 'cylinder', deadline: null } } });

    expect(score(data, track(1200))!.timeMs! / 1000).toBeCloseTo(960, -1);
    const next = T0 + 86_400_000;
    expect(scoreClubTaskFlight(data, flight(track(1200, next), '2026-07-16'))!.timeMs! / 1000).toBeCloseTo(960, -1);
    // The exit at 100 s is before the gate, so the pilot did not start.
    expect(score(data, track(1200, T0 - 600_000))).toBeNull();
  });

  const raceFrom = (gate: string, deadline: string | null = null) =>
    task([east(0, { type: 'sss', radius: 4000 }), east(10_000)], {
      task: { sss: { type: 'race', direction: 'exit', gates: [gate] }, goal: { type: 'cylinder', deadline } }
    });

  it('takes the gate nearest to takeoff when the recorder starts before midnight UTC', () => {
    // East of Australia: on at 23:55, gate at midnight, goal 960 s after takeoff.
    const fixes = track(1200, Date.parse(`${DATE}T23:55:00Z`));

    expect(score(raceFrom('00:00:00'), fixes)!.timeMs! / 1000).toBeCloseTo(660, -1);
  });

  it('takes the first deadline after takeoff', () => {
    // West of America: gate before midnight UTC, deadline after it.
    const fixes = track(1200, Date.parse(`${DATE}T19:55:00Z`));

    expect(score(raceFrom('20:00:00', '01:00:00'), fixes)?.inGoal).toBe(true);
  });

  it('counts nothing after the deadline of the day', () => {
    const data = task([east(0), east(10_000)], {
      task: { sss: null, goal: { type: 'cylinder', deadline: '10:10:00' } }
    });

    expect(score(data, track(1200))).toMatchObject({ inGoal: false });
    // Takeoff after the deadline: the next one is on the following day.
    expect(score(data, track(1200, T0 + 3_600_000))).toMatchObject({ inGoal: true });
  });

  const start = (radius: number) => east(0, { type: 'sss', radius });
  const exit = (type: 'race' | 'elapsed', gates: string[]) => ({
    task: { sss: { type, direction: 'exit', gates }, goal: { type: 'cylinder', deadline: null } }
  });

  it.each([
    ['a start point without start settings', task([start(400), east(10_000)])],
    ['start settings without a start point', task([east(0), east(10_000)], exit('elapsed', []))]
  ])('counts from takeoff with %s', (_, data) => {
    expect(score(data, waited(300, track(1200)))!.timeMs! / 1000).toBeCloseTo(960, -1);
  });

  it('counts from the gate, not from the first fix', () => {
    const data = task([start(1000), east(10_000)], exit('race', ['10:00:00']));

    expect(score(data, waited(300, track(1200)))!.timeMs! / 1000).toBeCloseTo(960, -1);
  });

  it('sees a start cylinder left on foot before takeoff', () => {
    const walked = straight({ t: T0, ...A, alt: 1500 }, { headingDeg: 90, speed: 2, climb: 0, duration: 100 });
    const flown = track(1200, walked.at(-1)!.t + 1000, destination(A, 90, 210));
    const data = task([start(100), east(10_000)], exit('elapsed', []));

    expect(score(data, [...walked, ...flown])?.inGoal).toBe(true);
  });

  it('keeps a pilot who started and got no distance', () => {
    const away = straight({ t: T0, ...A, alt: 1500 }, { headingDeg: 270, speed: 10, climb: 0, duration: 600 });
    const data = task([start(1000), east(10_000)], exit('elapsed', []));

    expect(score(data, away)).toEqual({ inGoal: false, distanceKm: 0, timeMs: null });
  });

  it('keeps a pilot in goal on a task of no length', () => {
    expect(score(task([east(0), east(0)]), track(600))).toMatchObject({ inGoal: true, distanceKm: 0 });
  });

  it('leaves out a flight that never came onto the task', () => {
    expect(score(plain, track(600, T0, { lat: 45, lon: 7 }))).toBeNull();
  });

  it('takes a task without settings as a plain one', () => {
    expect(score({ points: plain.points }, track(1200))?.inGoal).toBe(true);
  });

  it.each([
    null,
    'text',
    7,
    [],
    {},
    { points: 'x' },
    task([]),
    task([east(0)]),
    task([east(0), { lat: 99, lon: 0 }]),
    task([east(0, { type: 'sss' }), east(1000, { type: 'sss' })]),
    task(Array.from({ length: 101 }, (_, i) => east(i * 100))),
    task([east(0), east(10_000)], { task: { sss: null } })
  ])('scores nobody for broken data %#', (data) => {
    expect(score(data, track(600))).toBeNull();
  });

  it.each([
    ['takeoff in the middle', [east(0), east(5000, { type: 'takeoff' }), east(10_000)]],
    ['takeoff last', [east(0), east(10_000, { type: 'takeoff' })]],
    ['sss last', [east(0), east(10_000, { type: 'sss' })]]
  ] as const)('scores nobody with the %s', (_, points) => {
    expect(score(task([...points]), track(1200))).toBeNull();
  });

  it('rounds to whole milliseconds and whole metres', () => {
    const goalFlight = score(plain, track(1200))!;
    const landOut = score(plain, track(601))!;

    expect(Number.isInteger(goalFlight.timeMs)).toBe(true);
    for (const r of [goalFlight, landOut]) expect(r.distanceKm).toBe(Math.round(r.distanceKm * 1000) / 1000);
  });

  it.each([null, 7, {}, { t: T0, lat: Number.NaN, lon: 11 }, { t: T0, lat: 47 }, { t: '1', lat: 47, lon: 11 }])(
    'cannot score a track with the broken fix %j',
    (bad) => {
      expect(score(plain, [...track(1200), bad as Fix])).toBeNull();
    }
  );

  it('leaves out a date more than one day from the first fix', () => {
    const on = (date: string) => scoreClubTaskFlight(plain, flight(track(1200), date));

    expect(on('2026-07-14')).not.toBeNull();
    expect(on('2026-07-16')).not.toBeNull();
    expect(on('2026-07-13')).toBeNull();
    expect(on('2026-07-17')).toBeNull();
    expect(on('2026-99-99')).toBeNull();
  });

  it('cannot score a flight without fixes or a date', () => {
    expect(score(plain, [])).toBeNull();
    expect(scoreClubTaskFlight(plain, flight(track(600), '15.07.2026'))).toBeNull();
  });
});

const goal = (timeMs: number) => ({ inGoal: true, distanceKm: 10, timeMs });
const short = (distanceKm: number) => ({ inGoal: false, distanceKm, timeMs: null });
const of = (owner: string, key: string, result: ClubTaskFlight['result']) => ({ owner, key, result });

describe('rankClubTask', () => {
  it('puts the pilots in goal first by time, then the others by distance', () => {
    const rows = rankClubTask([
      of('near', 'k1', short(9)),
      of('slow', 'k2', goal(2000)),
      of('far', 'k3', short(3)),
      of('fast', 'k4', goal(1000)),
      of('none', 'k5', null)
    ]);

    expect(rows.map((r) => [r.rank, r.owner])).toEqual([
      [1, 'fast'],
      [2, 'slow'],
      [3, 'near'],
      [4, 'far']
    ]);
    expect(rows[0]).toEqual({ rank: 1, owner: 'fast', key: 'k4', ...goal(1000) });
  });

  it('counts the best flight of each pilot, of equal ones the smaller key', () => {
    const rows = rankClubTask([
      of('p', 'k3', short(9)),
      of('p', 'k2', goal(1000)),
      of('p', 'k1', goal(1000)),
      of('p', 'k4', null)
    ]);

    expect(rows).toEqual([{ rank: 1, owner: 'p', key: 'k1', ...goal(1000) }]);
  });

  it('shares a rank for equal results, in the order of the pilot id', () => {
    const rows = rankClubTask([of('b', 'k1', short(5)), of('c', 'k2', short(4)), of('a', 'k3', short(5))]);

    expect(rows.map((r) => [r.rank, r.owner])).toEqual([
      [1, 'a'],
      [1, 'b'],
      [3, 'c']
    ]);
  });

  it('compares results', () => {
    expect(compareClubTaskResults(goal(9), short(99))).toBeLessThan(0);
    expect(compareClubTaskResults(goal(2), goal(1))).toBeGreaterThan(0);
    expect(compareClubTaskResults(short(1), short(2))).toBeGreaterThan(0);
    expect(compareClubTaskResults(short(2), short(2))).toBe(0);
  });
});
