import { distance } from '@linogics/updraft-analysis/domain/geo';
import type { Fix, Phase } from '@linogics/updraft-analysis/domain/model';

/** Moving window of the glide ratio, centred on each fix. */
export const GLIDE_WINDOW_MS = 20_000;
/** Less altitude lost than this over a window is a climb or level flight, so there is no ratio. */
const MIN_LOSS = 1;

/**
 * Glide ratio per fix over a moving window, NaN where there is none. Only straight flight counts:
 * the window is cut at the borders of the gliding phase, so circling never leaks in. A window
 * shorter than half the nominal one, or one that loses no height, gives NaN.
 */
export function glideRatioSeries(fixes: Fix[], phases: Phase[], windowMs = GLIDE_WINDOW_MS): Float32Array {
  const out = new Float32Array(fixes.length).fill(NaN);
  const half = windowMs / 2;
  for (const { kind, start, end } of phases) {
    if (kind !== 'gliding') continue;
    let lo = start;
    let hi = start;
    for (let i = start; i <= end; i++) {
      while (fixes[lo].t < fixes[i].t - half) lo++;
      while (hi < end && fixes[hi + 1].t <= fixes[i].t + half) hi++;
      const loss = fixes[lo].alt - fixes[hi].alt;
      if (fixes[hi].t - fixes[lo].t < half || loss < MIN_LOSS) continue;
      out[i] = distance(fixes[lo], fixes[hi]) / loss;
    }
  }

  return out;
}
