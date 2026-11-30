import { readXctsk } from '#lib/domain/task';
import type { PlanState } from '#lib/state/plan.svelte';

/** Replaces the route and the task settings with an XCTrack task file. Throws an error with a message for the user. */
export async function importXctsk(plan: PlanState, file: File): Promise<number> {
  const { points, task } = readXctsk(await file.text());
  plan.commit(points, task);

  return points.length;
}
