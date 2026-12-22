import { m } from '#lib/paraglide/messages';
import { QuotaError } from '#lib/sync/api/http';

import { clubError } from './errors';
import { repeatable } from './repeatable';

export interface ShareApi {
  shareClubRoute(clubId: string, id: string, name: string, data: object): Promise<void>;
}

export const shareError = (e: unknown): string => (e instanceof QuotaError ? m.club_route_full() : clubError(e));

/** Shares routes. A retry of the same content keeps its id, so a lost answer does not share the route twice. */
export const routeSharer = (api: () => ShareApi) =>
  repeatable((id, clubId: string, name: string, data: object) => api().shareClubRoute(clubId, id, name, data));
