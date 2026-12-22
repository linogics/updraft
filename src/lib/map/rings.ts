import { radiusOf, type TaskPoint } from '@linogics/updraft-analysis/task/model';

const M_PER_DEG = 111_320;

/** Closed circle of a task point as `[lon, lat]` pairs. A flat earth approximation is exact enough at these radii. */
function ringCoordinates(p: TaskPoint): number[][] {
  const r = radiusOf(p);
  const dLon = r / (M_PER_DEG * Math.max(Math.cos((p.lat * Math.PI) / 180), 0.01));

  return Array.from({ length: 65 }, (_, k) => {
    const a = (k / 64) * 2 * Math.PI;
    return [p.lon + dLon * Math.cos(a), p.lat + (r / M_PER_DEG) * Math.sin(a)];
  });
}

/** Cylinder of each point as polygons. `properties` adds per-feature properties, for example a colour. */
export const rings = (
  pts: TaskPoint[],
  properties: (p: TaskPoint, i: number) => Record<string, string> = () => ({})
) => ({
  type: 'FeatureCollection' as const,
  features: pts.map((p, i) => ({
    type: 'Feature' as const,
    properties: properties(p, i),
    geometry: { type: 'Polygon' as const, coordinates: [ringCoordinates(p)] }
  }))
});
