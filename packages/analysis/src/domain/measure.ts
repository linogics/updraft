import { bearing, destination, distance, type LatLon } from './geo';

/** A point on the line of a segment with its distance from the start in m. */
export interface LinePoint extends LatLon {
  distance: number;
}

/** Points every `step` m from a to b, both ends included, at most `max` points. */
export function samplePoints(a: LatLon, b: LatLon, step = 50, max = 500): LinePoint[] {
  const total = distance(a, b);
  if (total === 0) return [{ lat: a.lat, lon: a.lon, distance: 0 }];

  const n = Math.min(max - 1, Math.max(1, Math.ceil(total / step - 1e-6)));
  const dir = bearing(a, b);
  return Array.from({ length: n + 1 }, (_, i) => {
    const d = (total * i) / n;
    const p = i === n ? b : destination(a, dir, d);
    return { lat: p.lat, lon: p.lon, distance: d };
  });
}

/** A measure point. `height` is metres MSL when known. */
export interface MeasurePoint extends LatLon {
  height?: number | null;
}

export interface MeasureSegment {
  /** Horizontal distance in m. */
  distance: number;
  /** True bearing in degrees, 0 to 360. */
  bearing: number;
  /** Height of b minus height of a in m. Null when a height is missing. */
  heightDiff: number | null;
  /** Distance over height lost or gained. Null without a height difference. */
  glide: number | null;
}

export function measureSegment(a: MeasurePoint, b: MeasurePoint): MeasureSegment {
  const d = distance(a, b);
  const heightDiff = a.height != null && b.height != null ? b.height - a.height : null;
  return {
    distance: d,
    bearing: bearing(a, b),
    heightDiff,
    glide: heightDiff ? d / Math.abs(heightDiff) : null
  };
}

/** A ground sample along a segment, height in m MSL. */
export interface GroundSample extends LinePoint {
  height: number;
}

/**
 * Lowest height of the straight line from `fromHeight` to `toHeight` above the ground, and where it is.
 * Negative when the line goes through the ground. Null without samples.
 */
export function clearance(
  ground: readonly GroundSample[],
  fromHeight: number,
  toHeight: number
): { min: number; at: LinePoint } | null {
  if (!ground.length) return null;

  const total = ground.at(-1)!.distance || 1;
  let best: { min: number; at: LinePoint } | null = null;
  for (const g of ground) {
    const line = fromHeight + ((toHeight - fromHeight) * g.distance) / total;
    const margin = line - g.height;
    if (!best || margin < best.min) best = { min: margin, at: { lat: g.lat, lon: g.lon, distance: g.distance } };
  }

  return best;
}
