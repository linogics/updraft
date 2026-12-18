// Possible distance per zone and day from the prepared zone forecast. A guide for comparing places and days, not a promise.
import { type Polar, sinkAt } from '#lib/gliders/polar';
import type { XcZone, ZoneHour } from '#lib/sync/api/http';

export type PilotLevel = 'relaxed' | 'skilled' | 'expert';

/** A typical EN-B wing, used while the pilot has no polar. Speeds in m/s. */
export const DEFAULT_POLAR: Polar = { vMinSink: 9.5, minSink: 1, vBestGlide: 10.8, bestGlide: 9, vTop: 15 };

/** Share of the climb rate a pilot uses and the wind the pilot still flies in, in m/s. */
export const LEVELS: Record<PilotLevel, { climb: number; maxWind: number }> = {
  relaxed: { climb: 0.6, maxWind: 6 },
  skilled: { climb: 0.8, maxWind: 8 },
  expert: { climb: 1, maxWind: 10 }
};

/** Below this ceiling above ground an hour does not count. */
export const MIN_CEILING_M = 1000;
/** From this ceiling above ground the working band is not thin any more. */
export const FULL_CEILING_M = 2500;
/** An hour with this much rain or this storm risk does not count. */
export const MAX_RAIN_MM = 0.3;
export const MAX_STORM = 40;
/** The triangle is this share of the open distance. */
export const TRIANGLE_FACTOR = 0.7;

export type Warning = 'wind' | 'rain' | 'storm';

export interface HourScore {
  t: number;
  flyable: boolean;
  /** Km flown in this hour, 0 when not flyable. */
  km: number;
}

export interface DayScore {
  day: string;
  /** Possible open distance in km. */
  open: number;
  /** Possible triangle distance in km, `TRIANGLE_FACTOR` times the open distance. */
  triangle: number;
  /** First flyable hour start and last flyable hour end in ms, null with no flyable hour. */
  window: { from: number; to: number } | null;
  /** Mean climb of the flyable hours in m/s, 0 with none. */
  climb: number;
  /** Highest ceiling above ground of the flyable hours in m, 0 with none. */
  ceiling: number;
  warnings: Warning[];
  hours: HourScore[];
}

const HOUR_MS = 3_600_000;

/**
 * Cross country speed in m/s for a climb rate: the airspeed v that gives the best v / (1 + sink(v) / climb).
 * Still air, one thermal after the other.
 */
export function xcSpeed(polar: Polar, climb: number): number {
  if (!(climb > 0)) return 0;

  let best = 0;
  for (let v = polar.vMinSink; v <= polar.vTop + 1e-9; v += 0.1) {
    best = Math.max(best, v / (1 + sinkAt(polar, v) / climb));
  }

  return best;
}

/**
 * Wind as a penalty. For a flight out and back the average ground speed of the legs weighted by time is
 * (v² - w²) / v, so the speed is scaled by 1 - (w / v)². With a wind at or above the speed nothing is flown.
 * shortcut: the course is not known, so the headwind and tailwind legs are assumed to be of equal length.
 */
export function windFactor(wind: number, speed: number): number {
  if (!(speed > 0)) return 0;

  return Math.max(0, 1 - (Math.max(0, wind) / speed) ** 2);
}

/** Share of the climb kept for a thin working band, 1 from `FULL_CEILING_M` and 0.4 at `MIN_CEILING_M`. */
export const bandFactor = (ceiling: number) =>
  Math.min(1, Math.max(0.4, 0.4 + (0.6 * (ceiling - MIN_CEILING_M)) / (FULL_CEILING_M - MIN_CEILING_M)));

/** Whether an hour counts, and the warnings it raises. */
export function hourState(h: ZoneHour, level: PilotLevel): { flyable: boolean; warnings: Warning[] } {
  const warnings: Warning[] = [];
  const dark = !(h.thermal > 0) || !(h.ceiling >= MIN_CEILING_M);
  if (h.rain >= MAX_RAIN_MM) warnings.push('rain');
  if (h.storm >= MAX_STORM) warnings.push('storm');
  if (h.wind >= LEVELS[level].maxWind * 0.75) warnings.push('wind');

  return {
    flyable: !dark && !warnings.includes('rain') && !warnings.includes('storm') && h.wind < LEVELS[level].maxWind,
    warnings
  };
}

/** Km flown in a flyable hour. */
export function hourKm(h: ZoneHour, polar: Polar, level: PilotLevel): number {
  const climb = h.thermal * LEVELS[level].climb * bandFactor(h.ceiling);
  const v = xcSpeed(polar, climb);

  return (v * windFactor(h.wind, v) * 3600) / 1000;
}

/** The time shifted by an offset from UTC in seconds, read it with the UTC getters. Without an offset the browser zone applies. */
const shifted = (t: number, offset?: number) => new Date(t + (offset ?? -new Date(t).getTimezoneOffset() * 60) * 1000);

/** The day of an hour, `YYYY-MM-DD`, in the zone of an offset from UTC in seconds. */
export const dayOf = (t: number, offset?: number) => shifted(t, offset).toISOString().slice(0, 10);

/** The clock time of an hour, `HH:mm`, in the same zone as `dayOf`. */
export const clockOf = (t: number, offset?: number) => shifted(t, offset).toISOString().slice(11, 16);

/** The days of the zones in order. */
export const daysOf = (zones: readonly XcZone[], offset?: number) =>
  [...new Set(zones.flatMap((z) => z.hours.map((h) => dayOf(h.t, offset))))].sort();

/** The score of one zone for one day. */
export function scoreDay(zone: XcZone, day: string, polar: Polar, level: PilotLevel, offset?: number): DayScore {
  const hours: HourScore[] = [];
  const warnings = new Set<Warning>();
  let open = 0;
  let climbSum = 0;
  let ceiling = 0;
  let from = 0;
  let to = 0;

  for (const h of zone.hours) {
    if (dayOf(h.t, offset) !== day) continue;

    const state = hourState(h, level);
    const km = state.flyable ? hourKm(h, polar, level) : 0;
    hours.push({ t: h.t, flyable: state.flyable, km });
    // A warning only counts in the hours with sun, the night has no thermals to warn about.
    if (h.thermal > 0) for (const w of state.warnings) warnings.add(w);
    if (!state.flyable) continue;

    open += km;
    climbSum += h.thermal;
    ceiling = Math.max(ceiling, h.ceiling);
    from ||= h.t;
    to = h.t + HOUR_MS;
  }

  const flyable = hours.filter((h) => h.flyable).length;

  return {
    day,
    open,
    triangle: open * TRIANGLE_FACTOR,
    window: flyable ? { from, to } : null,
    climb: flyable ? climbSum / flyable : 0,
    ceiling,
    warnings: [...warnings],
    hours
  };
}

export interface RankedZone {
  zone: XcZone;
  score: DayScore;
}

/** All zones with their score for the day, best open distance first. Zones without distance are left out. */
export function rankZones(
  zones: readonly XcZone[],
  day: string,
  polar: Polar,
  level: PilotLevel,
  offset?: number
): RankedZone[] {
  return zones
    .map((zone) => ({ zone, score: scoreDay(zone, day, polar, level, offset) }))
    .filter((r) => r.score.open > 0)
    .sort((a, b) => b.score.open - a.score.open);
}

/** Colors from light to dark for the distance steps. */
export const DISTANCE_COLORS = ['#fde68a', '#fbbf24', '#f59e0b', '#ea580c', '#c2410c', '#7c2d12'] as const;
/** Lower limits in km of the steps, the first step starts above 0. */
export const DISTANCE_STEPS = [0, 30, 60, 100, 150, 200] as const;

/** The step of a distance, -1 for no distance. */
export const distanceStep = (km: number) => (km > 0 ? DISTANCE_STEPS.findLastIndex((s) => km >= s) : -1);

/** The cell of a 0.25 degree grid around a zone center as a closed polygon ring, lon and lat pairs. */
export const cellRing = (z: Pick<XcZone, 'lat' | 'lon'>): number[][] => {
  const d = 0.125;

  return [
    [z.lon - d, z.lat - d],
    [z.lon + d, z.lat - d],
    [z.lon + d, z.lat + d],
    [z.lon - d, z.lat + d],
    [z.lon - d, z.lat - d]
  ];
};

/** The highest known site in the zone cell, else the zone center. */
export function launchPoint<T extends { lat: number; lon: number; alt?: number }>(
  zone: Pick<XcZone, 'lat' | 'lon'>,
  sites: readonly T[]
): { lat: number; lon: number } {
  const d = 0.125;
  const inside = sites.filter((s) => Math.abs(s.lat - zone.lat) <= d && Math.abs(s.lon - zone.lon) <= d);
  const top = inside.reduce<T | null>((a, s) => (!a || (s.alt ?? -Infinity) > (a.alt ?? -Infinity) ? s : a), null);

  return top ? { lat: top.lat, lon: top.lon } : { lat: zone.lat, lon: zone.lon };
}
