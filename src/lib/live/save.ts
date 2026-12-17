import { flightRepository } from '../storage';
import type { LivePilot, SyncApi } from '../sync/api/http';
import { TRAIL_WINDOW_MS, trailToFlight } from './live';

/**
 * Fetches the trail of an own tracker and stores it as a flight of the logbook. The same trail saved twice opens the
 * stored flight. Null when the tracker sent fewer than two usable fixes.
 */
export async function saveTrailAsFlight(
  api: SyncApi,
  pilot: LivePilot,
  pilotName: string,
  now = Date.now()
): Promise<{ id: string; existing: boolean } | null> {
  const since = (pilot.last?.t ?? now) - TRAIL_WINDOW_MS;
  const flight = trailToFlight(await api.getTrail(pilot.trackerId, since), {
    id: crypto.randomUUID(),
    label: pilot.label,
    pilot: pilotName
  });
  if (!flight) return null;

  const [first, last] = [flight.fixes[0].t, flight.fixes[flight.fixes.length - 1].t];
  const same = (await flightRepository.list()).find(
    (s) => s.startTime === first && s.endTime === last && s.fixCount === flight.fixes.length
  );
  if (same) return { id: same.id, existing: true };

  await flightRepository.save(flight);
  return { id: flight.id, existing: false };
}
