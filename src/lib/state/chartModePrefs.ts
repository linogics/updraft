import type { ScaleChoice } from '#lib/ui/trackScale';

export const CHART_MODES = ['alt', 'agl', 'speed', 'vario', 'glide', 'energy', 'wind'] as const;
export type ChartMode = (typeof CHART_MODES)[number];

/** Anything unknown falls back to the altitude view. */
export function parseChartMode(raw: unknown): ChartMode {
  return CHART_MODES.find((m) => m === raw) ?? 'alt';
}

/** The second axis value. Unknown, or the same as the primary value, means none. */
export function parseChartSecond(raw: unknown, primary: ChartMode): ChartMode | null {
  return CHART_MODES.find((m) => m === raw && m !== primary) ?? null;
}

/** Axis range of each chart value: auto, or a typed min and max in SI units. */
export type ChartScales = Record<ChartMode, ScaleChoice>;

const AUTO: ScaleChoice = { auto: true, min: 0, max: 1 };
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Validates stored axis ranges field by field. Anything unusable falls back to auto. */
export function parseChartScales(raw: unknown): ChartScales {
  const stored = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Record<string, unknown> | undefined>;
  const out = {} as ChartScales;
  for (const mode of CHART_MODES) {
    const s = stored[mode] ?? {};
    out[mode] = {
      auto: typeof s.auto === 'boolean' ? s.auto : AUTO.auto,
      min: num(s.min, AUTO.min),
      max: num(s.max, AUTO.max)
    };
  }

  return out;
}
