import type { Slope } from '@linogics/updraft-analysis/domain/analysis/safety';
import { destination, type LatLon } from '@linogics/updraft-analysis/domain/geo';

import { groundSeries } from './groundHeights';

/** Metres from the point to each of the four ground samples. */
const STEP = 50;

/** Slope from ground heights `STEP` metres north, south, east and west of a point. */
export function slopeOf(n: number, s: number, e: number, w: number): Slope {
  const dx = (e - w) / (2 * STEP);
  const dy = (n - s) / (2 * STEP);
  return {
    slope: (Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI,
    // Downhill is against the gradient.
    aspect: ((Math.atan2(-dx, -dy) * 180) / Math.PI + 360) % 360
  };
}

/** Slope below the fixes at `indices`. Rejects when tiles cannot load. */
export async function slopeSeries(fixes: LatLon[], indices: number[]): Promise<Map<number, Slope>> {
  const points = indices.flatMap((i) => [0, 180, 90, 270].map((b) => destination(fixes[i], b, STEP)));
  const h = await groundSeries(points);
  return new Map(indices.map((i, k) => [i, slopeOf(h[4 * k], h[4 * k + 1], h[4 * k + 2], h[4 * k + 3])]));
}
