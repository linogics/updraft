import type { ColorMode } from '#lib/domain/scene';
import type { LoadedFlight } from '#lib/state/studio.svelte';

import { NO_VALUE_COLOR, phaseColor, sequentialColor, varioColor } from './colors';
import { isValueMode, type Range, type TrackValueFlight, type ValueMode, valueSeries } from './trackScale';

/** A stretch of track in one colour, inclusive fix range (runs share their joint fix). */
export interface ColorRun {
  color: string;
  start: number;
  end: number;
}

/** Splits a track into runs; segment i (fix i to i + 1) takes the colour of fix i. */
export function colorRuns(n: number, colorAt: (i: number) => string): ColorRun[] {
  const runs: ColorRun[] = [];
  for (let i = 0; i < n - 1; i++) {
    const color = colorAt(i);
    const last = runs[runs.length - 1];
    if (last && last.color === color) last.end = i + 1;
    else runs.push({ color, start: i, end: i + 1 });
  }

  return runs;
}

/** Colour steps of the sequential scale when coarse, so 2D runs stay long. */
const COARSE_STEPS = 16;

/** Colour of one value on the scale of a mode. `coarse` buckets it. NaN or no range is grey. */
export function valueColor(mode: ValueMode, v: number, range: Range | null, coarse = false): string {
  if (!range || !Number.isFinite(v)) return NO_VALUE_COLOR;
  if (mode === 'vario') return varioColor(coarse ? Math.round(v * 2) / 2 : v, range.min, range.max);
  const k = (v - range.min) / (range.max - range.min);
  return sequentialColor(coarse ? Math.round(k * COARSE_STEPS) / COARSE_STEPS : k);
}

/**
 * Per-fix CSS colour of a track in the given mode. `range` is the scale of value modes, see
 * StudioState.colorRange. `coarse` buckets values (vario to 0.5 m/s), so runs stay long enough for the 2D map.
 */
export function trackColorAt(
  lf: Pick<LoadedFlight, 'analysis' | 'climbs' | 'color'> & TrackValueFlight,
  colorBy: ColorMode,
  coarse = false,
  range: Range | null = null
): (i: number) => string {
  const { analysis, climbs, color } = lf;
  if (isValueMode(colorBy)) {
    const values = valueSeries(lf, colorBy);
    return (i) => valueColor(colorBy, values[i], range, coarse);
  }

  switch (colorBy) {
    case 'phase': {
      const kinds = new Array<string>(analysis.vario.length);
      for (const p of analysis.phases) kinds.fill(phaseColor(p.kind), p.start, p.end + 1);
      return (i) => kinds[i];
    }

    case 'climb':
      return (i) => phaseColor(climbs.kinds[i]);
    case 'pilot':
      return () => color;
  }
}
