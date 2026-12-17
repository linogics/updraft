import { computeClubStats } from '@linogics/updraft-analysis/club/stats';

import { groundSeries } from '../map/groundHeights';
import { xcPrefs } from '../state/xcPrefs.svelte';
import { flightRepository } from '../storage';
import type { IndexedDbFlightRepository } from '../storage/indexeddb';
import { scoreFlight } from '../xc/score';

/** Terrain tiles must not hold the share back, the figure is skipped when they are slow. */
const GROUND_TIMEOUT_MS = 8000;

async function groundOrUndefined(fixes: Parameters<typeof groundSeries>[0]) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      groundSeries(fixes),
      new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('timeout')), GROUND_TIMEOUT_MS)))
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

type Deps = { repo?: IndexedDbFlightRepository; ground?: typeof groundOrUndefined };

/** The club summary of a flight, computed from its track. */
async function clubSummary(id: string, { repo = flightRepository, ground = groundOrUndefined }: Deps) {
  const flight = await repo.get(id);
  if (!flight) throw new Error('Open the flight once to load its track, then share it.');

  const league = xcPrefs.league;
  // A solver failure only costs the XC figures, the rest of the stats still count.
  const xc = (await repo.getXcScore(id, league)) ?? (await scoreFlight(flight.fixes, league).catch(() => null));
  return computeClubStats(flight, { league, score: scoreFlight, ground: await ground(flight.fixes), xc });
}

/**
 * Sets the clubs a flight is shared with. The repository marks the flight dirty, so sync pushes it.
 * The club summary is computed when the flight goes from no club to one, and dropped when it goes back to none.
 */
export async function shareFlight(id: string, clubs: string[], deps: Deps = {}): Promise<void> {
  const repo = deps.repo ?? flightRepository;
  const summary = await repo.summary(id);
  if (!summary) throw new Error(`Flight ${id} not found.`);

  if (!clubs.length) {
    // A public flight keeps its summary, the server lists it.
    await repo.updateMeta(id, summary.visibility === 'public' ? { clubs: [] } : { clubs: [], club: null });
    return;
  }

  if (summary.club) {
    await repo.updateMeta(id, { clubs });
    return;
  }

  await repo.updateMeta(id, { clubs, club: await clubSummary(id, deps) });
}

export type Visibility = 'private' | 'club' | 'public';

/** Where a flight is visible: public wins over club, and a flight without clubs is private. */
export const visibilityOf = (f: { clubs?: string[]; visibility?: string }): Visibility =>
  f.visibility === 'public' ? 'public' : f.clubs?.length ? 'club' : 'private';

/**
 * Moves a flight to a visibility. `club` shares with `clubIds` unless the flight is shared already.
 * `public` needs the club summary, because the server lists the summary, so it is computed when missing.
 */
export async function setVisibility(id: string, level: Visibility, clubIds: string[], deps: Deps = {}): Promise<void> {
  const repo = deps.repo ?? flightRepository;
  const summary = await repo.summary(id);
  if (!summary) throw new Error(`Flight ${id} not found.`);

  if (level === 'private') {
    await repo.updateMeta(id, { clubs: [], club: null, visibility: 'private' });
  } else if (level === 'club') {
    // The step that can fail goes first, so a failure leaves a public flight public instead of private.
    if (!summary.clubs?.length) await shareFlight(id, clubIds, deps);
    await repo.updateMeta(id, { visibility: 'private' });
  } else {
    await repo.updateMeta(id, { visibility: 'public', club: summary.club ?? (await clubSummary(id, deps)) });
  }
}
