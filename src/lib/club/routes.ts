import { LONE_SURROGATE } from '@linogics/updraft-analysis/task/model';

import { parseSavedPlan, type SavedPlan } from '#lib/plan/saved';

/** The part of a saved plan a club sees, see ClubRoute.data in the server spec. */
export type RouteData = Pick<SavedPlan, 'points' | 'task' | 'speed' | 'league'>;

/** The longest name the server takes, in characters. */
const MAX_ROUTE_NAME = 100;

export const routeName = (name: string): string =>
  [...name.replace(LONE_SURROGATE, '').trim()].slice(0, MAX_ROUTE_NAME).join('');

export const routeData = ({ points, task, speed, league }: RouteData): RouteData => ({ points, task, speed, league });

/** Data of another pilot, checked like a stored plan. Null when it is broken or has no point. */
export function parseRoute(raw: unknown): RouteData | null {
  if (typeof raw !== 'object' || raw === null) return null;

  // The fields a shared route never has get empty values, so the plan parser can check the rest.
  const { points, task, speed, league } = raw as Record<string, unknown>;
  const glide = { altitude: 0, ld: 0, airspeed: 0, windSpeed: 0, windFrom: 0, margin: 0 };
  const rest = { id: 'shared', name: '', glide, start: null, note: '', date: '', createdAt: 0, updatedAt: 0 };
  const plan = parseSavedPlan({ ...rest, points, task, speed, league });
  return plan?.points.length ? routeData(plan) : null;
}
