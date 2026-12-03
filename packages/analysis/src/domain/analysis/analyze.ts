import type { Flight, FlightAnalysis } from '../model.ts';
import { detectPhases } from './phases.ts';
import { computeSeries } from './series.ts';
import { computeStats } from './stats.ts';
import { extractThermals } from './thermals.ts';

/** Runs the full analysis pipeline for one flight. Pure: safe to run in a worker or on a server. */
export function analyzeFlight(flight: Flight): FlightAnalysis {
  const { fixes } = flight;
  const { vario, speed, heading } = computeSeries(fixes);
  const phases = detectPhases(fixes, heading);
  return {
    vario,
    speed,
    heading,
    phases,
    thermals: extractThermals(fixes, vario, phases),
    stats: computeStats(fixes, vario, phases)
  };
}
