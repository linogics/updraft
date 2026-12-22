import { m } from '#lib/paraglide/messages';
import { QuotaError } from '#lib/sync/api/http';

import { clubError } from './errors';

export interface ShareApi {
  shareClubRoute(clubId: string, id: string, name: string, data: object): Promise<void>;
}

export const shareError = (e: unknown): string => (e instanceof QuotaError ? m.club_route_full() : clubError(e));

/** Shares routes. A retry of the same content keeps its id, so a lost answer does not share the route twice. */
export function routeSharer(api: () => ShareApi) {
  let attempt = { content: '', id: '' };

  return async (clubId: string, name: string, data: object) => {
    const content = JSON.stringify([clubId, name, data]);
    if (attempt.content !== content) attempt = { content, id: crypto.randomUUID() };
    await api().shareClubRoute(clubId, attempt.id, name, data);
    attempt = { content: '', id: '' };
  };
}
