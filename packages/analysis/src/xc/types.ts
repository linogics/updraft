import type { LatLon } from '../domain/geo.ts';

export interface XcScore {
  league: string;
  /** Free distance, flat or FAI triangle, or out-and-return. */
  type: 'free' | 'flat' | 'fai' | 'oar';
  /** Scored distance in metres, before the multiplier. */
  distance: number;
  multiplier: number;
  points: number;
  /** Route in order, including start and end points. Triangles repeat the first point at the end. */
  turnpoints: LatLon[];
  /** Triangle closing gap, drawn as a circle on its diameter. */
  closing?: { center: LatLon; radius: number };
}

// Declared again here so the package stands alone. The app checks that it equals the one in the plugin API.
/** One route type a league scores. */
export interface LeagueRule {
  /** The user sees it, for example `FAI triangle`. Must not be blank. */
  name: string;
  /**
   * `free`: distance via up to 3 turnpoints. `flat`: triangle. `fai`: FAI triangle.
   * `oar`: out-and-return via 1 turnpoint. `oar2`: out-and-return via 2 turnpoints.
   */
  type: 'free' | 'flat' | 'fai' | 'oar' | 'oar2';
  /** Points per km. Greater than 0, at most 10. */
  multiplier: number;
  /** Shortest side of a triangle as a share of the total. Greater than 0 and below 0.5. Only `fai` has a default, 0.28. `flat` has none unless you set it. */
  minSide?: number;
  /** Longest side of a triangle as a share of the total. Between 0 and 1. For `flat` only. Must be above `minSide`. */
  maxSide?: number;
  /** Shortest route in km that scores. 0 to 1000. */
  minDistance?: number;
  /**
   * Allowed closing gap for triangles and out-and-returns. `fixed` and `free` are in km, each 0 to 100.
   * `relative` is 0 to 1. The gap is max(fixed, relative * route length). Not allowed for rules of type `free`.
   */
  closing?: { fixed?: number; free?: number; relative?: number };
  /** FAI cylinders in km, 0 to 5. The scoring moves turnpoints out by this radius. */
  cylinders?: number;
  /** Decimals of the final score, 1 or 2. The default is 2. */
  decimals?: 1 | 2;
}
