import { nameOf } from '#lib/domain/task';
import type { LoadedFlight } from '#lib/state/studio.svelte';

import { scoreTaskFlight, type TaskFlightResult } from './scoring';
import { studioTask, type StudioTaskValue } from './studioTask.svelte';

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
  private cache = new WeakMap<object, { task: StudioTaskValue; result: TaskFlightResult }>();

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
      if (hit?.task !== task) {
        const { fixes } = f.source;
        hit = { task, result: scoreTaskFlight(fixes, task.points, task.task, fixes[0].t) };
        this.cache.set(f.source, hit);
      }

      out.set(f.flight.id, hit.result);
    }

    return out;
  });

  /** Best first. */
  readonly ranking = $derived.by((): RankedResult[] => {
    const sorted = [...this.results].sort((a, b) => compareResults(a[1], b[1]));
    let place = 0;

    return sorted.map(([id, result]) => ({ id, result, rank: result.started ? ++place : null }));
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
