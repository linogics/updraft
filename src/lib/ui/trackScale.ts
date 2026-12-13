import { glideRatioSeries } from '#lib/domain/glideRatio';
import type { ColorMode } from '#lib/domain/scene';
import type { LoadedFlight } from '#lib/state/studio.svelte';

/** Modes that colour by a number, so they have a scale and a gradient legend. */
export const VALUE_MODES = ['vario', 'altitude', 'agl', 'speed', 'glide'] as const;
export type ValueMode = (typeof VALUE_MODES)[number];

export const isValueMode = (mode: ColorMode): mode is ValueMode => (VALUE_MODES as readonly string[]).includes(mode);

/** Colour range in SI units (m, m/s) or a ratio. */
export interface Range {
  min: number;
  max: number;
}

/** What the user chose for one mode: the loaded flights decide the range, or a typed one. */
export interface ScaleChoice {
  auto: boolean;
  min: number;
  max: number;
}

/** Vario keeps the fixed range it always had. The others follow the data. */
export const DEFAULT_CHOICE: Record<ValueMode, ScaleChoice> = {
  vario: { auto: false, min: -5, max: 5 },
  altitude: { auto: true, min: 0, max: 3000 },
  agl: { auto: true, min: 0, max: 1000 },
  speed: { auto: true, min: 0, max: 80 / 3.6 },
  glide: { auto: true, min: 0, max: 20 }
};

export type TrackValueFlight = Pick<LoadedFlight, 'analysis' | 'flight' | 'ground' | 'altOffset'>;

/** Value of a mode per fix. NaN means no value, drawn grey (no ground yet, circling for glide). */
export function valueSeries(lf: TrackValueFlight, mode: ValueMode): ArrayLike<number> {
  const { analysis, flight, ground, altOffset } = lf;
  switch (mode) {
    case 'vario':
      return analysis.vario;
    case 'speed':
      return analysis.speed;
    case 'altitude':
      return flight.fixes.map((f) => f.alt);
    case 'agl':
      return flight.fixes.map((f, i) => (ground ? f.alt + altOffset - ground[i] : NaN));
    case 'glide':
      return glideRatioSeries(flight.fixes, analysis.phases);
  }
}

/** 2nd to 98th percentile of all finite values, null without any. */
export function percentileRange(series: ArrayLike<number>[], lo = 0.02, hi = 0.98): Range | null {
  const values: number[] = [];
  for (const s of series) for (let i = 0; i < s.length; i++) if (Number.isFinite(s[i])) values.push(s[i]);
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const at = (p: number) => values[Math.round(p * (values.length - 1))];
  return { min: at(lo), max: at(hi) };
}

/**
 * Colour range of a mode. A typed range that is not min < max falls back to auto. Vario keeps zero
 * inside the range, so the grey centre stays a climb of 0. A flat auto range is widened so it still has a width.
 */
export function resolveRange(flights: TrackValueFlight[], mode: ValueMode, choice: ScaleChoice): Range | null {
  let r: Range | null =
    !choice.auto && choice.min < choice.max
      ? { min: choice.min, max: choice.max }
      : percentileRange(flights.map((f) => valueSeries(f, mode)));
  if (!r) return null;
  if (mode === 'vario') r = { min: Math.min(r.min, -0.1), max: Math.max(r.max, 0.1) };
  return r.min < r.max ? r : { min: r.min, max: r.min + 1 };
}
