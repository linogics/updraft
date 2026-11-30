import type { LoadedFlight } from '#lib/state/studio.svelte';

import { scoreTaskFlight, type TaskFlightResult } from './scoring';
import { studioTask, type StudioTaskValue } from './studioTask.svelte';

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

  resultOf(id: string): TaskFlightResult | undefined {
    return this.results.get(id);
  }
}
