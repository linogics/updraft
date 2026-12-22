import { distance } from '../geo.ts';
import type { Fix, FlightEfficiency, Phase, PhaseKind, Thermal } from '../model.ts';

/** m/s. A glide in at least this much vario passes lift that is worth a turn. */
const SKIPPED_LIFT = 1;
/** Seconds the vario has to stay there, so a single bump does not count. */
const SKIPPED_SECONDS = 15;
/** Seconds around circling that belong to the thermal, on the way in and out. */
const THERMAL_MARGIN = 30;
/** Metres the pilot has to be higher before a stretch, so a winch, tow or cable car is no passed lift. */
const HEIGHT_BEFORE = 20;

/** Best average climb in m/s of a stretch of lift that a straight glide passed without circling, null if none. */
function bestSkippedLift(fixes: Fix[], vario: number[], phases: Phase[]): number | null {
  const circled = phases
    .filter((p) => p.kind === 'thermalling')
    .map((p) => [fixes[p.start].t - THERMAL_MARGIN * 1000, fixes[p.end].t + THERMAL_MARGIN * 1000]);
  const highest: number[] = [];
  for (const f of fixes) highest.push(Math.max(f.alt, highest.at(-1) ?? f.alt));
  let best: number | null = null;
  for (const p of phases) {
    if (p.kind !== 'gliding') continue;
    let from = -1;
    for (let i = p.start; i <= p.end + 1; i++) {
      if (i <= p.end && vario[i] >= SKIPPED_LIFT) {
        if (from < 0) from = i;
        continue;
      }

      if (from < 0) continue;
      const [a, b] = [fixes[from], fixes[i - 1]];
      const lower = highest[from] - a.alt >= HEIGHT_BEFORE;
      from = -1;
      const seconds = (b.t - a.t) / 1000;
      if (!lower || seconds < SKIPPED_SECONDS || circled.some(([lo, hi]) => a.t <= hi && b.t >= lo)) continue;
      const climb = (b.alt - a.alt) / seconds;
      if (best === null || climb > best) best = climb;
    }
  }

  return best;
}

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
  bestClimb: number | null,
  vario: number[] = []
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
    skippedLift: bestSkippedLift(fixes, vario, phases),
    climbEfficiency: avgClimb && bestClimb && avgClimb > 0 && bestClimb > 0 ? avgClimb / bestClimb : null,
    glideSpeed: phaseTime.gliding > 0 ? glideDistance / phaseTime.gliding : null,
    overallSpeed: duration > 0 ? trackLength / duration : null,
    timeLost: phaseTime.thermalling + phaseTime.searching
  };
}
