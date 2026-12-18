import type { BBox } from '#lib/sync/api/http';

/** The server only knows latitudes up to this. */
export const MAX_LAT = 85;

/** A longitude in degrees as a value from -180 up to but not including 180. */
export const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;

/**
 * The box of `half` degrees around a center. The latitude stays within +-85. The center longitude is wrapped, and a
 * box that still crosses the antimeridian is cut there, so the side of the center stays and there is no split box.
 */
export function loadBox(center: { lat: number; lon: number }, half: number): BBox {
  const lon = wrapLon(center.lon);

  return {
    south: Math.max(-MAX_LAT, center.lat - half),
    north: Math.min(MAX_LAT, center.lat + half),
    west: Math.max(-180, lon - half),
    east: Math.min(180, lon + half)
  };
}

/** Whether the center is inside the loaded box by at least half of `half` from every edge that is not a limit. */
export function covers(area: BBox | undefined, center: { lat: number; lon: number }, half: number): boolean {
  if (!area) return false;

  const lon = wrapLon(center.lon);
  const margin = half / 2;
  const ok = (v: number, lo: number, hi: number, min: number, max: number) =>
    (lo <= min || v - lo >= margin) && (hi >= max || hi - v >= margin) && v >= lo && v <= hi;

  return ok(center.lat, area.south, area.north, -MAX_LAT, MAX_LAT) && ok(lon, area.west, area.east, -180, 180);
}
