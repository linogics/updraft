import { headingDelta } from '../geo.ts';
import type { Thermal } from '../model.ts';

/** One full turn inside a climb. Inclusive fix indices, shared with the next circle. */
export interface Circle {
  start: number;
  end: number;
}

/** Splits a climb into full 360 degree turns. A part turn at the end is left out. */
export function circles(heading: number[], thermal: Pick<Thermal, 'start' | 'end'>): Circle[] {
  const out: Circle[] = [];
  let from = thermal.start;
  let turn = 0;
  for (let i = thermal.start + 1; i <= thermal.end; i++) {
    turn += headingDelta(heading[i - 1], heading[i]);
    if (Math.abs(turn) >= 360) {
      out.push({ start: from, end: i });
      from = i;
      turn = 0;
    }
  }

  return out;
}
