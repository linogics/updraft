import { analyzeFlight } from '../domain/analysis/analyze.ts';
import type { Fix, Flight } from '../domain/model.ts';
import type { XcScore } from '../xc/types.ts';

/** What a shared flight tells the club without its track. Every ranking reads from here. */
export interface ClubStats {
  v: 1;
  pilot: string;
  date: string;
  site: string | null;
  glider: string | null;
  durationS: number;
  freeDistanceKm: number;
  maxAltMsl: number;
  /** Highest altitude minus takeoff altitude, metres. */
  maxGain: number;
  /** Only when ground heights were available. */
  maxAgl?: number;
  /** Best average climb of one thermal, m/s. */
  bestClimb: number;
  /** Biggest altitude gain of one thermal, metres. */
  bestThermalGain: number;
  xc?: { league: string; points: number; distanceKm: number; kind: string; speedKmh?: number };
}

export interface ClubStatsOptions {
  league: string;
  /** Ground height in metres MSL per fix. */
  ground?: ArrayLike<number>;
  /** Scores the track. The app runs the solver in a worker, a Node service can call `solveFlight`. */
  score: (fixes: Fix[], league: string, freeOnly?: boolean) => Promise<XcScore | null>;
  /** A known score for `league`. Null means nothing scored. Scored with `score` when left out. */
  xc?: XcScore | null;
}

/** Average speed from the first to the last scored route point, when both sit on distinct fixes. */
function xcSpeedKmh(flight: Flight, xc: XcScore): number | undefined {
  const { fixes } = flight;
  const first = xc.turnpoints[0];
  const last = xc.turnpoints.at(-1);
  if (!first || !last) return undefined;

  // The solver returns coordinates of real fixes unchanged, so an exact match finds the fix and its time.
  const a = fixes.findIndex((f) => f.lat === first.lat && f.lon === first.lon);
  const b = fixes.findLastIndex((f) => f.lat === last.lat && f.lon === last.lon);
  // Closed routes start and end on the same point, so they have no usable time and get no speed.
  if (a < 0 || b <= a) return undefined;

  const hours = (fixes[b].t - fixes[a].t) / 3_600_000;
  return hours > 0 ? xc.distance / 1000 / hours : undefined;
}

export async function computeClubStats(flight: Flight, opts: ClubStatsOptions): Promise<ClubStats> {
  const { stats, thermals } = analyzeFlight(flight);
  const xc = opts.xc === undefined ? await opts.score(flight.fixes, opts.league) : opts.xc;

  // A triangle perimeter is not a free distance, so a triangle win needs a second, free-only solve.
  const free = xc && xc.type !== 'free' ? await opts.score(flight.fixes, opts.league, true) : xc;

  const out: ClubStats = {
    v: 1,
    pilot: flight.pilot,
    date: flight.date,
    site: flight.site,
    glider: flight.glider,
    durationS: stats.duration,
    freeDistanceKm: Math.max(free?.distance ?? 0, stats.maxDistanceFromTakeoff) / 1000,
    maxAltMsl: stats.maxAlt,
    maxGain: stats.maxAlt - stats.takeoffAlt,
    bestClimb: thermals.reduce((m, t) => Math.max(m, t.avgClimb), 0),
    bestThermalGain: thermals.reduce((m, t) => Math.max(m, t.gain), 0)
  };

  const { ground } = opts;
  if (ground && ground.length === flight.fixes.length) {
    out.maxAgl = flight.fixes.reduce((m, f, i) => Math.max(m, f.alt - ground[i]), 0);
  }

  if (xc) {
    out.xc = { league: xc.league, points: xc.points, distanceKm: xc.distance / 1000, kind: xc.type };
    const speed = xcSpeedKmh(flight, xc);
    if (speed !== undefined) out.xc.speedKmh = speed;
  }

  return out;
}
