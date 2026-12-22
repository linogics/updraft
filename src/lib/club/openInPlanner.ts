import { goto } from '$app/navigation';

import { savedPlans } from '#lib/plan/savedPlans.svelte';

import { type RouteData, routeName } from './routes';

/** Opens a route of the club as an unsaved draft. Leaving a changed plan asked before the club page opened. */
export function openInPlanner(name: string, route: RouteData) {
  savedPlans.pending = { ...route, name: routeName(name) };
  void goto('/plan');
}
