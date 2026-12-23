import { distance, type LatLon } from '@linogics/updraft-analysis/domain/geo';
import type { Fix } from '@linogics/updraft-analysis/domain/model';
import { takeoffTime } from '@linogics/updraft-analysis/domain/takeoffLanding';

import { deadlineTime, gateTimes, radiusOf, type TaskMeta, type TaskPoint } from './model.ts';
import { goalLine, optimiseTaskRoute } from './route.ts';

/** Cylinder tolerance, a fraction of the radius. CIVL default for paragliding. */
const TOLERANCE = 0.001;
/** Fixes closer together than this are skipped when measuring the distance of a land-out, ms. */
const SAMPLE_MS = 10_000;
const M_PER_DEG = 111_320;

/** A reached task point. `fix` is the index of the first fix after the crossing, `time` is the interpolated crossing time. */
interface TaskTag {
  point: number;
  fix: number;
  time: number;
}

/** Unofficial result of one flight against a task. Times are epoch ms, distances metres. */
export interface TaskFlightResult {
  started: boolean;
  /** Official start of the speed section. The gate of a race start, else the crossing time. Null when not started. */
  startTime: number | null;
  /** The start gate used by a race start, else null. */
  gate: number | null;
  /** Reached points in task order, including the start point. A takeoff as first point is never tagged. */
  tags: TaskTag[];
  essTime: number | null;
  goalTime: number | null;
  inGoal: boolean;
  /** Time from start to ESS, ms. Null when the pilot did not reach ESS. */
  speedTime: number | null;
  distance: number;
  /** Index of the last tagged point, -1 for none. */
  lastTag: number;
}

const NONE: TaskFlightResult = {
  started: false,
  startTime: null,
  gate: null,
  tags: [],
  essTime: null,
  goalTime: null,
  inGoal: false,
  speedTime: null,
  distance: 0,
  lastTag: -1
};

/** Time at which the segment a-b passes the value `limit`, interpolated linearly in the distance to the centre. */
function crossTime(a: Fix, b: Fix, da: number, db: number, limit: number): number {
  return da === db ? b.t : a.t + ((da - limit) / (da - db)) * (b.t - a.t);
}

/** Where segment a-b meets segment c-d as a fraction of a-b, null when they do not meet. Flat projection around c. */
function segmentHit(a: LatLon, b: LatLon, c: LatLon, d: LatLon): number | null {
  const kx = M_PER_DEG * Math.max(Math.cos((c.lat * Math.PI) / 180), 0.01);
  const xy = (p: LatLon) => ({ x: (p.lon - c.lon) * kx, y: (p.lat - c.lat) * M_PER_DEG });
  const [p, q, r, s] = [xy(a), xy(b), xy(c), xy(d)];
  const [rx, ry, sx, sy] = [q.x - p.x, q.y - p.y, s.x - r.x, s.y - r.y];
  const den = rx * sy - ry * sx;
  if (den === 0) return null;

  const t = ((r.x - p.x) * sy - (r.y - p.y) * sx) / den;
  const u = ((r.x - p.x) * ry - (r.y - p.y) * rx) / den;

  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

/** SSS crossings in the task direction at or after `earliest`, as tags with interpolated times. */
function startCrossings(fixes: Fix[], p: TaskPoint, index: number, exit: boolean, earliest: number): TaskTag[] {
  const r = radiusOf(p);
  const out: TaskTag[] = [];
  let prev = distance(p, fixes[0]);
  for (let k = 1; k < fixes.length; k++) {
    const d = distance(p, fixes[k]);
    if (exit ? prev <= r && d > r : prev > r && d <= r) {
      const time = crossTime(fixes[k - 1], fixes[k], prev, d, r);
      if (time >= earliest) out.push({ point: index, fix: k, time });
    }

    prev = d;
  }

  return out;
}

/** First entry into the cylinder of `p` at or after fix `from`, null when there is none. */
function tagCylinder(fixes: Fix[], p: TaskPoint, index: number, from: number, notBefore: number): TaskTag | null {
  const r = radiusOf(p) * (1 + TOLERANCE);
  let prev = distance(p, fixes[from]);
  if (prev <= r) return { point: index, fix: from, time: Math.max(fixes[from].t, notBefore) };

  for (let k = from + 1; k < fixes.length; k++) {
    const d = distance(p, fixes[k]);
    if (d <= r) {
      return { point: index, fix: k, time: Math.max(crossTime(fixes[k - 1], fixes[k], prev, d, r), notBefore) };
    }

    prev = d;
  }

  return null;
}

/** First crossing of the goal line at or after fix `from`. */
function tagLine(fixes: Fix[], line: [LatLon, LatLon], index: number, from: number, notBefore: number): TaskTag | null {
  for (let k = from + 1; k < fixes.length; k++) {
    const t = segmentHit(fixes[k - 1], fixes[k], line[0], line[1]);
    if (t !== null) {
      return { point: index, fix: k, time: Math.max(fixes[k - 1].t + t * (fixes[k].t - fixes[k - 1].t), notBefore) };
    }
  }

  return null;
}

/**
 * Unofficial score of one flight against a task, in the spirit of the CIVL GAP rules.
 * Times are real fix times. Nothing after the goal deadline counts.
 * The start crossing uses the exact radius, tags use the radius plus the tolerance.
 * Gates and the deadline are placed around the takeoff of the track.
 */
export function scoreTaskFlight(fixes: Fix[], points: TaskPoint[], task: TaskMeta): TaskFlightResult {
  if (fixes.length === 0 || points.length < 2) return { ...NONE, tags: [] };

  const takeoff = takeoffTime(fixes);
  const deadline = deadlineTime(task, takeoff);
  const flown = deadline === null ? fixes : fixes.filter((f) => f.t <= deadline);
  if (flown.length === 0) return { ...NONE, tags: [] };

  const last = points.length - 1;
  // Anywhere else a takeoff counts like any point, the route has nothing after the last one.
  const take = points[0].type === 'takeoff' ? 0 : -1;
  const sss = task.sss ? points.findIndex((p) => p.type === 'sss') : -1;
  const tags: TaskTag[] = [];
  let startTime = flown[0].t;
  let gate: number | null = null;
  // First point still to tag and the fix to search from.
  let next = take === 0 ? 1 : 0;
  let from = 0;

  if (task.sss && sss >= 0) {
    const gates = gateTimes(task, takeoff).sort((a, b) => a - b);
    const crossings = startCrossings(flown, points[sss], sss, task.sss.direction === 'exit', gates[0] ?? -Infinity);
    if (crossings.length === 0) return { ...NONE, tags: [] };

    // A restart counts until the pilot tags the next point.
    const after =
      sss + 1 > last ? null : tagCylinder(flown, points[sss + 1], sss + 1, crossings[0].fix, crossings[0].time);
    const valid = crossings.filter((c) => after === null || c.time < after.time);
    const start = valid.at(-1) ?? crossings[0];
    // Not findLast: igc-xc-score brings a package that replaces it with one that returns an index.
    gate = task.sss.type === 'race' ? (gates.filter((g) => g <= start.time).at(-1) ?? null) : null;
    startTime = gate ?? start.time;
    tags.push(start);
    next = sss + 1;
    from = start.fix;
  }

  const line = task.goal.type === 'line' ? goalLine(points, task) : null;
  for (let i = next; i <= last; i++) {
    if (i === take) continue;

    const prev = tags.at(-1);
    const tag =
      i === last && line
        ? tagLine(flown, line, i, prev?.fix ?? from, prev?.time ?? -Infinity)
        : tagCylinder(flown, points[i], i, prev?.fix ?? from, prev?.time ?? -Infinity);
    if (!tag) break;

    tags.push(tag);
  }

  const lastTag = tags.at(-1)?.point ?? -1;
  const ess = points.findIndex((p) => p.type === 'ess');
  const essTag = tags.find((t) => t.point === ess);
  const goalTag = tags.find((t) => t.point === last);
  const route = optimiseTaskRoute(points, task);

  return {
    started: true,
    startTime,
    gate,
    tags,
    essTime: essTag?.time ?? null,
    goalTime: goalTag?.time ?? null,
    inGoal: Boolean(goalTag),
    speedTime: essTag ? essTag.time - startTime : null,
    distance: goalTag ? route.distance : flownDistance(flown, tags.at(-1)?.fix ?? 0, Math.max(lastTag, take), route),
    lastTag
  };
}

/** Progress of a search for the fix closest to a target. Keep it to continue the search with later fixes. */
export interface WayScan {
  /** Next fix index to look at. */
  next: number;
  best: number;
  lastT: number;
}

export const newScan = (from: number): WayScan => ({ next: from, best: Infinity, lastT: -Infinity });

/** Lengths of the legs of an optimised path, the first is 0. */
export const legsOf = (path: LatLon[]): number[] => path.map((p, i) => (i ? distance(path[i - 1], p) : 0));

/** Advances `scan` over the fixes before index `to`, sampled every 10 s, towards the point `target`. */
export function scanFixes(fixes: Fix[], to: number, target: LatLon, scan: WayScan): void {
  for (; scan.next < to; scan.next++) {
    const f = fixes[scan.next];
    if (f.t - scan.lastT < SAMPLE_MS) continue;

    scan.lastT = f.t;
    scan.best = Math.min(scan.best, distance(f, target));
  }
}

/**
 * Task distance minus the least way left to the goal, given the closest approach `best` to the next optimised touch point.
 * `at` is the last reached point, -1 for none.
 */
export function wayDone(route: { distance: number }, legs: number[], at: number, best: number): number {
  const behind = legs.slice(0, at + 1).reduce((s, d) => s + d, 0);
  // Way from the next optimised touch point on to the goal.
  const rest = legs.slice(at + 2).reduce((s, d) => s + d, 0);

  return Math.min(route.distance, Math.max(behind, route.distance - rest - best));
}

/** Task distance flown over the fixes after the last tag. `at` is the last reached point, -1 for none. */
function flownDistance(fixes: Fix[], fromFix: number, at: number, route: { path: LatLon[]; distance: number }): number {
  const scan = newScan(fromFix);
  scanFixes(fixes, fixes.length, route.path[at + 1], scan);

  return wayDone(route, legsOf(route.path), at, scan.best);
}
