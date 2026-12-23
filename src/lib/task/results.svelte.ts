import { type TaskMeta, type TaskPoint } from '@linogics/updraft-analysis/task/model';
import { takeoffTime } from '@linogics/updraft-analysis/domain/takeoffLanding';
import { scoreTaskFlight, type TaskFlightResult } from '@linogics/updraft-analysis/task/scoring';

import { nameOf } from '#lib/domain/task';
import type { LoadedFlight } from '#lib/state/studio.svelte';

import { type GapPilot, type GapResult, scoreGap } from './gap';
import { gapPilot, gapTask } from './gapInput';
import { studioTask } from './studioTask.svelte';

/** A reached task point of a visible pilot, placed on the track. */
export interface TagFlag {
  id: string;
  color: string;
  /** Name of the task point. */
  name: string;
  lat: number;
  lon: number;
  /** Altitude of the fix, metres, without the 3D correction. */
  alt: number;
  /** Real time of the crossing. */
  time: number;
  /** Shift from real time to the playback clock. */
  offset: number;
}

export interface RankedResult {
  /** Flight id. */
  id: string;
  result: TaskFlightResult;
  /** 1-based place, null for a pilot who did not start. */
  rank: number | null;
  /** GAP total points, null without a result. */
  points: number | null;
}

/** Pilots in goal first by speed section time then goal time, then the others by distance. Pilots who did not start come last. */
export function compareResults(a: TaskFlightResult, b: TaskFlightResult): number {
  const group = (r: TaskFlightResult) => (r.inGoal ? 0 : r.started ? 1 : 2);
  if (group(a) !== group(b)) return group(a) - group(b);

  if (group(a) === 0) {
    const key = (r: TaskFlightResult) => [r.speedTime ?? Infinity, r.goalTime ?? Infinity];
    const [ka, kb] = [key(a), key(b)];
    return (ka[0] === kb[0] ? 0 : ka[0] - kb[0]) || ka[1] - kb[1];
  }

  return b.distance - a.distance;
}

/**
 * Task results of the loaded flights against the studio task.
 * Nothing is scored until something reads `results` or `ranking`, and a flight is only scored again when the task changes.
 */
export class TaskResults {
  private cache = new WeakMap<object, { points: TaskPoint[]; task: TaskMeta; result: TaskFlightResult }>();
  private gapCache = new WeakMap<object, { points: TaskPoint[]; task: TaskMeta; pilot: GapPilot }>();

  constructor(private flights: () => LoadedFlight[]) {}

  /** Result per flight id. Empty without a task. */
  readonly results = $derived.by(() => {
    // Built and read within one run, so it needs no reactivity.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const out = new Map<string, TaskFlightResult>();
    const task = studioTask.value;
    if (!task) return out;

    for (const f of this.flights()) {
      let hit = this.cache.get(f.source);
      // GAP parameters change the value but not the points and the task, so they do not score the flights again.
      if (hit?.points !== task.points || hit.task !== task.task) {
        const { fixes } = f.source;
        hit = {
          points: task.points,
          task: task.task,
          result: scoreTaskFlight(fixes, task.points, task.task)
        };
        this.cache.set(f.source, hit);
      }

      out.set(f.flight.id, hit.result);
    }

    return out;
  });

  /** GAP points of the loaded flights, null without a task or flights. Scored when read, and again when the task, the parameters or the flights change. */
  readonly gap = $derived.by((): GapResult | null => {
    const task = studioTask.value;
    const route = studioTask.route;
    const flights = this.flights();
    if (!task || !route || !flights.length) return null;

    const pilots = flights.map((f) => {
      let hit = this.gapCache.get(f.source);
      if (hit?.points !== task.points || hit.task !== task.task) {
        const result = this.results.get(f.flight.id)!;
        hit = {
          points: task.points,
          task: task.task,
          pilot: gapPilot(f.flight.id, f.source.fixes, result, route, task.points, task.task)
        };
        this.gapCache.set(f.source, hit);
      }

      return hit.pilot;
    });
    const takeoff = Math.min(...flights.map((f) => takeoffTime(f.source.fixes)));

    return scoreGap(
      pilots,
      gapTask(route, task.points, task.task, [...this.results.values()], takeoff),
      studioTask.gap
    );
  });

  /** Best first. Pilots who started rank by GAP points, then the others. */
  readonly ranking = $derived.by((): RankedResult[] => {
    // Built and read within one run, so it needs no reactivity.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const points = new Map(this.gap?.pilots.map((p) => [p.id, p.total]));
    const sorted = [...this.results].sort(
      (a, b) =>
        Number(b[1].started) - Number(a[1].started) ||
        (points.get(b[0]) ?? 0) - (points.get(a[0]) ?? 0) ||
        compareResults(a[1], b[1])
    );
    let place = 0;

    return sorted.map(([id, result]) => ({
      id,
      result,
      rank: result.started ? ++place : null,
      points: points.get(id) ?? null
    }));
  });

  /** Tags of the visible pilots, for the flags on the track. */
  readonly flags = $derived.by((): TagFlag[] => {
    const task = studioTask.value;
    return this.flights()
      .filter((f) => f.visible)
      .flatMap((f) =>
        (this.results.get(f.flight.id)?.tags ?? []).map((t) => {
          const fix = f.source.fixes[t.fix];
          return {
            id: f.flight.id,
            color: f.color,
            name: nameOf(task!.points[t.point], t.point),
            lat: fix.lat,
            lon: fix.lon,
            alt: fix.alt,
            time: t.time,
            offset: f.timeOffset
          };
        })
      );
  });

  resultOf(id: string): TaskFlightResult | undefined {
    return this.results.get(id);
  }
}
