import { headingDelta } from '../geo.ts';
import type { Fix, FlightWind, Thermal } from '../model.ts';
import { nearestSample } from './wind.ts';

/** Time after takeoff and before landing that does not count for the lowest point, ms. */
const EDGE = 3 * 60 * 1000;
/** Metres above ground below which a climb start is a low save and lee side counts. */
export const LOW_AGL = 300;
/** Metres a low save must gain. */
const SAVE_GAIN = 300;
/** Degrees, flatter ground has no lee worth naming. */
const MIN_SLOPE = 15;
/** Degrees between the slope facing and the downwind direction. */
const LEE_SECTOR = 60;
/** m/s, below it there is no lee worth naming. */
const MIN_LEE_WIND = 2;
/** Longest step that counts as lee time, so a recording gap does not, seconds. */
const MAX_STEP = 10;

/** Steepness (degrees) and the direction the slope faces downhill (degrees 0..360). */
export interface Slope {
  slope: number;
  aspect: number;
}

export interface SafetyMargins {
  /** Lowest height above ground in flight, takeoff and landing left out. Null for a short flight. */
  lowest: { agl: number; t: number } | null;
  /** Climbs that started low and gained a lot. */
  lowSaves: { t: number; startAgl: number; gain: number }[];
  /** Seconds low over a slope that faces downwind. Null without wind samples or slope data. */
  leeTime: number | null;
  strongestWind: { speed: number; direction: number; t: number } | null;
}

/** Safety figures of a flight. `agl` aligns with fixes. `slopeAt` gives the ground below fix i when known. */
export function safetyMargins(
  fixes: Fix[],
  agl: ArrayLike<number>,
  thermals: Thermal[],
  wind: FlightWind,
  slopeAt?: (i: number) => Slope | undefined,
  minLeeWind = MIN_LEE_WIND
): SafetyMargins {
  const first = fixes[0]?.t ?? 0;
  const last = fixes[fixes.length - 1]?.t ?? 0;
  let lowest: SafetyMargins['lowest'] = null;
  for (let i = 0; i < fixes.length; i++) {
    const { t } = fixes[i];
    if (t - first < EDGE || last - t < EDGE) continue;
    if (!lowest || agl[i] < lowest.agl) lowest = { agl: agl[i], t };
  }

  const lowSaves = thermals
    .filter((th) => agl[th.start] < LOW_AGL && th.gain > SAVE_GAIN)
    .map((th) => ({ t: fixes[th.start].t, startAgl: agl[th.start], gain: th.gain }));

  let leeTime: number | null = null;
  if (slopeAt && wind.samples.length) {
    leeTime = 0;
    for (let i = 0; i < fixes.length - 1; i++) {
      if (!(agl[i] < LOW_AGL)) continue;
      const g = slopeAt(i);
      const w = nearestSample(wind.samples, fixes[i].t);
      if (!g || !w || g.slope < MIN_SLOPE || w.speed < minLeeWind) continue;

      // Lee: the slope faces the way the wind blows, toward direction + 180.
      if (Math.abs(headingDelta(g.aspect, w.direction + 180)) <= LEE_SECTOR) {
        leeTime += Math.min(MAX_STEP, (fixes[i + 1].t - fixes[i].t) / 1000);
      }
    }
  }

  const top = wind.samples.reduce<FlightWind['samples'][number] | null>(
    (b, s) => (!b || s.speed > b.speed ? s : b),
    null
  );

  return {
    lowest,
    lowSaves,
    leeTime,
    strongestWind: top && { speed: top.speed, direction: top.direction, t: top.t }
  };
}
