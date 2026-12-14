import { indexAt } from '#lib/domain/timeline';
import { m } from '#lib/paraglide/messages';
import { CHART_MODES, type ChartMode } from '#lib/state/chartModePrefs';
import type { LoadedFlight } from '#lib/state/studio.svelte';

import { formatValue, scaleUnit } from './legend';
import { type TrackValueFlight, type ValueMode, valueSeries } from './trackScale';
import type { Units } from './units';

const G = 9.81;
/** A wind sample further away than this from the cursor is not shown in the tooltip. */
const WIND_REACH_S = 120;

export type ChartValueFlight = TrackValueFlight & Pick<LoadedFlight, 'timeOffset'>;

/** One wind sample on the studio clock, time in seconds. */
export interface WindPoint {
  t: number;
  /** m/s. */
  speed: number;
  /** Degrees the wind comes from. */
  direction: number;
}

const LABELS: Record<ChartMode, () => string> = {
  alt: () => m.chart_mode_alt(),
  agl: () => m.chart_mode_agl(),
  speed: () => m.chart_mode_speed(),
  vario: () => m.chart_mode_vario(),
  glide: () => m.chart_mode_glide(),
  energy: () => m.chart_mode_energy(),
  wind: () => m.chart_mode_wind()
};

export const chartModeLabel = (mode: ChartMode) => LABELS[mode]();

/** The value mode that decides the unit and the format of a chart value. */
export function chartUnit(mode: ChartMode): ValueMode {
  switch (mode) {
    case 'alt':
    case 'energy':
      return 'altitude';
    case 'wind':
      return 'speed';
    default:
      return mode;
  }
}

export const formatChartValue = (mode: ChartMode, v: number, u: Units) => formatValue(chartUnit(mode), v, u);

/** Axis tick text: the value in the display unit, with a decimal where the unit is small (vario, not ft/min). */
export function axisLabel(mode: ChartMode, v: number, u: Units): string {
  const unit = scaleUnit(chartUnit(mode), u);
  const val = unit.to(v);
  const text = chartUnit(mode) === 'vario' && u.vario !== 'fpm' ? Math.round(val * 10) / 10 : Math.round(val);
  return `${text} ${unit.label}`;
}

/** Total energy height in metres: altitude plus the height that the speed would give (v squared over 2g). */
export function energySeries(alt: ArrayLike<number>, speed: ArrayLike<number>): number[] {
  return Array.from(alt, (a, i) => a + speed[i] ** 2 / (2 * G));
}

/** Value per fix in SI units, NaN where there is none. Null for wind, which is sparse. */
export function fixSeries(lf: TrackValueFlight, mode: ChartMode): ArrayLike<number> | null {
  switch (mode) {
    case 'alt':
      return valueSeries(lf, 'altitude');
    case 'energy':
      return energySeries(valueSeries(lf, 'altitude'), lf.analysis.speed);
    case 'wind':
      return null;
    default:
      return valueSeries(lf, mode);
  }
}

/** Wind samples of a flight on the studio clock (the analysis runs on the source clock). */
export function windPoints(lf: Pick<ChartValueFlight, 'analysis' | 'timeOffset'>): WindPoint[] {
  return lf.analysis.wind.samples.map((s) => ({
    t: (s.t + lf.timeOffset) / 1000,
    speed: s.speed,
    direction: s.direction
  }));
}

/** Wind speed on the chart time grid: null everywhere except at the grid point nearest to each sample. */
export function windOnGrid(x: number[], points: WindPoint[]): (number | null)[] {
  const out: (number | null)[] = x.map(() => null);
  if (x.length < 2) return out;
  const step = x[1] - x[0];
  for (const p of points) {
    const i = Math.round((p.t - x[0]) / step);
    if (i >= 0 && i < x.length) out[i] = p.speed;
  }

  return out;
}

/** The sample nearest to t seconds, null when none is close. */
export function windAt(points: WindPoint[], t: number): WindPoint | null {
  let best: WindPoint | null = null;
  for (const p of points) {
    if (Math.abs(p.t - t) <= WIND_REACH_S && (!best || Math.abs(p.t - t) < Math.abs(best.t - t))) best = p;
  }

  return best;
}

const windText = (w: WindPoint, u: Units) => `${formatChartValue('wind', w.speed, u)} ${Math.round(w.direction)}°`;

/** Wind of each pilot near t seconds, as name, colour and text. Pilots without a close sample are left out. */
export function windRows(
  flights: { name: string; color: string; points: WindPoint[] }[],
  t: number,
  u: Units
): { name: string; color: string; text: string }[] {
  return flights.flatMap(({ name, color, points }) => {
    const w = windAt(points, t);
    return w ? [{ name, color, text: windText(w, u) }] : [];
  });
}

/** Every value of a flight at fix index i that exists, as label and formatted text. Wind needs the time. */
export function valuesAt(
  series: Partial<Record<ChartMode, ArrayLike<number>>>,
  wind: WindPoint | null,
  i: number,
  u: Units
): { label: string; text: string }[] {
  const rows: { label: string; text: string }[] = [];
  for (const mode of CHART_MODES) {
    if (mode === 'wind') {
      if (wind) {
        rows.push({
          label: chartModeLabel(mode),
          text: windText(wind, u)
        });
      }

      continue;
    }

    const v = series[mode]?.[i];
    if (v != null && Number.isFinite(v)) rows.push({ label: chartModeLabel(mode), text: formatChartValue(mode, v, u) });
  }

  return rows;
}

/** Fix index of a time in seconds on the studio clock. */
export const fixIndexAt = (lf: Pick<ChartValueFlight, 'flight'>, t: number) => indexAt(lf.flight.fixes, t * 1000);

export interface CsvColumn {
  header: string;
  values: ArrayLike<number>;
}

/** CSV text: an ISO time column, then one column per value. NaN and missing values stay empty. */
export function chartCsv(times: number[], columns: CsvColumn[]): string {
  const num = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '');
  const lines = [['time', ...columns.map((c) => c.header)].join(',')];
  times.forEach((t, i) => lines.push([new Date(t).toISOString(), ...columns.map((c) => num(c.values[i]))].join(',')));
  return lines.join('\n') + '\n';
}

/** Time and all values of a flight per fix, in the display units. Wind lands on the fix nearest to each sample. */
export function flightCsv(lf: ChartValueFlight, u: Units): string {
  const fixes = lf.flight.fixes;
  const columns: CsvColumn[] = [];
  for (const mode of CHART_MODES) {
    const s = fixSeries(lf, mode);
    if (!s) continue;
    const unit = scaleUnit(chartUnit(mode), u);
    columns.push({ header: `${chartModeLabel(mode)} (${unit.label})`, values: Array.from(s, unit.to) });
  }

  const speed = new Float32Array(fixes.length).fill(NaN);
  const dir = new Float32Array(fixes.length).fill(NaN);
  const unit = scaleUnit('speed', u);
  for (const p of windPoints(lf)) {
    const i = fixIndexAt(lf, p.t);
    speed[i] = unit.to(p.speed);
    dir[i] = p.direction;
  }

  columns.push({ header: `${chartModeLabel('wind')} (${unit.label})`, values: speed });
  columns.push({ header: `${chartModeLabel('wind')} (°)`, values: dir });
  return chartCsv(
    // Real clock times, without the playback offset.
    fixes.map((f) => f.t - lf.timeOffset),
    columns
  );
}
