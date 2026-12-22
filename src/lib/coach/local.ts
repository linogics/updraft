import type { Fix, Flight } from '@linogics/updraft-analysis/domain/model';

import { countsForBadges } from '#lib/badges/local';
import type { FlightSummary } from '#lib/storage';

import { COACH_VERSION, type CoachFigures, type CoachItem, type TerrainFigures } from './figures';

export interface Computed {
  figures: CoachFigures;
  terrain?: TerrainFigures;
}

/** The cached figures of one flight. Derived data, so it is not synced and not part of a backup. */
export interface CoachRecord extends Computed {
  id: string;
  v: number;
  /** Changes when the track changes. */
  sig: string;
}

export interface CoachRepo {
  get(id: string): Promise<Flight | undefined>;
  getCoachStats(id: string): Promise<CoachRecord | undefined>;
  putCoachStats(record: CoachRecord): Promise<void>;
}

export interface CoachOptions {
  repo: CoachRepo;
  compute: (fixes: Fix[], terrain: boolean) => Promise<Computed>;
  /** Flights that also need the figures from ground heights. */
  terrainIds?: ReadonlySet<string>;
  onProgress?: (done: number, total: number) => void;
  /** Return false when a newer run took over, the work then stops. */
  isCurrent?: () => boolean;
}

/** Own track flights count, the same ones as for badges. */
export const countsForCoach = countsForBadges;

/**
 * Figures of the track flights, one flight at a time. `missing` counts flights without a track on this device
 * and `failed` those that could not be computed. Returns null when a newer run took over.
 */
export async function coachItems(
  summaries: readonly FlightSummary[],
  { repo, compute, terrainIds, onProgress, isCurrent = () => true }: CoachOptions
): Promise<{ items: CoachItem[]; missing: number; failed: number } | null> {
  const list = summaries.filter(countsForCoach);
  const items: CoachItem[] = [];
  let missing = 0;
  let failed = 0;
  let done = 0;

  for (const s of list) {
    try {
      const sig = `${s.fixCount}|${s.startTime}|${s.endTime}`;
      const terrain = terrainIds?.has(s.id) ?? false;
      let record = await repo.getCoachStats(s.id);
      if (record?.v !== COACH_VERSION || record.sig !== sig) record = undefined;

      if (!record || (terrain && !record.terrain)) {
        const flight = await repo.get(s.id);
        if (flight) {
          record = { id: s.id, v: COACH_VERSION, sig, ...(await compute(flight.fixes, terrain)) };
          await repo.putCoachStats(record);
        }
      }

      if (record) items.push({ id: s.id, date: s.date, figures: record.figures, terrain: record.terrain });
      else missing++;
    } catch (err) {
      failed++;
      console.error('Could not compute coach figures', err);
    }

    if (!isCurrent()) return null;

    onProgress?.(++done, list.length);
  }

  return { items, missing, failed };
}
