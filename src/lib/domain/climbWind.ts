import { windVector } from '@linogics/updraft-analysis/domain/analysis/wind';
import { destination } from '@linogics/updraft-analysis/domain/geo';

import type { WindPoint } from '#lib/ui/chartValues';

/** Arrow length in metres per m/s of wind, so a 5 m/s wind draws 600 m long. */
export const ARROW_M_PER_MS = 120;

export interface ClimbWind {
  /** Index into the thermals the winds were matched to. */
  climb: number;
  /** m/s. */
  speed: number;
  /** Degrees the wind comes from. */
  direction: number;
}

/** Average of wind samples as vectors, not as angles. Null without samples. */
export function meanWind(
  points: Pick<WindPoint, 'speed' | 'direction'>[]
): { speed: number; direction: number } | null {
  if (!points.length) return null;
  const v = points.map(windVector);
  const x = v.reduce((s, p) => s + p.x, 0) / v.length;
  const y = v.reduce((s, p) => s + p.y, 0) / v.length;
  return { speed: Math.hypot(x, y), direction: (Math.atan2(-x, -y) * (180 / Math.PI) + 360) % 360 };
}

/**
 * The wind of each climb: the vector mean of the samples that lie in its time span.
 * Fixes and points share the studio clock. Climbs without a sample are left out.
 */
export function climbWinds(
  thermals: readonly { start: number; end: number }[],
  fixes: readonly { t: number }[],
  points: readonly WindPoint[]
): ClimbWind[] {
  return thermals.flatMap((th, climb) => {
    const from = fixes[th.start]?.t / 1000;
    const to = fixes[th.end]?.t / 1000;
    const w = meanWind(points.filter((p) => p.t >= from && p.t <= to));
    return w ? [{ climb, ...w }] : [];
  });
}

/** Tip of an arrow that starts at a point and points where the wind blows to. */
export function arrowTip(at: { lat: number; lon: number }, w: { speed: number; direction: number }) {
  return destination(at, w.direction + 180, w.speed * ARROW_M_PER_MS);
}

/** Line with two barbs: tail, tip, left barb, tip, right barb, as [lon, lat] pairs. */
export function arrowLine(at: { lat: number; lon: number }, w: { speed: number; direction: number }): number[][] {
  const tip = arrowTip(at, w);
  const back = (w.direction + 180 + 180) % 360;
  const len = (w.speed * ARROW_M_PER_MS) / 4;
  const l = destination(tip, back - 25, len);
  const r = destination(tip, back + 25, len);
  return [at, tip, l, tip, r].map((p) => [p.lon, p.lat]);
}
