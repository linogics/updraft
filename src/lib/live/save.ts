import { flightRepository } from '../storage';
import type { LivePilot, SyncApi } from '../sync/api/http';
import { TRAIL_WINDOW_MS, type TrailError, trailToFlight } from './live';

export type SaveResult = { id: string; existing: boolean; updated?: boolean } | { error: TrailError };

/**
 * Fetches the trail of an own tracker and stores its last flight in the logbook. A flight that starts at the same
 * time as a stored one counts as saved already, so saving twice never adds a copy. When the trail has grown since,
 * the stored flight gets the longer track and keeps its own details.
 */
export async function saveTrailAsFlight(
  api: SyncApi,
  pilot: LivePilot,
  texts: { pilot: string; sourceName: string; notes: string },
  now = Date.now()
): Promise<SaveResult> {
  const since = (pilot.last?.t ?? now) - TRAIL_WINDOW_MS;
  const made = trailToFlight(await api.getTrail(pilot.trackerId, since), { id: crypto.randomUUID(), ...texts });
  if ('error' in made) return made;

  const { flight } = made;
  const same = (await flightRepository.list()).find((s) => s.startTime === flight.fixes[0].t);
  if (same) {
    if (flight.fixes.length <= same.fixCount) return { id: same.id, existing: true };

    // Derived figures are recomputed from the new fixes, the details the pilot edited stay.
    const { fixCount: _f, startTime: _s, endTime: _e, maxAlt: _m, trackKm: _k, hasTrack: _h, club: _c, ...meta } = same;
    await flightRepository.save({ ...meta, fixes: flight.fixes });
    return { id: same.id, existing: true, updated: true };
  }

  await flightRepository.save(flight);
  return { id: flight.id, existing: false };
}
