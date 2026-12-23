import { distance, type LatLon } from '@linogics/updraft-analysis/domain/geo';
import type { Fix } from '@linogics/updraft-analysis/domain/model';
import { takeoffTime } from '@linogics/updraft-analysis/domain/takeoffLanding';
import type { TaskMeta, TaskPoint } from '@linogics/updraft-analysis/task/model';
import { deadlineTime, gateTimes } from '@linogics/updraft-analysis/task/model';
import { legsOf, type TaskFlightResult } from '@linogics/updraft-analysis/task/scoring';

import type { GapPilot, GapTask, LeadStep } from './gap';

/** Fixes closer together than this are skipped in the leading graph, ms. */
const SAMPLE_MS = 10_000;

type Route = { path: LatLon[]; distance: number };

/** Metres along the route from the start touch point to the end of the speed section, 0 without both. */
export function speedDistance(route: Route, points: TaskPoint[]): number {
  const sss = points.findIndex((p) => p.type === 'sss');
  const ess = points.findIndex((p) => p.type === 'ess');

  return sss < 0 || ess <= sss
    ? 0
    : legsOf(route.path)
        .slice(sss + 1, ess + 1)
        .reduce((s, d) => s + d, 0);
}

/**
 * The leading graph of one flight: the way left to the end of the speed section from the start on, kept only where it gets shorter.
 * Distances run along the optimised route like the task distance of the result, and fixes are sampled every 10 s.
 */
export function leadSteps(
  fixes: Fix[],
  result: TaskFlightResult,
  route: Route,
  points: TaskPoint[],
  deadline: number | null
): LeadStep[] {
  const sss = points.findIndex((p) => p.type === 'sss');
  const ess = points.findIndex((p) => p.type === 'ess');
  const start = result.tags[0];
  if (!result.started || sss < 0 || ess <= sss || start?.point !== sss) return [];

  const legs = legsOf(route.path);
  // Way from the touch point `i` to the touch point of the end of speed section.
  const rest = (i: number) => legs.slice(i + 1, ess + 1).reduce((s, d) => s + d, 0);
  const total = rest(sss);
  const steps: LeadStep[] = [];
  let low = total;
  let at = sss;
  let tag = 1;
  let last = -Infinity;

  for (let k = start.fix; k < fixes.length; k++) {
    const f = fixes[k];
    if (deadline !== null && f.t > deadline) break;

    while (tag < result.tags.length && result.tags[tag].time <= f.t) at = result.tags[tag++].point;

    if (at >= ess) break;
    if (f.t - last < SAMPLE_MS) continue;

    last = f.t;
    const togo = Math.min(total, distance(f, route.path[at + 1]) + rest(at + 1));
    if (togo < low) {
      low = togo;
      steps.push({ t: f.t, togo });
    }
  }

  if (result.essTime !== null) steps.push({ t: result.essTime, togo: 0 });

  return steps;
}

/** One flight as GAP needs it. */
export function gapPilot(
  id: string,
  fixes: Fix[],
  result: TaskFlightResult,
  route: Route,
  points: TaskPoint[],
  task: TaskMeta
): GapPilot {
  const deadline = deadlineTime(task, takeoffTime(fixes));
  const lastFix = fixes.findLast((f) => deadline === null || f.t <= deadline)?.t ?? fixes[0].t;

  return {
    id,
    started: result.started,
    distance: result.distance,
    inGoal: result.inGoal,
    reachedEss: result.essTime !== null,
    speedTime: result.speedTime,
    endTime: result.essTime ?? lastFix,
    steps: leadSteps(fixes, result, route, points, deadline)
  };
}

/** The task side of GAP. Gates and deadline go by `takeoffMs`, the earliest takeoff of the flights. */
export function gapTask(
  route: Route,
  points: TaskPoint[],
  task: TaskMeta,
  results: TaskFlightResult[],
  takeoffMs: number
): GapTask {
  const starts = results.flatMap((r) => (r.startTime === null ? [] : [r.startTime]));
  const gates = task.sss?.type === 'race' ? gateTimes(task, takeoffMs) : [];

  return {
    distance: route.distance,
    speedDistance: speedDistance(route, points),
    firstStart: gates.length ? Math.min(...gates) : starts.length ? Math.min(...starts) : null,
    deadline: deadlineTime(task, takeoffMs)
  };
}
