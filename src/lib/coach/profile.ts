import { BANK_BANDS, type CoachItem, type Tally } from './figures';

/** Full circles below which the numbers are shown as a first impression only. */
export const MIN_CIRCLES = 20;

export interface Profile {
  flights: number;
  circles: number;
  /** True with at least MIN_CIRCLES circles. */
  enough: boolean;
  /** Degrees, metres, -1..1 and m/s. Null without data. */
  bank: number | null;
  radius: number | null;
  centring: number | null;
  climb: number | null;
  /** Share of circling time turned to the left, 0..1. */
  leftShare: number | null;
  bands: { from: number; to: number | null; circles: number; climb: number | null }[];
}

const mean = (items: CoachItem[], key: 'bank' | 'radius' | 'centring') => {
  const t = items.reduce<Tally>((s, i) => ({ sum: s.sum + i.figures[key].sum, n: s.n + i.figures[key].n }), {
    sum: 0,
    n: 0
  });
  return t.n ? t.sum / t.n : null;
};

export function profile(items: CoachItem[]): Profile {
  const sum = (v: (i: CoachItem) => number) => items.reduce((s, i) => s + v(i), 0);
  const circles = sum((i) => i.figures.circles);
  const left = sum((i) => i.figures.leftS);
  const turning = left + sum((i) => i.figures.rightS);
  const circleS = sum((i) => i.figures.circleS);

  return {
    flights: items.length,
    circles,
    enough: circles >= MIN_CIRCLES,
    bank: mean(items, 'bank'),
    radius: mean(items, 'radius'),
    centring: mean(items, 'centring'),
    climb: circleS ? sum((i) => i.figures.climbM) / circleS : null,
    leftShare: turning ? left / turning : null,
    bands: BANK_BANDS.map((from, k) => {
      const s = sum((i) => i.figures.bands[k].s);
      return {
        from,
        to: BANK_BANDS[k + 1] ?? null,
        circles: sum((i) => i.figures.bands[k].n),
        climb: s ? sum((i) => i.figures.bands[k].climbM) / s : null
      };
    })
  };
}
