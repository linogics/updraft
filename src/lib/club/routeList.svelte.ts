import type { ClubRoute, ClubRoutePage } from '#lib/sync/api/http';

import { PagedList } from './pagedList.svelte';
import { parseRoute, type RouteData } from './routes';

export type RouteRow = ClubRoute & { route: RouteData | null };

export interface RouteApi {
  listClubRoutes(clubId: string, pageToken: string): Promise<ClubRoutePage>;
  deleteClubRoute(clubId: string, id: string): Promise<void>;
}

/** The routes of one club, each with its checked route. */
export class RouteList extends PagedList<RouteRow> {
  constructor(clubId: string, api: () => RouteApi) {
    super(
      async (token) => {
        const page = await api().listClubRoutes(clubId, token);
        return { items: page.items.map((r) => ({ ...r, route: parseRoute(r.data) })), next: page.next };
      },
      (id) => api().deleteClubRoute(clubId, id)
    );
  }
}
