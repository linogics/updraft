import { distance } from './geo.ts';
import type { Fix } from './model.ts';

const MOVE_SPEED = 4; // m/s
const MOVE_VARIO = 1.5; // m/s
const HOLD_S = 30;

/** Fix indices of takeoff and landing. Falls back to the whole track. */
export function detectTakeoffLanding(fixes: readonly Fix[]): { start: number; end: number } {
  const last = fixes.length - 1;
  const moving = fixes.map((f, i) => {
    if (i === 0) return false;
    const dt = (f.t - fixes[i - 1].t) / 1000;
    return (
      dt > 0 && (distance(fixes[i - 1], f) / dt > MOVE_SPEED || Math.abs(f.alt - fixes[i - 1].alt) / dt > MOVE_VARIO)
    );
  });

  // A fix starts the flight when movement holds for HOLD_S after it, or until the track ends.
  const holds = (i: number) => {
    for (let j = i + 1; j <= last; j++) {
      if (!moving[j]) return false;
      if (fixes[j].t - fixes[i].t >= HOLD_S * 1000) return true;
    }

    return i < last;
  };

  let start = 0;
  while (start < last && !holds(start)) start++;
  let end = last;
  while (end > start && !moving[end]) end--;
  return start >= end ? { start: 0, end: Math.max(last, 0) } : { start, end };
}

/** When the flight took off, the time of the first fix for a track without a takeoff. */
export const takeoffTime = (fixes: readonly Fix[]): number => fixes[detectTakeoffLanding(fixes).start].t;
