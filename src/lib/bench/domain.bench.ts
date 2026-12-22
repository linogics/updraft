// Domain benchmarks on a realistic long flight. Run with `npm run bench`, not part of CI.
// Budgets: import + analysis of an 8 h flight under 1 s, any main-thread step under 50 ms.
import { analyzeFlight } from '@linogics/updraft-analysis/domain/analysis/analyze';
import { destination } from '@linogics/updraft-analysis/domain/geo';
import { buildIgc } from '@linogics/updraft-analysis/domain/testing/igc-builder';
import { chain, circle, straight } from '@linogics/updraft-analysis/domain/testing/tracks';
import { optimiseTaskRoute } from '@linogics/updraft-analysis/task/route';
import { newScan, scoreTaskFlight } from '@linogics/updraft-analysis/task/scoring';
import { describe, expect, test } from 'vitest';

import { directCamera } from '../domain/director';
import { writeGpx } from '../domain/formats/gpx';
import { readIgc, writeIgc } from '../domain/formats/igc';
import { breakdown, totals } from '../domain/logbook';
import { routeFromFlight } from '../domain/routeFromFlight';
import { smoothPath } from '../domain/smooth';
import { positionAt, resampleAltitudes } from '../domain/timeline';
import { scoreGap } from '../task/gap';
import { gapPilot, gapTask } from '../task/gapInput';
import { liveStanding } from '../task/live';

// 8 h at 1 Hz: 48 cycles of a 5 min thermal and a 5 min glide, about 28 800 fixes.
const cycle = [
  (s: Parameters<typeof circle>[0]) => circle(s, { radius: 40, period: 22, climb: 2, duration: 300 }),
  (s: Parameters<typeof straight>[0]) => straight(s, { headingDeg: 60, speed: 11, climb: -2, duration: 300 })
];
const fixes = chain(...Array.from({ length: 48 }, () => cycle).flat());
const day = Date.UTC(2026, 6, 15);
const igc = buildIgc(
  fixes.map((f) => ({ sec: (f.t - day) / 1000, lat: f.lat, lon: f.lon, gpsAlt: f.alt })),
  { date: '150726' }
);
const flight = readIgc(igc, 'long.igc');
const analysis = analyzeFlight(flight);
const range = { inMs: fixes[0].t, outMs: fixes[fixes.length - 1].t };

// [name, work, budget in ms for one call]. Import and analysis share the 1 s budget.
const cases: [string, () => unknown, number][] = [
  ['readIgc', () => readIgc(igc, 'long.igc'), 500],
  ['analyzeFlight', () => analyzeFlight(flight), 500],
  ['smoothPath', () => smoothPath(flight.fixes), 50],
  ['resampleAltitudes x3 pilots', () => resampleAltitudes([fixes, fixes, fixes], 1), 50],
  [
    'positionAt x1000 (seek)',
    () => {
      for (let i = 0; i < 1000; i++) positionAt(fixes, range.inMs + ((range.outMs - range.inMs) * i) / 1000);
    },
    16
  ],
  ['directCamera', () => directCamera(flight, analysis.phases, range), 50],
  ['routeFromFlight', () => routeFromFlight(fixes, 5), 50],
  ['writeIgc', () => writeIgc(flight), 100],
  ['writeGpx', () => writeGpx(flight), 100]
];

describe(`8 h flight, ${fixes.length} fixes`, () => {
  test.for(cases)('%s', async ([name, work, budget], { bench }) => {
    const result = await bench(name, () => void work()).run();
    console.log(`${name}: ${result.latency.mean.toFixed(2)} ms (budget ${budget})`);
    expect(result.latency.mean, `${name} mean ms`).toBeLessThan(budget);
  });
});

// Logbook with 300 flights, summaries only like the IndexedDB listing.
const logged = Array.from({ length: 300 }, (_, i) => {
  const startTime = day - i * 86_400_000;
  return {
    id: String(i),
    date: new Date(startTime).toISOString().slice(0, 10),
    startTime,
    endTime: startTime + (3600 + (i % 7) * 1800) * 1000,
    site: `Site ${i % 12}`,
    glider: `Glider ${i % 3}`
  };
});

test('logbook, 300 flights: totals + breakdown', async ({ bench }) => {
  const result = await bench('logbook', () => {
    totals(logged);
    breakdown(logged, 'site');
  }).run();
  console.log(`logbook: ${result.latency.mean.toFixed(2)} ms (budget 16)`);
  expect(result.latency.mean).toBeLessThan(16);
});

// A 3 h flight at 1 Hz on a straight line against a 5 point task whose goal is out of reach, so every fix is checked.
test('task scoring, 3 h flight, 5 point task', async ({ bench }) => {
  const start = { t: day + 10 * 3600_000, lat: 47.5, lon: 11.1, alt: 2000 };
  const track = straight(start, { headingDeg: 60, speed: 11, climb: 0, duration: 3 * 3600 });
  const at = (km: number, radius = 400) => ({ ...destination(start, 60, km * 1000), radius });
  const points = [
    { ...at(0), type: 'takeoff' as const },
    { ...at(0, 1000), type: 'sss' as const },
    at(30),
    { ...at(60), type: 'ess' as const },
    at(130)
  ];
  const meta = {
    sss: { type: 'race' as const, direction: 'exit' as const, gates: ['10:00:00'] },
    goal: { type: 'cylinder' as const, deadline: null }
  };
  const result = await bench('scoreTaskFlight', () => void scoreTaskFlight(track, points, meta, day)).run();
  console.log(`scoreTaskFlight: ${result.latency.mean.toFixed(2)} ms (budget 20)`);
  expect(result.latency.mean).toBeLessThan(20);
});

// 100 pilots with a 3 h flight each, one update of the leaderboard for all of them at the middle of the day.
test('live standings, 100 pilots, 3 h flights', async ({ bench }) => {
  const start = { t: day + 10 * 3600_000, lat: 47.5, lon: 11.1, alt: 2000 };
  const at = (km: number, radius = 400) => ({ ...destination(start, 60, km * 1000), radius });
  const points = [
    { ...at(0), type: 'takeoff' as const },
    { ...at(0, 1000), type: 'sss' as const },
    at(30),
    { ...at(60), type: 'ess' as const },
    at(130)
  ];
  const meta = {
    sss: { type: 'race' as const, direction: 'exit' as const, gates: ['10:00:00'] },
    goal: { type: 'cylinder' as const, deadline: null }
  };
  const route = optimiseTaskRoute(points, meta);
  const pilots = Array.from({ length: 100 }, (_, i) => {
    const track = straight(start, { headingDeg: 60, speed: 8 + i / 20, climb: 0, duration: 3 * 3600 });
    return {
      track,
      result: scoreTaskFlight(track, points, meta, day),
      memo: { at: -2, fromFix: -1, scan: newScan(0) }
    };
  });
  let now = start.t + 3600_000;
  // Each run moves time on by one second, like playing, so the memo of every pilot is used.
  const result = await bench('liveStanding x100', () => {
    now += 1000;
    for (const p of pilots) liveStanding(p.track, p.result, route, points, now, p.memo);
  }).run();
  console.log(`liveStanding x100: ${result.latency.mean.toFixed(2)} ms (budget 8)`);
  expect(result.latency.mean).toBeLessThan(8);
});

// GAP for 100 pilots with a 3 h flight each: the leading graphs and the points of the day.
test('GAP points, 100 pilots, 3 h flights', async ({ bench }) => {
  const start = { t: day + 10 * 3600_000, lat: 47.5, lon: 11.1, alt: 2000 };
  const at = (km: number, radius = 400) => ({ ...destination(start, 60, km * 1000), radius });
  const points = [
    { ...at(0), type: 'takeoff' as const },
    { ...at(0, 1000), type: 'sss' as const },
    at(30),
    { ...at(60), type: 'ess' as const },
    at(130)
  ];
  const meta = {
    sss: { type: 'race' as const, direction: 'exit' as const, gates: ['10:00:00'] },
    goal: { type: 'cylinder' as const, deadline: null }
  };
  const route = optimiseTaskRoute(points, meta);
  const tracks = Array.from({ length: 100 }, (_, i) =>
    straight(start, { headingDeg: 60, speed: 8 + i / 20, climb: 0, duration: 3 * 3600 })
  );
  const params = {
    nominalDistance: 0,
    minDistance: 5,
    nominalTime: 90,
    leadingRatio: 26,
    useLeading: true,
    pilotsPresent: 0
  };
  // The flights are scored once and cached, so only the leading graphs and the points of the day count here.
  const results = tracks.map((t) => scoreTaskFlight(t, points, meta, day));
  const result = await bench('scoreGap x100', () => {
    const pilots = tracks.map((t, i) => gapPilot(String(i), t, results[i], route, points, meta));
    scoreGap(pilots, gapTask(route, points, meta, results, day), params);
  }).run();
  console.log(`GAP x100 with leading graphs: ${result.latency.mean.toFixed(2)} ms (budget 200)`);
  expect(result.latency.mean).toBeLessThan(200);
});
