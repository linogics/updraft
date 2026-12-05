import { m } from '../paraglide/messages';

interface Logged {
  id?: string;
  date: string;
  startTime: number;
  endTime: number;
  site?: string | null;
  glider?: string | null;
  maxAlt?: number;
  pilot?: string;
  notes?: string;
  trackKm?: number;
  tags?: string[];
}

export interface LogFilter {
  q: string;
  from: string;
  to: string;
  site: string;
  glider: string;
  tag: string;
  minKm: number;
  minMin: number;
}

export const NO_FILTER: LogFilter = { q: '', from: '', to: '', site: '', glider: '', tag: '', minKm: 0, minMin: 0 };

/** True when any filter besides the search text is set. */
export function hasExtraFilter(f: LogFilter): boolean {
  const { q: _q, ...rest } = f;
  const { q: _n, ...none } = NO_FILTER;
  return (Object.keys(none) as (keyof typeof none)[]).some((k) => rest[k] !== none[k]);
}

/** Trims each tag to 32 characters, drops empty ones and case-insensitive duplicates. The first spelling stays. */
export function cleanTags(tags: string[]): string[] {
  const seen = new Set<string>();
  return tags
    .map((t) => t.trim().slice(0, 32).trim())
    .filter((t) => {
      const k = t.toLowerCase();
      if (!t || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

/** Flights that match every active field. Empty or zero fields are off. */
export function filterFlights<T extends Logged>(flights: T[], f: LogFilter): T[] {
  const q = f.q.trim().toLowerCase();
  const site = f.site.trim().toLowerCase();
  const glider = f.glider.trim().toLowerCase();
  const tag = f.tag.trim().toLowerCase();
  return flights.filter(
    (x) =>
      (!q || [x.site, x.glider, x.pilot, x.notes, ...(x.tags ?? [])].some((v) => v?.toLowerCase().includes(q))) &&
      (!f.from || x.date >= f.from) &&
      (!f.to || x.date <= f.to) &&
      (!site || x.site?.toLowerCase() === site) &&
      (!glider || x.glider?.toLowerCase() === glider) &&
      (!tag || x.tags?.some((t) => t.toLowerCase() === tag)) &&
      (x.trackKm ?? 0) >= f.minKm &&
      (x.endTime - x.startTime) / 60_000 >= f.minMin
  );
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = (v: string | null) => (v && ISO_DATE.test(v) ? v : '');
const positive = (v: string | null) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

export function filterFromQuery(q: URLSearchParams): LogFilter {
  return {
    q: q.get('q') ?? '',
    from: date(q.get('from')),
    to: date(q.get('to')),
    site: q.get('site') ?? '',
    glider: q.get('glider') ?? '',
    tag: q.get('tag') ?? '',
    minKm: positive(q.get('km')),
    minMin: positive(q.get('min'))
  };
}

/** Writes only the active fields. */
export function filterToQuery(f: LogFilter): URLSearchParams {
  // Plain builder, not reactive state.
  const out = new URLSearchParams();
  for (const k of ['q', 'from', 'to', 'site', 'glider', 'tag'] as const) if (f[k]) out.set(k, f[k]);
  if (f.minKm) out.set('km', String(f.minKm));
  if (f.minMin) out.set('min', String(f.minMin));
  return out;
}

/** Number of flights and airtime in seconds. */
export function totals(flights: Logged[]): { flights: number; seconds: number } {
  const seconds = flights.reduce((sum, f) => sum + (f.endTime - f.startTime) / 1000, 0);
  return { flights: flights.length, seconds };
}

/** Sum of `value` and flight count per calendar month (YYYY-MM), the last `months` months up to `now`, oldest first. */
export function monthly<T extends Logged>(
  flights: T[],
  months: number,
  now: Date,
  value: (f: T) => number
): { month: string; value: number; count: number }[] {
  const out = Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1 - i), 1));
    return { month: d.toISOString().slice(0, 7), value: 0, count: 0 };
  });
  const index = new Map(out.map((m, i) => [m.month, i]));
  for (const f of flights) {
    const i = index.get(f.date.slice(0, 7));
    if (i === undefined) continue;
    out[i].value += value(f);
    out[i].count++;
  }

  return out;
}

/** Sum of the known XC points, keyed by flight id. Flights without an entry count as zero. */
export function totalXcPoints(flights: Logged[], points: Record<string, number>): number {
  return flights.reduce((sum, f) => sum + (f.id ? (points[f.id] ?? 0) : 0), 0);
}

export interface BreakdownRow {
  label: string;
  flights: number;
  hours: number;
  maxAlt?: number;
  longestMin: number;
}

/** Flights grouped by year, site, glider or tag. A flight counts in each of its tags. Years sort newest first, the rest by hours. */
export function breakdown(flights: Logged[], key: 'year' | 'site' | 'glider' | 'tag'): BreakdownRow[] {
  const rows = new Map<string, BreakdownRow>();
  for (const f of flights) {
    const labels =
      key === 'year'
        ? [f.date.slice(0, 4)]
        : key === 'tag'
          ? f.tags?.length
            ? f.tags
            : [m.logbook_tag_none()]
          : [(f[key] ?? '') || m.common_unknown()];
    const min = (f.endTime - f.startTime) / 60_000;
    for (const label of labels) {
      // Tags group without case, the first spelling seen is the label.
      const id = key === 'tag' ? label.toLowerCase() : label;
      const row = rows.get(id) ?? { label, flights: 0, hours: 0, longestMin: 0 };
      row.flights++;
      row.hours += min / 60;
      row.longestMin = Math.max(row.longestMin, min);
      if (f.maxAlt !== undefined) row.maxAlt = Math.max(row.maxAlt ?? -Infinity, f.maxAlt);
      rows.set(id, row);
    }
  }

  const out = [...rows.values()];
  return key === 'year' ? out.sort((a, b) => b.label.localeCompare(a.label)) : out.sort((a, b) => b.hours - a.hours);
}

/** Sum of `value` and flight count per year, oldest first, without gaps between the first and last year. */
export function yearly<T extends Logged>(
  flights: T[],
  value: (f: T) => number
): { year: string; value: number; count: number }[] {
  if (!flights.length) return [];
  const byYear = new Map<number, { value: number; count: number }>();
  for (const f of flights) {
    const y = Number(f.date.slice(0, 4));
    const e = byYear.get(y) ?? { value: 0, count: 0 };
    e.value += value(f);
    e.count++;
    byYear.set(y, e);
  }

  const years = [...byYear.keys()];
  const first = Math.min(...years);
  return Array.from({ length: Math.max(...years) - first + 1 }, (_, i) => ({
    year: String(first + i),
    ...(byYear.get(first + i) ?? { value: 0, count: 0 })
  }));
}

/** Why the badges panel has nothing to show: no flights at all, or none that count (demo and manual ones do not). */
export function badgesEmptyReason(total: number, counted: number): 'no-flights' | 'none-count' | null {
  if (total === 0) return 'no-flights';
  return counted === 0 ? 'none-count' : null;
}
