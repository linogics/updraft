// The form of the discover page as plain data, and its conversion to a search filter.
import type { BBox, DiscoverFilter, MonthStat } from '../sync/api/http';

export type BoxKind = 'crossed' | 'takeoff' | 'landing';

export interface DiscoverForm {
  boxes: Record<BoxKind, BBox | null>;
  months: number[];
  yearFrom: number | null;
  yearTo: number | null;
  gliderClass: string;
  minKm: number | null;
  maxKm: number | null;
}

export const EMPTY_FORM: DiscoverForm = {
  boxes: { crossed: null, takeoff: null, landing: null },
  months: [],
  yearFrom: null,
  yearTo: null,
  gliderClass: '',
  minKm: null,
  maxKm: null
};

/** The widest the server accepts for the crossed box, in degrees each way. */
export const MAX_CROSSED_DEG = 5;

export type FormError = 'box' | 'crossed_size' | 'years' | 'km';

/** The box between two corners, in any order. */
export const boxOf = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): BBox => ({
  south: Math.min(a.lat, b.lat),
  north: Math.max(a.lat, b.lat),
  west: Math.min(a.lon, b.lon),
  east: Math.max(a.lon, b.lon)
});

const validBox = (b: BBox) =>
  [b.south, b.north].every((v) => Math.abs(v) <= 90) &&
  [b.west, b.east].every((v) => Math.abs(v) <= 180) &&
  b.south < b.north &&
  b.west < b.east;

/** A form is checked here so a refusal of the server stays a rare case. Months are sorted and unique. */
export function toFilter(form: DiscoverForm): { filter: DiscoverFilter } | { error: FormError } {
  const filter: DiscoverFilter = {};
  for (const kind of ['crossed', 'takeoff', 'landing'] as const) {
    const box = form.boxes[kind];
    if (!box) continue;
    if (!validBox(box)) return { error: 'box' };

    if (kind === 'crossed' && (box.north - box.south > MAX_CROSSED_DEG || box.east - box.west > MAX_CROSSED_DEG)) {
      return { error: 'crossed_size' };
    }

    filter[kind] = box;
  }

  const { yearFrom, yearTo, minKm, maxKm } = form;
  if (yearFrom !== null && yearTo !== null && yearFrom > yearTo) return { error: 'years' };
  if (minKm !== null && maxKm !== null && minKm > maxKm) return { error: 'km' };

  const months = [...new Set(form.months.filter((m) => m >= 1 && m <= 12))].sort((a, b) => a - b);
  if (months.length) filter.months = months;
  if (yearFrom !== null) filter.yearFrom = yearFrom;
  if (yearTo !== null) filter.yearTo = yearTo;
  if (form.gliderClass.trim()) filter.gliderClass = form.gliderClass.trim();
  if (minKm !== null) filter.minKm = minKm;
  if (maxKm !== null) filter.maxKm = maxKm;
  return { filter };
}

export type StatMetric = 'flights' | 'totalKm' | 'maxKm' | 'over50' | 'over100' | 'over200';

/** One bar per month with data, oldest first. The label is `YYYY-MM`. */
export function monthBars(stats: MonthStat[], metric: StatMetric): { label: string; value: number }[] {
  return [...stats]
    .sort((a, b) => a.year - b.year || a.month - b.month)
    .map((s) => ({ label: `${s.year}-${String(s.month).padStart(2, '0')}`, value: s[metric] }));
}

/** Sums over all months, for the readouts above the charts. */
export function statTotals(stats: MonthStat[]) {
  return stats.reduce(
    (t, s) => ({
      flights: t.flights + s.flights,
      totalKm: t.totalKm + s.totalKm,
      maxKm: Math.max(t.maxKm, s.maxKm),
      over50: t.over50 + s.over50,
      over100: t.over100 + s.over100,
      over200: t.over200 + s.over200
    }),
    { flights: 0, totalKm: 0, maxKm: 0, over50: 0, over100: 0, over200: 0 }
  );
}
