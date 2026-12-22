import type { LatLon } from '@linogics/updraft-analysis/domain/geo';
import { describe, expect, it } from 'vitest';

import { DEFAULT_WALK_SPEEDS } from '#lib/domain/walk';
import type { PathTile, XcZone, ZoneHour } from '#lib/sync/api/http';

import { awakeOn, type Outcome, passIndex, routeOf, type Style, type Trip, type TripPlan, TripSearch } from './hikeFly';
import { PathNetwork } from './paths';
import { DEFAULT_POLAR } from './xcZones';

const HOUR = 3_600_000;
const DAY = Date.UTC(2026, 6, 10);
const KM_LON = 111.195 * Math.cos((47.1 * Math.PI) / 180);

/** Two summits over a flat valley at 500 m, and a third one behind them. Kilometres to the east of 8.0. */
const NODES: Record<string, { km: number; height: number }> = {
  start: { km: 5, height: 500 },
  a: { km: 8, height: 1700 },
  foot: { km: 15, height: 500 },
  b: { km: 18, height: 1700 },
  goal: { km: 30, height: 500 }
};
const at = (km: number): LatLon => ({ lat: 47.1, lon: 8 + km / KM_LON });
const NAMES = Object.keys(NODES);

type Edge = [from: string, to: string, difficulty?: number];

/** A tile with these edges. An edge is as long as the straight line and climbs evenly. */
const tile = (edges: Edge[], places = ['a', 'b']): PathTile => ({
  row: 1371,
  column: 1880,
  nodes: NAMES.map((n, i) => ({ id: i + 1, ...at(NODES[n].km), height: NODES[n].height })),
  edges: edges.map(([from, to, difficulty = 1]) => {
    const up = NODES[to].height - NODES[from].height;
    return {
      from: NAMES.indexOf(from),
      to: NAMES.indexOf(to),
      distance: Math.abs(NODES[to].km - NODES[from].km) * 1000,
      ascent: Math.max(0, up),
      descent: Math.max(0, -up),
      difficulty,
      line: []
    };
  }),
  places: places.map((n) => ({ kind: 'summit' as const, name: n.toUpperCase(), node: NAMES.indexOf(n) }))
});

/** Cones of 2 km around the summits on flat ground, with an extra height for a ridge. */
function terrain(extra: (km: number) => number = () => 0) {
  const [rows, cols] = [101, 451];
  const h = new Float32Array(rows * cols);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const km = c * 0.001 * KM_LON;
      const y = (r * 0.002 - 0.1) * 111.195;
      const cone = [NODES.a, NODES.b].map((s) => s.height - Math.hypot(km - s.km, y) * 600);
      h[r * cols + c] = Math.max(500, ...cone, extra(km));
    }
  }

  return { south: 47, west: 8, dLat: 0.002, dLon: 0.001, rows, cols, h };
}

/** Good weather from 7 to 17 UTC on two days. */
const zones = (over: (hour: number, day: number) => Partial<ZoneHour> = () => ({})): XcZone[] =>
  [8, 8.25, 8.5].map((lon) => ({
    id: String(lon),
    lat: 47,
    lon,
    elevation: 1000,
    hours: Array.from({ length: 48 }, (_, i) => {
      const hour = i % 24;
      return {
        t: DAY + i * HOUR,
        thermal: hour >= 7 && hour < 17 ? 2 : 0,
        ceiling: 1800,
        wind: 1,
        windDir: 270,
        cloudLow: 0,
        cloudMid: 0,
        cloudHigh: 0,
        rain: 0,
        storm: 0,
        ...over(hour, Math.floor(i / 24))
      };
    })
  }));

const ALL: Edge[] = [
  ['start', 'a'],
  ['b', 'goal'],
  ['start', 'goal']
];

interface Setup {
  edges?: Edge[];
  places?: string[];
  weather?: XcZone[];
  ridge?: (km: number) => number;
  trip?: Partial<Trip>;
}

function run(style: Style, { edges = ALL, places, weather = zones(), ridge, trip }: Setup = {}): Outcome {
  return new TripSearch(
    { tiles: [tile(edges, places)], zones: weather, terrain: terrain(ridge) },
    {
      points: [at(5), at(30)],
      takeoffs: [],
      awake: awakeOn(['2026-07-10', '2026-07-11'], { from: '20:30', to: '03:00' }, 0, 0),
      polar: DEFAULT_POLAR,
      speeds: DEFAULT_WALK_SPEEDS,
      level: 'skilled',
      margin: 100,
      ...trip
    }
  ).run(style);
}

function plan(style: Style, setup?: Setup): TripPlan {
  const r = run(style, setup);
  if ('failure' in r) throw new Error(r.failure);
  return r.plan;
}

const kinds = (p: TripPlan) => p.legs.map((l) => (l.walk ? 'walk' : 'fly')).join(' ');
const clock = (t: number) => (t - DAY) / HOUR;

describe('awakeOn', () => {
  it('is the time between two rests in the zone of the place', () => {
    const [d] = awakeOn(['2026-07-10'], { from: '22:30', to: '05:00' }, 7200, 0);
    expect([clock(d.from), clock(d.to)]).toEqual([3, 20.5]);
  });

  it('starts now on the first day and drops a day that is over', () => {
    const now = DAY + 34 * HOUR;
    const list = awakeOn(['2026-07-10', '2026-07-11'], { from: '22:30', to: '05:00' }, 0, now);
    expect(list).toEqual([{ from: now, to: DAY + 46.5 * HOUR }]);
  });

  it('takes a rest after midnight as the end of the evening before', () => {
    expect(clock(awakeOn(['2026-07-10'], { from: '00:30', to: '06:00' }, 0, 0)[0].to)).toBe(24.5);
  });
});

describe('TripSearch', () => {
  it('climbs a summit, flies over the next one and lands at the goal', () => {
    const p = plan('fastest');
    expect(kinds(p)).toBe('walk fly');
    expect(p.walk.climb.ascent).toBeCloseTo(1200, 0);
    // The walk of 3 h 20 min starts at 3:00, the launch waits for the first thermals at 7:00.
    expect(clock(p.legs[1].from)).toBe(7);
    expect(clock(p.arrival)).toBeLessThan(8.5);
    expect(p.flown).toBeCloseTo(22_000, -3);
    expect(p.nights).toEqual([]);
    const route = routeOf(at(5), p);
    expect(route.map((x) => !!x.walk)).toEqual([false, true, ...route.slice(2).map(() => false)]);
  });

  it('walks when there is no lift', () => {
    const p = plan('fastest', { weather: zones(() => ({ thermal: 0 })) });
    expect(kinds(p)).toBe('walk');
    expect(p.walk.distance).toBeCloseTo(25_000, -1);
    expect(clock(p.arrival)).toBeCloseTo(3 + 25 / 4.5, 1);
  });

  it('rests at night and goes on the next day', () => {
    const p = plan('fastest', {
      weather: zones(() => ({ thermal: 0 })),
      trip: { speeds: { up: 400, flat: 1.25, down: 600 } }
    });
    // 20 h on foot: 17.5 h on the first day, the rest from 3:00 on.
    expect(clock(p.arrival)).toBeCloseTo(24 + 3 + 2.5, 5);
    expect(p.nights).toHaveLength(1);
  });

  it('launches again after a landing', () => {
    // The second summit has lift only from noon on, and there is no path to the goal.
    const edges: Edge[] = [
      ['start', 'a'],
      ['foot', 'b']
    ];
    // Headwind, so the goal is out of reach from the first one.
    const weather = zones(() => ({ windDir: 90 }));
    weather[1].hours = weather[1].hours.map((h, i) => (i % 24 < 12 ? { ...h, thermal: 0 } : h));
    const p = plan('fastest', { edges, weather });
    expect(kinds(p)).toBe('walk fly walk fly');
    expect(clock(p.legs[3].from)).toBe(12);
  });

  it('does not fly through a ridge', () => {
    const p = plan('fastest', { ridge: (km) => (Math.abs(km - 13) < 1 ? 4000 : 0) });
    expect(kinds(p)).toBe('walk');
  });

  it('does not fly in a storm hour, and the safest plan is stricter', () => {
    const storm = (v: number) => zones((h) => (h < 14 ? { storm: v } : {}));
    expect(kinds(plan('fastest', { weather: storm(90) }))).toBe('walk');
    expect(kinds(plan('fastest', { weather: storm(30) }))).toBe('walk fly');
    expect(kinds(plan('safest', { weather: storm(30) }))).toBe('walk');
  });

  it('passes the points in order, in the air or on foot', () => {
    const pass = at(12);
    const p = plan('fastest', { trip: { points: [at(5), pass, at(30)] } });
    const route = routeOf(at(5), p);
    expect(route.some((q) => q.lat === pass.lat && q.lon === pass.lon)).toBe(true);
    expect(passIndex([at(5), pass, at(30)], p, at(7))).toBe(1);
    expect(passIndex([at(5), pass, at(30)], p, at(25))).toBe(2);
  });

  it('uses no hard path in the safest plan', () => {
    const edges: Edge[] = [
      ['start', 'a', 4],
      ['start', 'goal', 1]
    ];
    expect(kinds(plan('fastest', { edges }))).toBe('walk fly');
    expect(kinds(plan('safest', { edges }))).toBe('walk');
  });

  it('says why there is no plan', () => {
    const none = (s: Setup) => run('fastest', s);
    expect(none({ edges: [] })).toEqual({ failure: 'no-paths' });
    expect(none({ weather: [] })).toEqual({ failure: 'no-weather' });
    expect(none({ trip: { points: [{ lat: 47.05, lon: 8.1 }, at(30)] } })).toEqual({ failure: 'start' });
    expect(none({ edges: [['start', 'a']], weather: zones(() => ({ thermal: 0 })) })).toEqual({ failure: 'none' });
  });
});

describe('PathNetwork.attach', () => {
  it('splits an edge, also twice, and keeps its length', () => {
    const net = new PathNetwork([tile([['start', 'goal']])]);
    const [p, q] = [net.attach(at(10), () => 500), net.attach(at(20), () => 500)];
    expect([p.joined, q.joined]).toEqual([true, true]);
    expect(net.edges.reduce((s, e) => s + e.distance, 0)).toBeCloseTo(25_000, -1);
    expect(net.walk(at(10), at(20), DEFAULT_WALK_SPEEDS)!.distance).toBeCloseTo(10_000, -1);
    expect(net.attach({ lat: 47.05, lon: 8.1 }, () => 0).joined).toBe(false);
  });

  it('counts the climb between the path and the point', () => {
    const net = new PathNetwork([tile([['start', 'goal']])]);
    const p = { lat: 47.101, lon: at(10).lon };
    const { node } = net.attach(p, (q) => (q.lat > 47.1005 ? 550 : 500));
    const [to, on] = net.touching[node];
    expect([net.edges[to].ascent, net.edges[to].descent]).toEqual([50, 0]);
    expect([net.edges[on].ascent, net.edges[on].descent]).toEqual([0, 50]);
  });
});
