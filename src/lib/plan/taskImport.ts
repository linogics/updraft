import { readXctsk } from '#lib/domain/task';
import type { PlanState } from '#lib/state/plan.svelte';

/** Replaces the route and the task settings with an XCTrack task, as a file text or a QR text. Throws an error with a message for the user. */
export function importTaskText(plan: PlanState, text: string): number {
  const { points, task } = readXctsk(text);
  plan.commit(points, task);

  return points.length;
}

/** Same as `importTaskText` for an XCTrack task file. */
export async function importXctsk(plan: PlanState, file: File): Promise<number> {
  return importTaskText(plan, await file.text());
}
