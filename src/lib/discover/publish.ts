// What the publish action of the studio may do. Public ids belong to the server they came from.
import type { Flight } from '@linogics/updraft-analysis/domain/model';

import type { DiscoverFilter, PublicFlightPage } from '../sync/api/http';
import { findPublic, trackBox } from './scene';

/** The flight has no public copy on this server. */
export class NotPublic extends Error {
  constructor(readonly flight: Flight) {
    super(flight.id);
  }
}

/**
 * A read-only studio or one opened from a link shows flights of another source. Their ids must never be
 * published to the own server, so publishing is off for them.
 */
export const publishBlocked = (readOnly: boolean, params: Pick<URLSearchParams, 'has'>) =>
  readOnly || ['server', 'scene', 'public'].some((k) => params.has(k));

/** Maps local flight ids to public ids. Throws NotPublic or AmbiguousPublicFlight. */
export async function resolvePublicIds(
  flights: Flight[],
  search: (filter: DiscoverFilter, token: string) => Promise<PublicFlightPage>
): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const f of flights) {
    const t = new Date(f.fixes[0].t);
    const filter: DiscoverFilter = {
      takeoff: trackBox(f.fixes),
      months: [t.getUTCMonth() + 1],
      yearFrom: t.getUTCFullYear(),
      yearTo: t.getUTCFullYear()
    };
    const hit = await findPublic(f.fixes, (token) => search(filter, token));
    if (!hit) throw new NotPublic(f);

    ids.set(f.id, hit.id);
  }

  return ids;
}
