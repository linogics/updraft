import { computeEfficiency } from '@linogics/updraft-analysis/domain/analysis/efficiency';
import { LOW_AGL, safetyMargins, type Slope } from '@linogics/updraft-analysis/domain/analysis/safety';
import type { Fix, FlightAnalysis, PhaseKind } from '@linogics/updraft-analysis/domain/model';
import { detectTakeoffLanding } from '@linogics/updraft-analysis/domain/takeoffLanding';

import { altitudeOffset } from '../domain/align';
import { SLOPE_EVERY } from '../map/slope';

/** Bump when analyzeFlight or the figures below change, cached figures are then computed again. */
export const COACH_VERSION = 2;

/** Lower edges of the bank angle bands, degrees. */
export const BANK_BANDS = [0, 20, 30, 40] as const;
/** Degrees. Circles from this bank angle on count as very steep. It is the last band. */
export const STEEP_BANK = 40;
/** m/s. A climb with a lower average counts as weak. */
export const WEAK_CLIMB = 0.5;
/** m/s of wind from which lee side time counts for the advice. */
export const STRONG_WIND = 5;

export interface Tally {
  sum: number;
  n: number;
}

/** Sums of one flight. They add up across flights. Seconds, metres and degrees. */
export interface CoachFigures {
  seconds: Record<PhaseKind, number>;
  circles: number;
  bank: Tally;
  radius: Tally;
  centring: Tally;
  leftS: number;
  rightS: number;
  /** Time and height gained in full circles. */
  circleS: number;
  climbM: number;
  /** One entry per bank band, circles with a known bank. */
  bands: { n: number; s: number; climbM: number }[];
  thermalS: number;
  weakS: number;
}

/** The figures that need ground heights. */
export interface TerrainFigures {
  /** Without the sinking circles of the landing approach. */
  circles: number;
  /** Circles that start below LOW_AGL above ground. */
  lowCircles: number;
  /** Seconds low on the lee side in strong wind. Null without a wind estimate or slope data. */
  leeS: number | null;
}

export interface CoachItem {
  id: string;
  /** Flight date, YYYY-MM-DD. */
  date: string;
  figures: CoachFigures;
  /** Missing when the ground heights were not asked for or could not load. */
  terrain?: TerrainFigures;
}

/** A circle sinking this fast (m/s) is a spiral or another wanted descent, not an attempt to climb. */
const DESCENT_CLIMB = -3;
/** Longest landing approach, ms. */
const APPROACH = 5 * 60 * 1000;

const climbCircles = (a: Pick<FlightAnalysis, 'circling'>) =>
  a.circling.thermals.flatMap((t) => t.circles).filter((c) => c.climb > DESCENT_CLIMB);

export function coachFigures(fixes: Fix[], a: Pick<FlightAnalysis, 'phases' | 'thermals' | 'circling'>): CoachFigures {
  const out: CoachFigures = {
    seconds: computeEfficiency(fixes, a.phases, a.thermals, null).phaseTime,
    circles: 0,
    bank: { sum: 0, n: 0 },
    radius: { sum: 0, n: 0 },
    centring: { sum: 0, n: 0 },
    leftS: 0,
    rightS: 0,
    circleS: 0,
    climbM: 0,
    bands: BANK_BANDS.map(() => ({ n: 0, s: 0, climbM: 0 })),
    thermalS: 0,
    weakS: 0
  };

  const add = (t: Tally, v: number | null) => {
    if (v === null) return;
    t.sum += v;
    t.n++;
  };

  for (const c of climbCircles(a)) {
    out.circles++;
    add(out.bank, c.bank);
    add(out.radius, c.radius);
    add(out.centring, c.centring);
    if (c.direction === 'left') out.leftS += c.duration;
    else out.rightS += c.duration;

    out.circleS += c.duration;
    out.climbM += c.climb * c.duration;
    if (c.bank === null) continue;

    const band = out.bands[BANK_BANDS.findLastIndex((from) => c.bank! >= from)];
    band.n++;
    band.s += c.duration;
    band.climbM += c.climb * c.duration;
  }

  for (const t of a.thermals.filter((t) => t.avgClimb > DESCENT_CLIMB)) {
    out.thermalS += t.duration;
    if (t.avgClimb < WEAK_CLIMB) out.weakS += t.duration;
  }

  return out;
}

/** Height above ground of every fix, with the takeoff put on the ground like in the studio. */
export function heightsAboveGround(fixes: Fix[], ground: ArrayLike<number>): number[] {
  const offset = altitudeOffset(fixes[0].alt, ground[0]);
  return fixes.map((f, i) => f.alt + offset - ground[i]);
}

export function terrainFigures(
  fixes: Fix[],
  a: Pick<FlightAnalysis, 'thermals' | 'circling' | 'wind'>,
  ground: ArrayLike<number>,
  slope?: Map<number, Slope>
): TerrainFigures {
  const agl = heightsAboveGround(fixes, ground);
  // Low sinking circles just before the landing are the approach, not a choice to turn near terrain.
  // The logger may run on after the landing, so the end of the track is not the landing.
  const landing = fixes[detectTakeoffLanding(fixes).end].t;
  const lastHigh = agl.findLastIndex((h) => h >= LOW_AGL);
  const circles = climbCircles(a).filter(
    (c) => c.climb > 0 || c.start < lastHigh || landing - fixes[c.start].t > APPROACH
  );
  const slopeAt = slope && ((i: number) => slope.get(i - (i % SLOPE_EVERY)));
  return {
    circles: circles.length,
    lowCircles: circles.filter((c) => agl[c.start] < LOW_AGL).length,
    leeS: safetyMargins(fixes, agl, a.thermals, a.wind, slopeAt, STRONG_WIND).leeTime
  };
}
