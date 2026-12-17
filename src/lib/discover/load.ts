import type { Fix, Flight } from '@linogics/updraft-analysis/domain/model';

import { m } from '../paraglide/messages';
import { SyncApi } from '../sync/api/http';
import { MAX_STUDIO_FLIGHTS, syncClient } from '../sync/client.svelte';
import { syncUrl } from '../sync/config';
import { type PilotInfo, publicFlightOf, readSceneFile } from './scene';

/**
 * The client for public calls. A link names its server, so a reader whose app points elsewhere still finds the scene.
 * That client carries no token, public data needs none.
 */
export async function discoverSource(server: string | null): Promise<SyncApi> {
  await syncClient.init();
  const url = server ? syncUrl(server) : null;
  if (url && url !== syncClient.config?.url) return new SyncApi({ url });

  const api = syncClient.discoverApi();
  if (!api) throw new Error(m.discover_unavailable());
  return api;
}

/** Fixes come from the network, so each one is checked. */
function cleanFixes(raw: Fix[]): Fix[] {
  const fixes = raw.filter((f) => [f.t, f.lat, f.lon, f.alt].every(Number.isFinite)).sort((a, b) => a.t - b.t);
  if (!fixes.length) throw new Error(m.discover_bad_track());
  return fixes;
}

export async function loadPublicFlights(
  api: SyncApi,
  ids: string[],
  pilots: Record<string, PilotInfo> = {}
): Promise<Flight[]> {
  return Promise.all(
    ids
      .slice(0, MAX_STUDIO_FLIGHTS)
      .map(async (id) =>
        publicFlightOf(id, cleanFixes(await api.getPublicFixes(id)), pilots[id], m.sync_pilot_fallback())
      )
  );
}

/** A published scene with its flights, ready for the studio. */
export async function loadPublicScene(api: SyncApi, id: string) {
  const scene = await api.getScene(id);
  const file = readSceneFile(scene.data);
  if (!file) throw new Error(m.discover_bad_scene());

  const ids = file.config.flightIds.length ? file.config.flightIds : scene.flightIds;
  return { ...file, flights: await loadPublicFlights(api, ids, file.pilots) };
}
