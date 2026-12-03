import { distance } from '../geo.ts';
import type { Fix, FlightEfficiency, Phase, PhaseKind, Thermal } from '../model.ts';

/** Highest average climb above 0 over all lists, null if there is none. */
export function bestClimbOf(lists: Thermal[][]): number | null {
  let best = 0;
  for (const list of lists) for (const t of list) best = Math.max(best, t.avgClimb);
  return best > 0 ? best : null;
}

/** Time use and climb quality of one flight. Expects at least one fix. */
export function computeEfficiency(
  fixes: Fix[],
  phases: Phase[],
  thermals: Thermal[],
  bestClimb: number | null
): FlightEfficiency {
  const phaseTime: Record<PhaseKind, number> = { thermalling: 0, gliding: 0, searching: 0 };
  let glideDistance = 0;
  for (const p of phases) {
    phaseTime[p.kind] += (fixes[p.end].t - fixes[p.start].t) / 1000;
    if (p.kind !== 'gliding') continue;
    for (let i = p.start + 1; i <= p.end; i++) glideDistance += distance(fixes[i - 1], fixes[i]);
  }

  let trackLength = 0;
  for (let i = 1; i < fixes.length; i++) trackLength += distance(fixes[i - 1], fixes[i]);
  const duration = (fixes[fixes.length - 1].t - fixes[0].t) / 1000;

  const climbTime = thermals.reduce((s, t) => s + t.duration, 0);
  const avgClimb = climbTime > 0 ? thermals.reduce((s, t) => s + t.gain, 0) / climbTime : null;

  return {
    phaseTime,
    avgClimb,
    bestClimb,
    climbEfficiency: avgClimb && bestClimb && avgClimb > 0 && bestClimb > 0 ? avgClimb / bestClimb : null,
    glideSpeed: phaseTime.gliding > 0 ? glideDistance / phaseTime.gliding : null,
    overallSpeed: duration > 0 ? trackLength / duration : null,
    timeLost: phaseTime.thermalling + phaseTime.searching
  };
}
