export const CHART_MODES = ['alt', 'speed', 'vario'] as const;
export type ChartMode = (typeof CHART_MODES)[number];

/** Anything unknown falls back to the altitude view. */
export function parseChartMode(raw: unknown): ChartMode {
  return CHART_MODES.find((m) => m === raw) ?? 'alt';
}
