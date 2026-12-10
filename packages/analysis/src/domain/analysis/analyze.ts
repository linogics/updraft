import type { Flight, FlightAnalysis } from '../model.ts';
import { circlingOf } from './circling.ts';
import { detectPhases } from './phases.ts';
import { computeSeries } from './series.ts';
import { computeStats } from './stats.ts';
import { extractThermals } from './thermals.ts';
import { estimateWind, windVector } from './wind.ts';

/** Runs the full analysis pipeline for one flight. Pure: safe to run in a worker or on a server. */
export function analyzeFlight(flight: Flight): FlightAnalysis {
  const { fixes } = flight;
  const { vario, speed, heading } = computeSeries(fixes);
  const phases = detectPhases(fixes, heading);
  const thermals = extractThermals(fixes, vario, phases);
  const wind = estimateWind(fixes, heading, thermals);
  return {
    vario,
    speed,
    heading,
    phases,
    thermals,
    stats: computeStats(fixes, vario, phases),
    wind,
    circling: circlingOf(fixes, vario, heading, thermals, wind.average && windVector(wind.average))
  };
}
