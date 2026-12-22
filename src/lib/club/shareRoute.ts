import { Code } from '@connectrpc/connect';

import { m } from '#lib/paraglide/messages';
import { ApiError, QuotaError } from '#lib/sync/api/http';

import { clubError } from './errors';

export interface ShareApi {
  shareClubRoute(clubId: string, id: string, name: string, data: object): Promise<void>;
}

export const shareError = (e: unknown): string => (e instanceof QuotaError ? m.club_route_full() : clubError(e));

/** Shares routes. A retry of the same content keeps its id, so a lost answer does not share the route twice. */
export function routeSharer(api: () => ShareApi) {
  let attempt = { content: '', id: '' };

  const send = (clubId: string, name: string, data: object) => api().shareClubRoute(clubId, attempt.id, name, data);

  return async (clubId: string, name: string, data: object) => {
    const content = JSON.stringify([clubId, name, data]);
    // Kept after a success too, so a second click repeats the share.
    if (attempt.content !== content) attempt = { content, id: crypto.randomUUID() };

    try {
      await send(clubId, name, data);
    } catch (e) {
      // Another route has the id, for example of the account signed in before.
      if (!(e instanceof ApiError && e.code === Code.AlreadyExists)) throw e;
      attempt.id = crypto.randomUUID();
      await send(clubId, name, data);
    }
  };
}
