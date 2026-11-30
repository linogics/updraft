/**
 * Unofficial GAP scoring for paragliding, following FAI Sporting Code Section 7F, XC scoring, 2026 edition V1.0.
 * Distances here are metres and durations milliseconds unless a name says otherwise.
 * Not implemented: stopped tasks, penalties, early start rules, elevated goal and arrival points (hang gliding only).
 */

/** The GAP edition the formulas follow. */
export const GAP_EDITION = 'FAI S7F 2026';

/** Nominal launch, fixed by the 2026 edition. */
export const NOMINAL_LAUNCH = 0.96;
/** Nominal goal, fixed by the 2026 edition. */
export const NOMINAL_GOAL = 0.3;
/** Auto nominal distance is this share of the task distance. */
export const AUTO_NOMINAL_SHARE = 0.7;
/** The leading time ratio is limited to this share. */
export const MAX_LEADING_RATIO = 0.26;

/** Competition parameters of one task. */
export interface GapParams {
  /** Nominal distance, km. 0 takes 70% of the task distance. */
  nominalDistance: number;
  /** Minimum distance, km. */
  minDistance: number;
  /** Nominal time, minutes. */
  nominalTime: number;
  /** Leading time ratio, percent from 0 to 26. */
  leadingRatio: number;
  /** Award leading points. */
  useLeading: boolean;
  /** Pilots present at take-off. 0 takes the number of loaded flights. */
  pilotsPresent: number;
}

/** Defaults. The 2026 edition gives none for the three competition parameters, these follow common practice. */
export const DEFAULT_GAP: GapParams = {
  nominalDistance: 0,
  minDistance: 5,
  nominalTime: 90,
  leadingRatio: 26,
  useLeading: true,
  pilotsPresent: 0
};

const num = (v: unknown, min: number, max: number, fallback: number, int = false): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? (int ? Math.round(v) : v) : fallback;

/** Checks stored or typed parameters. A field that is missing or out of range falls back to its default. */
export function parseGapParams(raw: unknown): GapParams {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};

  return {
    nominalDistance: num(o.nominalDistance, 0, 2000, DEFAULT_GAP.nominalDistance),
    minDistance: num(o.minDistance, 0, 100, DEFAULT_GAP.minDistance),
    nominalTime: num(o.nominalTime, 1, 1440, DEFAULT_GAP.nominalTime),
    leadingRatio: num(o.leadingRatio, 0, MAX_LEADING_RATIO * 100, DEFAULT_GAP.leadingRatio),
    useLeading: typeof o.useLeading === 'boolean' ? o.useLeading : DEFAULT_GAP.useLeading,
    pilotsPresent: num(o.pilotsPresent, 0, 10_000, DEFAULT_GAP.pilotsPresent, true)
  };
}

const poly3 = (x: number, c0: number, c1: number, c2: number, c3: number) => c0 + c1 * x + c2 * x * x + c3 * x * x * x;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Launch validity, S7F 2026 10.1. */
export function launchValidity(flying: number, present: number): number {
  if (present <= 0) return 0;
  const lvr = Math.min(1, flying / (present * NOMINAL_LAUNCH));

  return clamp01(poly3(lvr, 0, 0.028, 2.917, -1.944));
}

/** Distance validity, S7F 2026 10.2. Distances in one unit, for example km. */
export function distanceValidity(distances: number[], best: number, nominal: number, min: number): number {
  if (distances.length === 0) return 0;

  const over = distances.reduce((s, d) => s + Math.max(0, d - min), 0);
  const area = ((NOMINAL_GOAL + 1) * (nominal - min) + Math.max(0, NOMINAL_GOAL * (best - nominal))) / 2;

  return area > 0 ? Math.min(1, over / (distances.length * area)) : 0;
}

/** Time validity, S7F 2026 10.3. With no best time the best distance takes its place. */
export function timeValidity(bestTime: number | null, nominalTime: number, best: number, nominal: number): number {
  const tvr = Math.min(1, bestTime === null ? best / nominal : bestTime / nominalTime);

  return clamp01(poly3(tvr, -0.271, 2.912, -2.098, 0.457));
}

export interface GapWeights {
  distance: number;
  time: number;
  leading: number;
}

/** Point weights of a paragliding task, S7F 2026 11. */
export function weights(goalRatio: number, leadingRatio: number, useLeading: boolean): GapWeights {
  const g = goalRatio;
  const distance = 0.9 - 1.665 * g + 1.713 * g * g - 0.587 * g * g * g;
  // Without a pilot in goal nobody can score time points, so leading takes all the rest.
  const leading = !useLeading ? 0 : g === 0 ? 1 - distance : (1 - distance) * leadingRatio;

  return { distance, leading, time: Math.max(0, 1 - distance - leading) };
}
