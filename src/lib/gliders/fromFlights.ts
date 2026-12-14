import { analyzeFlight } from '@linogics/updraft-analysis/domain/analysis/analyze';
import { extractTransitions } from '@linogics/updraft-analysis/domain/analysis/transitions';

import { loadFlights } from '#lib/data/loadFlights';
import { glideProfile } from '#lib/domain/glide';
import type { FlightSummary } from '#lib/plugins/api';

import { sameGlider } from './glider';

// shortcut: only the newest glides of a glider are analysed, raise if medians look thin.
const MAX_FLIGHTS = 20;

/** Median still-air glide ratio and speed (m/s) of the straight glides in the newest tracked flights of a glider. */
export async function glideFromFlights(summaries: readonly FlightSummary[], name: string) {
  const ids = summaries
    .filter((f) => sameGlider(f.glider, name) && f.fixCount > 0)
    .toSorted((a, b) => b.startTime - a.startTime)
    .slice(0, MAX_FLIGHTS)
    .map((f) => f.id);
  const flights = await loadFlights(ids).catch(() => []);
  return glideProfile(flights.flatMap((f) => extractTransitions(f.fixes, analyzeFlight(f).thermals)));
}
