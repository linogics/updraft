// A simple valley breeze model for the planner. It is an approximation and has not been validated against high
// resolution models yet.
import { bearing, destination, type LatLon } from '@linogics/updraft-analysis/domain/geo';

import type { ValleySegment } from '#lib/sync/api/http';

export type Regime = 'up' | 'down' | 'calm';

export interface Breeze {
  regime: Regime;
  /** Speed in m/s, 0 when calm. */
  speed: number;
}

const CALM: Breeze = { regime: 'calm', speed: 0 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const MID_DAY = [15, 46, 74, 105, 135, 162, 198, 228, 258, 288, 318, 344];

/**
 * Sunrise and sunset in solar hours for a latitude and a month, from the declination of the 15th.
 * shortcut: no equation of time and no refraction, good to about a quarter of an hour, upgrade with real sun data.
 */
export function sunHours(lat: number, month: number): { rise: number; set: number } {
  const decl = 23.44 * Math.sin(((2 * Math.PI) / 365) * (MID_DAY[(month - 1) % 12] - 81));
  const cos = -Math.tan((lat * Math.PI) / 180) * Math.tan((decl * Math.PI) / 180);
  const half = (Math.acos(clamp(cos, -1, 1)) * 12) / Math.PI;

  return { rise: 12 - half, set: 12 + half };
}

/**
 * Local clock hour of a place as solar hour: the clock minus its offset from UTC gives UTC, and the longitude
 * adds 1 hour per 15 degrees. The offset includes summer time.
 */
export const solarHour = (local: number, offsetSeconds: number, lon: number) =>
  (((local - offsetSeconds / 3600 + lon / 15) % 24) + 24) % 24;

/** The ridge wind in m/s at which the valley breeze starts to fade and where it is gone. */
export const RIDGE_FADE_FROM = 4;
export const RIDGE_FADE_TO = 12;

/** Share of the breeze that is left for a ridge wind, 1 below `RIDGE_FADE_FROM` and 0 from `RIDGE_FADE_TO`. */
export const ridgeFactor = (ridge: number) => clamp((RIDGE_FADE_TO - ridge) / (RIDGE_FADE_TO - RIDGE_FADE_FROM), 0, 1);

/**
 * The breeze of a segment. `hour` is the solar hour 0 to 24 and `month` 1 to 12.
 * By day the air moves up valley from `delay` hours after sunrise, the time the sun needs to break the cold pool. The
 * delay grows with the depth and with the share of shaded slopes. The breeze follows a half sine until an hour before
 * sunset and its peak grows with the depth and the sun share. By night it moves down valley from an hour after
 * sunset, builds up for two hours and fades in the hour before the day breeze starts. The ridge wind fades both.
 */
export function valleyBreeze(
  seg: Pick<ValleySegment, 'depth' | 'sunShare' | 'points'>,
  month: number,
  hour: number,
  ridge: number
): Breeze {
  const sun = clamp(seg.sunShare[month - 1] ?? 0.5, 0, 1);
  const depth = clamp(seg.depth / 1000, 0, 1.5);
  const { rise, set } = sunHours(seg.points[0]?.lat ?? 46, month);
  const length = set - rise;
  const delay = clamp(1 + 2 * depth * (1 - sun), 1, 4);
  const end = Math.max(delay + 1, length - 1);
  const dt = (((hour - rise) % 24) + 24) % 24;
  const fade = ridgeFactor(ridge);

  if (dt >= delay && dt <= end) {
    const peak = clamp(2 + 4 * sun * Math.min(depth, 1), 0, 6);

    const speed = peak * Math.sin((Math.PI * (dt - delay)) / (end - delay)) * fade;

    return speed > 0.05 ? { regime: 'up', speed } : CALM;
  }

  const night = dt < delay ? dt + 24 : dt;
  const peak = clamp(0.5 + depth, 0.5, 2);
  const speed = peak * clamp(Math.min((night - length - 1) / 2, 24 + delay - night), 0, 1) * fade;

  return speed > 0.05 ? { regime: 'down', speed } : CALM;
}

/**
 * The arrow of a breeze as two lines: the shaft along the middle of the valley line, up valley is toward its start and the head. Null when calm.
 * `scale` is meters of shaft per m/s.
 */
export function breezeArrow(
  seg: Pick<ValleySegment, 'points' | 'rise'>,
  breeze: Breeze,
  scale = 400
): LatLon[][] | null {
  if (breeze.regime === 'calm' || seg.points.length < 2) return null;

  const i = Math.min(Math.floor((seg.points.length - 1) / 2), seg.points.length - 2);
  const [a, b] = [seg.points[i], seg.points[i + 1]];
  // The line runs down valley, so the day breeze goes toward the start and the night breeze toward the end.
  const toEnd = breeze.regime === 'down';
  const dir = (bearing(a, b) + (toEnd ? 0 : 180)) % 360;
  const mid = { lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 };
  const len = Math.max(300, breeze.speed * scale);
  const tail = destination(mid, (dir + 180) % 360, len / 2);
  const tip = destination(mid, dir, len / 2);
  const head = (side: number) => destination(tip, (dir + 180 + side) % 360, len / 4);

  return [
    [tail, tip],
    [head(-30), tip, head(30)]
  ];
}

/** Colors from light yellow to strong red. */
export const BREEZE_COLORS = ['#fff3a3', '#fde047', '#fb923c', '#ef4444', '#b91c1c'] as const;
/** Lower limits in m/s of the color steps. */
export const BREEZE_STEPS = [0, 1, 2, 3.5, 5] as const;

/** The color step of a speed. */
export const breezeStep = (speed: number) =>
  Math.max(
    0,
    BREEZE_STEPS.findLastIndex((s) => speed >= s)
  );
