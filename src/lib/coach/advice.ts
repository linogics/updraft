import { BANK_BANDS, type CoachItem, STEEP_BANK } from './figures';

/** Days without a flight that count as a long break, six weeks. */
export const BREAK_DAYS = 42;
/** Only the newest flights get ground heights, so the advice is about recent flying. */
export const ADVICE_RECENT = 20;
/** Seconds low on the lee side in strong wind, added up. */
export const MIN_LEE_S = 60;
/** Low circles: at least this many and this share of all circles with ground heights. */
export const MIN_LOW_CIRCLES = 5;
export const LOW_SHARE = 0.2;
/** Steep circles: at least this many steep and as many flatter ones. */
export const MIN_STEEP_CIRCLES = 10;
/** m/s the steep circles must climb less than the flatter ones. */
export const STEEP_COST = 0.2;
/** Weak climbs: at least this much climbing and this share of it in weak climbs. */
export const MIN_THERMAL_S = 600;
export const WEAK_SHARE = 0.4;

export interface FlightRef {
  id: string;
  date: string;
}

export type Advice = { flights: FlightRef[] } & (
  | { rule: 'lee'; seconds: number }
  | { rule: 'low'; low: number; circles: number }
  | { rule: 'break'; days: number }
  | { rule: 'steep'; steep: number; climb: number; other: number }
  | { rule: 'weak'; share: number }
);

const EVIDENCE = 3;

/** The flights that add most to a rule, at most EVIDENCE. */
function top(items: CoachItem[], value: (i: CoachItem) => number): FlightRef[] {
  return items
    .filter((i) => value(i) > 0)
    .sort((a, b) => value(b) - value(a))
    .slice(0, EVIDENCE)
    .map(({ id, date }) => ({ id, date }));
}

/** Advice in order of priority, safety first. `lastFlight` and `today` are YYYY-MM-DD. */
export function advice(items: CoachItem[], lastFlight: string | null, today: string): Advice[] {
  const out: Advice[] = [];
  const sum = (v: (i: CoachItem) => number) => items.reduce((s, i) => s + v(i), 0);

  const lee = (i: CoachItem) => i.terrain?.leeS ?? 0;
  const seconds = sum(lee);
  if (seconds >= MIN_LEE_S) out.push({ rule: 'lee', seconds, flights: top(items, lee) });

  const lowOf = (i: CoachItem) => i.terrain?.lowCircles ?? 0;
  const low = sum(lowOf);
  const circles = sum((i) => i.terrain?.circles ?? 0);
  if (low >= MIN_LOW_CIRCLES && low >= LOW_SHARE * circles) {
    out.push({ rule: 'low', low, circles, flights: top(items, lowOf) });
  }

  const days = lastFlight ? Math.round((Date.parse(today) - Date.parse(lastFlight)) / 86_400_000) : 0;
  if (days > BREAK_DAYS) out.push({ rule: 'break', days, flights: [] });

  const last = BANK_BANDS.indexOf(STEEP_BANK);
  const band = (i: CoachItem, steep: boolean) => i.figures.bands.filter((_, k) => k >= last === steep);
  const total = (steep: boolean, key: 'n' | 's' | 'climbM') =>
    sum((i) => band(i, steep).reduce((s, b) => s + b[key], 0));
  const steep = total(true, 'n');
  if (steep >= MIN_STEEP_CIRCLES && total(false, 'n') >= MIN_STEEP_CIRCLES) {
    const climb = total(true, 'climbM') / total(true, 's');
    const other = total(false, 'climbM') / total(false, 's');
    if (climb <= other - STEEP_COST) {
      out.push({ rule: 'steep', steep, climb, other, flights: top(items, (i) => i.figures.bands[last].n) });
    }
  }

  const thermal = sum((i) => i.figures.thermalS);
  const weak = sum((i) => i.figures.weakS);
  if (thermal >= MIN_THERMAL_S && weak >= WEAK_SHARE * thermal) {
    out.push({ rule: 'weak', share: weak / thermal, flights: top(items, (i) => i.figures.weakS) });
  }

  return out;
}
