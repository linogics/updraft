import { type AirspaceClass, isVisible, SKIPPED_TYPES } from './model';
import type { AirspaceFeature } from './tiles';

export interface Crossing {
  feature: AirspaceFeature;
  /** Inclusive fix index ranges where the track is horizontally inside the polygon. */
  ranges: [number, number][];
}

type Ring = number[][];

function inRing(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }

  return inside;
}

/** Outer ring first, the rest are holes. */
const inPolygon = (rings: Ring[], x: number, y: number) =>
  inRing(rings[0], x, y) && !rings.slice(1).some((h) => inRing(h, x, y));

/** Horizontal track crossings of the visible airspaces. Fir and uir are skipped like in the 3D view. Own OpenAir features (with a `color`) skip the openAIP class and floor filters. */
export function findCrossings(
  fixes: ArrayLike<{ lat: number; lon: number }>,
  features: AirspaceFeature[],
  prefs: { classes: AirspaceClass[]; maxFloor: number }
): Crossing[] {
  const out: Crossing[] = [];
  for (const feature of features) {
    if (
      SKIPPED_TYPES.includes(String(feature.properties.type).toLowerCase()) ||
      (typeof feature.properties.color !== 'string' && !isVisible(feature.properties, prefs))
    ) {
      continue;
    }

    const g = feature.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    let w = Infinity,
      s = Infinity,
      e = -Infinity,
      n = -Infinity;

    for (const [x, y] of polys.flatMap((p) => p[0])) {
      w = Math.min(w, x);
      e = Math.max(e, x);
      s = Math.min(s, y);
      n = Math.max(n, y);
    }

    const ranges: [number, number][] = [];
    let start = -1;
    for (let i = 0; i < fixes.length; i++) {
      const { lon, lat } = fixes[i];
      const inside = lon >= w && lon <= e && lat >= s && lat <= n && polys.some((p) => inPolygon(p, lon, lat));
      if (inside && start < 0) start = i;
      else if (!inside && start >= 0) {
        ranges.push([start, i - 1]);
        start = -1;
      }
    }

    if (start >= 0) ranges.push([start, fixes.length - 1]);
    if (ranges.length) out.push({ feature, ranges });
  }

  return out;
}
