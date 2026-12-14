import { bearing, destination, distance, type LatLon } from '../domain/geo';

/** The shortest side of an FAI triangle as a share of its total distance. */
export const FAI_MIN_SHARE = 0.28;

export interface TriangleSides {
  /** Lengths of AB, BC and CA in m. */
  sides: [number, number, number];
  /** Total distance in m. */
  total: number;
  /** Each side as a share of the total, in the order of `sides`. */
  shares: [number, number, number];
  /** True when every side is at least 28 percent of the total. */
  fai: boolean;
}

export function triangleSides(a: LatLon, b: LatLon, c: LatLon): TriangleSides {
  const sides: TriangleSides['sides'] = [distance(a, b), distance(b, c), distance(c, a)];
  const total = sides[0] + sides[1] + sides[2];
  const shares = sides.map((s) => (total ? s / total : 0)) as TriangleSides['shares'];
  return { sides, total, shares, fai: total > 0 && shares.every((s) => s >= FAI_MIN_SHARE) };
}

/** An equilateral triangle of `total` m from `start`, pointing along `direction` (degrees), closed at the start. */
export function suggestTriangle(start: LatLon, total: number, direction: number): LatLon[] {
  const side = total / 3;
  return [start, destination(start, direction - 30, side), destination(start, direction + 30, side), start];
}

const RAYS = 72;
const STEPS = 32;

/**
 * Where a third point C may go so that A, B, C is an FAI triangle. One closed ring on each side of AB, the left one
 * first (looking from A to B). Empty when A and B are the same point.
 */
export function faiSector(a: LatLon, b: LatLon): LatLon[][] {
  const leg = distance(a, b);
  if (leg === 0) return [];

  const valid = (c: LatLon) => triangleSides(a, b, c).fai;
  const ab = bearing(a, b);

  return [-60, 60].map((turn) => {
    // The equilateral apex is always inside the area.
    const apex = destination(a, ab + turn, leg);
    const ring: LatLon[] = [];
    for (let i = 0; i < RAYS; i++) {
      const dir = (i * 360) / RAYS;
      let lo = 0;
      let hi = 2 * leg;
      // shortcut: assumes the area is star shaped around the apex, which holds for the FAI rule.
      for (let s = 0; s < STEPS; s++) {
        const mid = (lo + hi) / 2;
        if (valid(destination(apex, dir, mid))) lo = mid;
        else hi = mid;
      }

      ring.push(destination(apex, dir, lo));
    }

    ring.push(ring[0]);
    return ring;
  });
}
