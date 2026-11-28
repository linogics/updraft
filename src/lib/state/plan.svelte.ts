import { distance, type LatLon } from '#lib/domain/geo';
import { DEFAULT_SPEED } from '#lib/domain/route';
import type { XcScore } from '#lib/xc/types';

import { glide } from './glide.svelte';
import { xcPrefs } from './xcPrefs.svelte';

/** Route state of the planner, shared by the page and its panels. Points are replaced, never changed in place. */
export class PlanState {
  points = $state.raw<LatLon[]>([]);
  history = $state.raw<LatLon[][]>([]);
  selected = $state<number | null>(null);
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
      this.speed,
      xcPrefs.league,
      glide.inputs,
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

  /** Replaces the route and remembers the old one for undo. */
  commit(next: LatLon[]) {
    this.history = [...this.history, this.points];
    this.points = next;
    this.selected = null;
  }

  undo() {
    this.points = this.history.at(-1) ?? this.points;
    this.history = this.history.slice(0, -1);
    this.selected = null;
  }
}
