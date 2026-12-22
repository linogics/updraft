import { distance, type LatLon } from '@linogics/updraft-analysis/domain/geo';
import type { Fix } from '@linogics/updraft-analysis/domain/model';
import { radiusOf, type TaskPoint } from '@linogics/updraft-analysis/task/model';
import {
  legsOf,
  newScan,
  scanFixes,
  type TaskFlightResult,
  wayDone,
  type WayScan
} from '@linogics/updraft-analysis/task/scoring';

import { indexAt, positionAt } from '#lib/domain/timeline';

type LiveStatus = 'before-takeoff' | 'not-started' | 'racing' | 'ess' | 'goal' | 'landed';

/** Where one pilot is on the task at one moment. Distances are metres, times epoch ms or ms durations. */
export interface LiveStanding {
  status: LiveStatus;
  /** Index of the next point to reach, null in goal or when none is left. */
  nextPoint: number | null;
  /** Way to the edge of the next cylinder, 0 when inside. */
  toNext: number | null;
  /** Way along the optimised route, 0 in goal. */
  toGoal: number | null;
  /** Task distance done, never goes down over time. Ends at the distance of the result. */
  progress: number;
  /** Time since the start, frozen at the end of the speed section. */
  speedTime: number | null;
  essTime: number | null;
  goalTime: number | null;
}

/** Search state of one pilot, lets playing forward continue instead of rescanning the flight. */
export interface LiveMemo {
  at: number;
  fromFix: number;
  scan: WayScan;
}

/**
 * Standing of one flight at the real time `realTime`. Only tags reached by then count.
 * Pass the same `memo` object for every call about one flight to keep the cost low while time moves forward.
 */
export function liveStanding(
  fixes: Fix[],
  result: TaskFlightResult,
  route: { path: LatLon[]; distance: number },
  points: TaskPoint[],
  realTime: number,
  memo: LiveMemo = { at: -2, fromFix: -1, scan: newScan(0) }
): LiveStanding {
  const last = points.length - 1;
  const take = points.findIndex((p) => p.type === 'takeoff');
  const sss = points.findIndex((p) => p.type === 'sss');
  const counted = result.tags.filter((t) => t.time <= realTime);
  const tip = counted.at(-1);
  const goalTime = tip?.point === last && result.inGoal ? tip.time : null;
  const ess = points.findIndex((p) => p.type === 'ess');
  const essTime = counted.find((t) => t.point === ess)?.time ?? null;
  const started = result.started && (result.tags[0]?.point !== sss || counted.length > 0);
  const base = { nextPoint: null, toNext: null, toGoal: null, speedTime: null, essTime, goalTime };

  if (realTime < fixes[0].t) return { ...base, status: 'before-takeoff', progress: 0 };

  if (goalTime !== null) {
    return {
      ...base,
      status: 'goal',
      toGoal: 0,
      progress: route.distance,
      speedTime: essTime === null ? null : essTime - result.startTime!
    };
  }

  const at = Math.max(tip?.point ?? -1, take);
  const pos = positionAt(fixes, realTime);
  const legs = legsOf(route.path);
  const toGoal = distance(pos, route.path[at + 1]) + legs.slice(at + 2).reduce((s, d) => s + d, 0);
  let next = at + 1;
  if (next === take) next++;

  const landed = realTime >= fixes[fixes.length - 1].t;
  let progress = 0;
  if (started) {
    const fromFix = tip?.fix ?? 0;
    const to = indexAt(fixes, realTime) + 1;
    // Time moved back or the search target changed, so start again.
    if (memo.at !== at || memo.fromFix !== fromFix || memo.scan.next > to) {
      memo.at = at;
      memo.fromFix = fromFix;
      memo.scan = newScan(fromFix);
    }

    scanFixes(fixes, to, route.path[at + 1], memo.scan);
    // The final distance stops at the goal deadline, the live value must not pass it.
    progress = Math.min(wayDone(route, legs, at, memo.scan.best), result.distance);
  }

  return {
    ...base,
    status: landed ? 'landed' : !started ? 'not-started' : essTime !== null ? 'ess' : 'racing',
    nextPoint: next <= last ? next : null,
    toNext: next <= last ? Math.max(0, distance(pos, points[next]) - radiusOf(points[next])) : null,
    toGoal,
    progress,
    speedTime: !started ? null : (essTime ?? Math.min(realTime, fixes[fixes.length - 1].t)) - result.startTime!
  };
}

const group = (s: LiveStanding) =>
  s.goalTime !== null
    ? 0
    : s.essTime !== null
      ? 1
      : s.status === 'racing' || (s.status === 'landed' && s.progress > 0)
        ? 2
        : 3;

/** Best first: goal by goal time, then ESS by ESS time, then by task distance done, then pilots who did not start. */
export function liveRanking<T extends LiveStanding>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const [ga, gb] = [group(a), group(b)];
    if (ga !== gb) return ga - gb;

    return ga === 0
      ? a.goalTime! - b.goalTime!
      : ga === 1
        ? a.essTime! - b.essTime! || b.progress - a.progress
        : b.progress - a.progress;
  });
}
