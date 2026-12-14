import { distance } from '@linogics/updraft-analysis/domain/geo';
import type { Fix, Phase } from '@linogics/updraft-analysis/domain/model';

/** Moving window of the glide ratio, centred on each fix. */
export const GLIDE_WINDOW_MS = 20_000;
/** Less altitude lost than this over a window is a climb or level flight, so there is no ratio. */
const MIN_LOSS = 1;
/** A searching window counts when the straight line covers at least this share of the flown path. */
const MIN_STRAIGHTNESS = 0.9;

/**
 * Glide ratio per fix over a moving window, NaN where there is none. Only straight flight counts:
 * gliding phases, and windows of a searching phase whose path is nearly straight. The window is cut
 * at the phase borders, so circling never leaks in. A window shorter than half the nominal one, or
 * one that loses no height, gives NaN.
 */
export function glideRatioSeries(fixes: Fix[], phases: Phase[], windowMs = GLIDE_WINDOW_MS): Float32Array {
  const out = new Float32Array(fixes.length).fill(NaN);
  const half = windowMs / 2;
  // Path length from the first fix, so a window's path is one subtraction.
  const path = new Float64Array(fixes.length);
  for (let i = 1; i < fixes.length; i++) path[i] = path[i - 1] + distance(fixes[i - 1], fixes[i]);

  for (const { kind, start, end } of phases) {
    if (kind === 'thermalling') continue;
    let lo = start;
    let hi = start;
    for (let i = start; i <= end; i++) {
      while (fixes[lo].t < fixes[i].t - half) lo++;
      while (hi < end && fixes[hi + 1].t <= fixes[i].t + half) hi++;

      const loss = fixes[lo].alt - fixes[hi].alt;
      if (fixes[hi].t - fixes[lo].t < half || loss < MIN_LOSS) continue;
      const d = distance(fixes[lo], fixes[hi]);
      // A window that did not move has no straightness, so it gives no ratio.
      if (kind === 'searching' && !(d > 0 && d >= MIN_STRAIGHTNESS * (path[hi] - path[lo]))) continue;
      out[i] = d / loss;
    }
  }

  return out;
}
