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
