import { distance } from '@linogics/updraft-analysis/domain/geo';
import { DEFAULT_TASK, type TaskMeta, type TaskPoint } from '@linogics/updraft-analysis/task/model';
import type { XcScore } from '@linogics/updraft-analysis/xc/types';

import { DEFAULT_SPEED } from '#lib/domain/route';
import type { WalkLeg } from '#lib/planner/paths';

import { glide } from './glide.svelte';
import { xcPrefs } from './xcPrefs.svelte';

/** Route state of the planner, shared by the page and its panels. Points are replaced, never changed in place. */
export class PlanState {
  points = $state.raw<TaskPoint[]>([]);
  /** The route while a point is dragged on the map, null otherwise. Not part of the undo history. */
  drag = $state.raw<TaskPoint[] | null>(null);
  task = $state.raw<TaskMeta>(DEFAULT_TASK);
  selected = $state<number | null>(null);
  /** Counts the selections, so selecting the same point again is seen. */
  picks = $state(0);
  /** km/h */
  speed = $state(DEFAULT_SPEED);
  score = $state<XcScore | null>(null);
  scoring = $state(false);

  /** Id of the saved plan being edited, null for a draft. */
  openId = $state<string | null>(null);
  name = $state('');
  note = $state('');
  /** Planned flight date, YYYY-MM-DD or empty. */
  date = $state('');
  /** The values as last saved or opened, compared with `snapshot`. */
  baseline = $state<string | null>(null);

  /** Everything a saved plan keeps, as one comparable string. */
  snapshot = $derived(
    JSON.stringify([
      this.points,
      this.task,
      this.speed,
      xcPrefs.league,
      glide.inputs,
      glide.polar,
      glide.start,
      this.name,
      this.note,
      this.date
    ])
  );
  /** A draft is never dirty, its route lives in the URL. */
  dirty = $derived(this.openId !== null && this.baseline !== this.snapshot);

  legs = $derived(this.points.slice(1).map((p, i) => distance(this.points[i], p)));
  total = $derived(this.legs.reduce((a, b) => a + b, 0));

  /** The walked legs of `points`, null for a flown one. Null legs mean that the terrain did not load. Never saved. */
  walkData = $state.raw<{ points: TaskPoint[]; legs: (WalkLeg | null)[] | null }>();
  /** Undefined while the walked legs load or when they cannot. */
  walks = $derived(this.walkData?.points === this.points ? (this.walkData.legs ?? undefined) : undefined);
  /** The route with the path of each walked leg, for the map and the exports. */
  pathPoints = $derived(
    this.points.map((p, i) => {
      const line = i ? this.walks?.[i - 1]?.line : null;
      return line ? { ...p, via: line.slice(1, -1) } : p;
    })
  );

  /** Replaces the route. The page history makes it undoable. */
  commit(next: TaskPoint[], task?: TaskMeta) {
    this.points = next;
    if (task) this.task = task;
    this.selected = null;
  }

  setTask(next: TaskMeta) {
    this.task = next;
  }
}
