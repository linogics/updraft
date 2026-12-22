import type { TaskPoint } from '@linogics/updraft-analysis/task/model';
import { MAX_ROUTE_POINTS } from '@linogics/updraft-analysis/task/model';

import { keepWalk, readWalk, withWalk } from '#lib/domain/walk';
import type { PlanEvent, PlanService } from '#lib/plugins/api';
import { planSchema } from '#lib/plugins/coreSchemas';
import { eventsOf } from '#lib/plugins/events.svelte';
import { services } from '#lib/plugins/services';
import type { PlanState } from '#lib/state/plan.svelte';
import { unitPrefs } from '#lib/state/units.svelte';
import { xcPrefs } from '#lib/state/xcPrefs.svelte';
import type { Units } from '#lib/ui/units';
import { leagueOf, leagues as allLeagues } from '#lib/xc/leagues';

export type { PlanService };

export const PLAN_SERVICE = 'updraft/plan@1';

/** A frozen copy of the public fields of a route point. */
const routePoint = (p: TaskPoint) => Object.freeze(withWalk({ lat: p.lat, lon: p.lon }, p.walk));

/** Provides `updraft/plan@1` for as long as the planner is open. Returns the unregister function. */
export function providePlanService(
  plan: Pick<PlanState, 'points' | 'drag' | 'selected' | 'picks' | 'total' | 'speed' | 'date'>,
  { commit }: { commit: (next: TaskPoint[]) => void }
) {
  return services.provide(
    PLAN_SERVICE,
    (): PlanService => {
      let src: unknown;
      let points: ReturnType<PlanService['points']> = [];
      let draftSrc: unknown;
      let draft: ReturnType<PlanService['points']> = [];
      let unitsSrc: Units | undefined;
      let units: Readonly<Units>;

      let leaguesSrc: unknown;
      let leagueList: readonly Readonly<{ id: string; label: string }>[] = [];

      const on = eventsOf<PlanEvent>(PLAN_SERVICE, {
        route: () => void plan.points,
        draft: () => void (plan.drag ?? plan.points),
        select: () => void [plan.selected, plan.picks],
        speed: () => void plan.speed,
        date: () => void plan.date,
        units: () => void unitPrefs.units,
        league: () => void xcPrefs.league
      });

      const current = () => {
        if (src !== plan.points) {
          src = plan.points;
          points = Object.freeze(plan.points.map(routePoint));
        }

        return points;
      };

      return Object.freeze<PlanService>({
        on,
        points: current,
        draft() {
          if (!plan.drag) return current();

          if (draftSrc !== plan.drag) {
            draftSrc = plan.drag;
            draft = Object.freeze(plan.drag.map(routePoint));
          }

          return draft;
        },
        selected: () => plan.selected,
        distance: () => plan.total,
        speed: () => plan.speed,
        date: () => plan.date,
        units() {
          if (unitsSrc !== unitPrefs.units) {
            unitsSrc = unitPrefs.units;
            units = Object.freeze({ ...unitsSrc });
          }

          return units;
        },
        setRoute(input) {
          if (!Array.isArray(input)) throw new Error('Route must be an array of points.');

          if (input.length > MAX_ROUTE_POINTS) {
            throw new Error(`Route has more than ${MAX_ROUTE_POINTS} points.`);
          }

          const next = input.map((p: unknown, i): TaskPoint => {
            const { lat, lon, walk } = (typeof p === 'object' && p !== null ? p : {}) as Record<string, unknown>;
            if (typeof lat !== 'number' || !(lat >= -90 && lat <= 90)) {
              throw new Error(`Point ${i} needs a finite lat between -90 and 90.`);
            }

            if (typeof lon !== 'number' || !(lon >= -180 && lon <= 180)) {
              throw new Error(`Point ${i} needs a finite lon between -180 and 180.`);
            }

            return { lat, lon, ...readWalk(walk, i) };
          });

          commit(keepWalk(next, plan.points));
        },
        league: () => xcPrefs.league,
        leagues() {
          if (leaguesSrc !== allLeagues()) {
            leaguesSrc = allLeagues();
            leagueList = Object.freeze(allLeagues().map((l) => Object.freeze({ id: l.id, label: l.label })));
          }

          return leagueList;
        },
        setLeague(id) {
          const league = leagueOf(id);
          if (!league) throw new Error(`Unknown league "${id}".`);
          if (league.id !== xcPrefs.league) xcPrefs.set(league.id);
        }
      });
    },
    'updraft',
    planSchema
  );
}

export const PLAN_STATE_SERVICE = 'updraft/plan-state@1';

/** Provides the live `PlanState` to bundled plugins. `ctx.use` refuses it for any other plugin. */
export function providePlanState(plan: PlanState) {
  return services.provide(PLAN_STATE_SERVICE, () => plan, 'updraft');
}
