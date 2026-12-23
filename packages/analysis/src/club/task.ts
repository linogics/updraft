// Club tasks as a server scores them from shared flights. Every server that offers FEATURE_CLUB_TASKS uses these,
// so all of them give the same result.
import type { Fix, Flight } from '../domain/model.ts';
import { detectTakeoffLanding } from '../domain/takeoffLanding.ts';
import {
  DEFAULT_TASK,
  hasDuplicateTypes,
  MAX_ROUTE_POINTS,
  parseTaskMeta,
  parseTaskPoint,
  type TaskMeta,
  type TaskPoint
} from '../task/model.ts';
import { scoreTaskFlight } from '../task/scoring.ts';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86_400_000;
/** A stored track comes from another client. */
const isFix = (f: Fix) => typeof f === 'object' && f !== null && [f.t, f.lat, f.lon].every(Number.isFinite);
/** Plain code unit order, the same in every language. */
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export interface ClubTaskResult {
  inGoal: boolean;
  /** Distance along the task, the whole task for a pilot in goal. */
  distanceKm: number;
  /** Milliseconds from the start to the end of speed section, or to goal without one. Null short of goal. */
  timeMs: number | null;
}

/** The points and settings of the data of a club task, see ClubRoute.data. Null when it cannot be scored. */
export function parseClubTask(data: unknown): { points: TaskPoint[]; task: TaskMeta } | null {
  if (typeof data !== 'object' || data === null) return null;

  const { points: raw, task: meta } = data as Record<string, unknown>;
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_ROUTE_POINTS) return null;

  const points = raw.map(parseTaskPoint);
  const task = meta === undefined ? DEFAULT_TASK : parseTaskMeta(meta);
  if (!task || !points.every((p) => p !== null) || hasDuplicateTypes(points)) return null;
  // No flight can be scored right with a takeoff after the first point or with the start on the last one.
  if (points.some((p, i) => i > 0 && p.type === 'takeoff') || points.at(-1)!.type === 'sss') return null;

  return { points, task };
}

/**
 * The result of one flight against the data of a club task. Null when the pilot did not start or the flight or the
 * data cannot be scored. Gates and the deadline go by takeoff, see `scoreTaskFlight`. Without a start cylinder the
 * flight starts at takeoff, and a flight that got no distance along the task did not start.
 */
export function scoreClubTaskFlight(data: unknown, flight: Pick<Flight, 'fixes' | 'date'>): ClubTaskResult | null {
  const parsed = parseClubTask(data);
  if (!parsed || !flight.fixes.length || !flight.fixes.every(isFix) || !DATE.test(flight.date)) return null;

  // The days of a task are compared with `date`, so a date far from the track would put a flight into any task.
  const utcDay = Math.floor(flight.fixes[0].t / DAY) * DAY;
  if (!(Math.abs(Date.parse(flight.date) - utcDay) <= DAY)) return null;

  const { points, task } = parsed;
  const startCylinder = !!task.sss && points.some((p) => p.type === 'sss');
  const fixes: Fix[] = startCylinder ? flight.fixes : flight.fixes.slice(detectTakeoffLanding(flight.fixes).start);
  const r = scoreTaskFlight(fixes, points, task);
  if (!r.started || (!startCylinder && !r.inGoal && r.distance <= 0)) return null;

  // Ranks use these values, so figures no one can tell apart share a rank.
  return {
    inGoal: r.inGoal,
    distanceKm: Math.round(r.distance) / 1000,
    timeMs: r.inGoal ? Math.round((r.essTime ?? r.goalTime!) - r.startTime!) : null
  };
}

/** Best first: the pilots in goal by time, then the others by distance. 0 for equal results. */
export function compareClubTaskResults(a: ClubTaskResult, b: ClubTaskResult): number {
  if (a.inGoal !== b.inGoal) return a.inGoal ? -1 : 1;
  return a.inGoal ? a.timeMs! - b.timeMs! : b.distanceKm - a.distanceKm;
}

/** One flight of a club with its result. */
export interface ClubTaskFlight {
  /** The club entry key. */
  key: string;
  /** Account id of the owner. */
  owner: string;
  result: ClubTaskResult | null;
}

export interface ClubTaskRow extends ClubTaskResult {
  /** Standard competition ranking, equal results share a rank. */
  rank: number;
  owner: string;
  key: string;
}

/**
 * The ranking of a club task over the best flight of each pilot, of equal flights the one with the smaller key.
 * Flights without a result are left out. Entries come best first, equal results by pilot id.
 */
export function rankClubTask(flights: readonly ClubTaskFlight[]): ClubTaskRow[] {
  const best = new Map<string, ClubTaskRow>();
  for (const { owner, key, result } of flights) {
    if (!result) continue;

    const old = best.get(owner);
    const diff = old ? compareClubTaskResults(result, old) || byText(key, old.key) : -1;
    if (diff < 0) best.set(owner, { rank: 0, owner, key, ...result });
  }

  const rows = [...best.values()].sort((a, b) => compareClubTaskResults(a, b) || byText(a.owner, b.owner));
  rows.forEach((r, i) => {
    const before = rows[i - 1];
    r.rank = before && !compareClubTaskResults(before, r) ? before.rank : i + 1;
  });
  return rows;
}
