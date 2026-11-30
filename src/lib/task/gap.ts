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

/** A step of the leading graph, the pilot got closer to the end of the speed section. */
export interface LeadStep {
  /** Epoch ms. */
  t: number;
  /** Way left to the end of the speed section, metres, the least reached so far. */
  togo: number;
}

/** One flown track, as GAP needs it. */
export interface GapPilot {
  id: string;
  /** Crossed the start of the speed section. */
  started: boolean;
  /** Distance along the task, metres. */
  distance: number;
  inGoal: boolean;
  reachedEss: boolean;
  /** Time from the start to the end of the speed section, ms. */
  speedTime: number | null;
  /** Epoch ms of the last scored fix, or of the end of the speed section. */
  endTime: number;
  /** Leading graph from the start on, in time order, each step lower than the one before. */
  steps: LeadStep[];
}

export interface GapTask {
  /** Optimised task distance, metres. */
  distance: number;
  /** Optimised length of the speed section, metres. 0 without one. */
  speedDistance: number;
  /** Epoch ms of the first start gate, else of the first start. Null when nobody started. */
  firstStart: number | null;
  /** Epoch ms, null without. */
  deadline: number | null;
}

export interface GapScore {
  id: string;
  distance: number;
  time: number;
  leading: number;
  total: number;
}

export interface GapResult {
  /** Pilots who count as flying. */
  flying: number;
  present: number;
  goal: number;
  goalRatio: number;
  /** Nominal distance in use, metres. */
  nominalDistance: number;
  /** Best distance, metres. */
  bestDistance: number;
  /** Best time of a pilot in goal, ms. */
  bestTime: number | null;
  validity: { launch: number; distance: number; time: number; task: number };
  weights: GapWeights;
  /** Points on offer. */
  available: { distance: number; time: number; leading: number };
  /** Same order as the pilots. */
  pilots: GapScore[];
}

const round1 = (x: number) => Math.round(x * 10) / 10;
const HOUR = 3_600_000;

// The leading weight of the edition is (1 - 10^(9q - 9))^5 * (1 - 10^(-3q))^2 over the share q of the speed section left.
// Both brackets expand into exponentials, so the integral from 0 to q has a closed form.
const RISING = [1, -5, 10, -10, 5, -1];
const FALLING = [1, -2, 1];

function exactIntegral(q: number): number {
  let sum = 0;
  for (let j = 0; j < RISING.length; j++) {
    for (let k = 0; k < FALLING.length; k++) {
      const c = RISING[j] * FALLING[k] * 10 ** (-9 * j);
      const a = 9 * j - 3 * k;
      sum += a === 0 ? c * q : (c * (10 ** (a * q) - 1)) / (a * Math.LN10);
    }
  }

  return sum;
}

// A table with linear interpolation keeps the cost of a pilot with a thousand steps low, the curve is smooth.
const TABLE = 2048;
let table: Float64Array | null = null;

/** Integral of the leading weight over the share `p` of the speed section left, from 0 to p. */
export function leadingWeightIntegral(p: number): number {
  table ??= Float64Array.from({ length: TABLE + 1 }, (_, i) => exactIntegral(i / TABLE));
  const x = clamp01(p) * TABLE;
  const i = Math.min(TABLE - 1, Math.floor(x));

  return table[i] + (table[i + 1] - table[i]) * (x - i);
}

/** Leading coefficient of one pilot, S7F 2026 12.3.1 for paragliding. Infinity when the pilot did not start. */
function leadingCoefficient(p: GapPilot, task: GapTask, maxTime: number): number {
  const len = task.speedDistance / 1000;
  const first = task.firstStart!;
  const cap = (t: number) => Math.max(0, (Math.min(t, task.deadline ?? Infinity) - first) / 1000);
  let area = 0;
  let prev = 1;
  let prevW = leadingWeightIntegral(1);
  for (const s of p.steps) {
    const share = Math.min(1, s.togo / task.speedDistance);
    const w = leadingWeightIntegral(share);
    area += (s.togo / 1000) * cap(s.t) * (prevW - w);
    prev = share;
    prevW = w;
  }

  if (!p.reachedEss) area += prev * len * cap(maxTime) * prevW;

  return area / (1800 * len);
}

/** 1 minus the gap to the best, scaled, so the best gets 1 and the fraction falls to 0. `gap` and `best` in one unit. */
const falloff = (gap: number, best: number, exp: number) =>
  best <= 0 ? 0 : Math.max(0, 1 - Math.pow(gap / Math.sqrt(best), exp));

/** Scores a day. Pilots are the loaded tracks, all of them launched. Points follow S7F 2026 for paragliding, rounded to 0.1. */
export function scoreGap(pilots: GapPilot[], task: GapTask, params: GapParams): GapResult {
  const flying = pilots.length;
  const present = Math.max(params.pilotsPresent || flying, flying);
  const min = params.minDistance * 1000;
  const nominal = params.nominalDistance > 0 ? params.nominalDistance * 1000 : AUTO_NOMINAL_SHARE * task.distance;
  const dist = pilots.map((p) => (p.inGoal ? task.distance : Math.max(min, Math.min(task.distance, p.distance))));
  const best = Math.max(0, ...dist);
  const inGoal = pilots.filter((p) => p.inGoal);
  const goalRatio = flying ? inGoal.length / flying : 0;
  const times = inGoal.flatMap((p) => (p.speedTime === null ? [] : [p.speedTime]));
  const bestTime = times.length ? Math.min(...times) : null;

  const launch = launchValidity(flying, present);
  const distanceV = distanceValidity(dist, best, nominal, min);
  const timeV = timeValidity(bestTime === null ? null : bestTime / HOUR, params.nominalTime / 60, best, nominal);
  const task_ = launch * distanceV * timeV;
  const w = weights(goalRatio, params.leadingRatio / 100, params.useLeading && task.speedDistance > 0);
  const available = {
    distance: Math.round(1000 * task_ * w.distance),
    time: Math.round(1000 * task_ * w.time),
    leading: Math.round(1000 * task_ * w.leading)
  };

  // The graph of every pilot ends when the last pilot who did not reach the end of speed section landed or the last pilot arrived.
  const starters = pilots.filter((p) => p.started);
  const ends = starters.map((p) => p.endTime);
  const maxTime = Math.min(Math.max(0, ...ends), task.deadline ?? Infinity);
  const lc = pilots.map((p) =>
    p.started && task.firstStart !== null && task.speedDistance > 0 ? leadingCoefficient(p, task, maxTime) : Infinity
  );
  const lcMin = Math.min(...lc);

  const out = pilots.map((p, i): GapScore => {
    const distance = best > 0 ? (dist[i] / best) * available.distance : 0;
    const time =
      p.inGoal && p.speedTime !== null && bestTime !== null
        ? falloff((p.speedTime - bestTime) / HOUR, bestTime / HOUR, 5 / 6) * available.time
        : 0;
    const leading = !Number.isFinite(lc[i])
      ? 0
      : (lcMin <= 0 ? (lc[i] <= 0 ? 1 : 0) : falloff(lc[i] - lcMin, lcMin, 2 / 3)) * available.leading;

    return {
      id: p.id,
      distance: round1(distance),
      time: round1(time),
      leading: round1(leading),
      total: round1(distance + time + leading)
    };
  });

  return {
    flying,
    present,
    goal: inGoal.length,
    goalRatio,
    nominalDistance: nominal,
    bestDistance: best,
    bestTime,
    validity: { launch, distance: distanceV, time: timeV, task: task_ },
    weights: w,
    available,
    pilots: out
  };
}
