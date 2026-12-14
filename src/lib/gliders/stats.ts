import { totals } from '#lib/domain/logbook';

import { type Glider, sameGlider } from './glider';

interface Logged {
  id: string;
  date: string;
  startTime: number;
  endTime: number;
  glider?: string | null;
}

export interface GliderStats {
  flights: number;
  /** Seconds. */
  airtime: number;
  /** Longest flight in seconds. */
  longest: number;
  /** Best XC points of the flights that are scored, null when none is. */
  bestXc: number | null;
  /** ISO dates, null without flights. */
  first: string | null;
  last: string | null;
}

/** The flights linked to a glider by its name. */
export const flightsOf = <T extends Logged>(flights: T[], glider: Pick<Glider, 'name'>): T[] =>
  flights.filter((f) => sameGlider(f.glider, glider.name));

/** Statistics of a glider. `points` is the XC score per flight id. */
export function gliderStats(
  flights: Logged[],
  glider: Pick<Glider, 'name'>,
  points: Record<string, number>
): GliderStats {
  const own = flightsOf(flights, glider);
  const t = totals(own);
  const dates = own.map((f) => f.date).sort();
  const scored = own.flatMap((f) => (f.id in points ? [points[f.id]] : []));
  return {
    flights: t.flights,
    airtime: t.seconds,
    longest: Math.max(0, ...own.map((f) => (f.endTime - f.startTime) / 1000)),
    bestXc: scored.length ? Math.max(...scored) : null,
    first: dates[0] ?? null,
    last: dates.at(-1) ?? null
  };
}
