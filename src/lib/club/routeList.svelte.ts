import type { ClubRoute, ClubRoutePage } from '#lib/sync/api/http';

import { clubError } from './errors';
import { parseRoute, type RouteData } from './routes';

export type RouteRow = ClubRoute & { route: RouteData | null };

export interface RouteApi {
  listClubRoutes(clubId: string, pageToken: string): Promise<ClubRoutePage>;
  deleteClubRoute(clubId: string, id: string): Promise<void>;
}

/** The routes of one club, page by page. Another club gets another list, so a late page lands in the old one. */
export class RouteList {
  rows = $state.raw<RouteRow[]>([]);
  next = $state('');
  loaded = $state(false);
  busy = $state(false);
  error = $state('');

  constructor(
    readonly clubId: string,
    private api: () => RouteApi
  ) {}

  async more(token = '') {
    this.busy = true;
    this.error = '';

    try {
      const page = await this.api().listClubRoutes(this.clubId, token);
      const rows = [...this.rows, ...page.items.map((r) => ({ ...r, route: parseRoute(r.data) }))];
      // A route added meanwhile can push one to the next page again, and the view keys rows by id.
      this.rows = Object.values(Object.fromEntries(rows.map((r) => [r.id, r])));
      this.next = page.next;
      this.loaded = true;
    } catch (e) {
      this.error = clubError(e);
    } finally {
      this.busy = false;
    }
  }

  async remove(id: string) {
    this.error = '';
    try {
      await this.api().deleteClubRoute(this.clubId, id);
      this.rows = this.rows.filter((r) => r.id !== id);
    } catch (e) {
      this.error = clubError(e);
    }
  }
}
