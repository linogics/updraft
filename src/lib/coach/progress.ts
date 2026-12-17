import { monthly } from '../domain/logbook';
import type { CoachItem } from './figures';
import { profile } from './profile';

/** A month with fewer circles shows no value, one odd climb would look like a trend. */
export const MIN_MONTH_CIRCLES = 10;
const MAX_MONTHS = 12;

export interface MonthProgress {
  /** YYYY-MM. */
  month: string;
  circles: number;
  centring: number | null;
  climb: number | null;
  bank: number | null;
}

/** One entry per month from the first to the last month with circles, at most the last 12. */
export function progress(items: CoachItem[]): MonthProgress[] {
  const months = items
    .filter((i) => i.figures.circles)
    .map((i) => i.date.slice(0, 7))
    .sort();
  if (!months.length) return [];

  const index = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5));
  const [first, last] = [months[0], months[months.length - 1]];
  const count = Math.min(MAX_MONTHS, index(last) - index(first) + 1);
  // monthly() reads only the date, it gives the month keys without gaps.
  const keys = monthly([], count, new Date(`${last}-01`), () => 0);

  return keys.map(({ month }) => {
    const p = profile(items.filter((i) => i.date.startsWith(month)));
    const enough = p.circles >= MIN_MONTH_CIRCLES;
    return {
      month,
      circles: p.circles,
      centring: enough ? p.centring : null,
      climb: enough ? p.climb : null,
      bank: enough ? p.bank : null
    };
  });
}
