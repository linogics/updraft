import type { TaskPoint } from '@linogics/updraft-analysis/task/model';

import type { TripPlan } from '#lib/planner/hikeFly';

/** The hike and fly mode of the planner page, shared by its panel and the map. */
export class HikeFlyState {
  on = $state(false);
  /** The plan on the map, null after it became the route. */
  shown = $state.raw<TripPlan | null>(null);
  /** Counts the changes on the map that ask for a new search. */
  asked = $state(0);
  private applied = $state.raw<{ route: TaskPoint[]; own: TaskPoint[] } | null>(null);

  /** The points of the pilot. While the route is an applied plan these are the ones it was made from. */
  own(points: TaskPoint[]): TaskPoint[] {
    return this.applied?.route === points ? this.applied.own : points;
  }

  apply(route: TaskPoint[], own: TaskPoint[]) {
    this.applied = { route, own };
    this.shown = null;
  }
}
