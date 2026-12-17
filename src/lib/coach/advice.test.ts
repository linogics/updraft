import { describe, expect, it } from 'vitest';

import { advice, BREAK_DAYS } from './advice';
import { monthFlight } from './testData';

const today = '2026-06-30';
const rules = (items: Parameters<typeof advice>[0], last: string | null = today) =>
  advice(items, last, today).map((a) => a.rule);

const bands = (flatS: number, flatM: number, steepS: number, steepM: number) => [
  { n: 0, s: 0, climbM: 0 },
  { n: flatS / 20, s: flatS, climbM: flatM },
  { n: 0, s: 0, climbM: 0 },
  { n: steepS / 20, s: steepS, climbM: steepM }
];

describe('advice', () => {
  it('says nothing without data', () => {
    expect(rules([], null)).toEqual([]);
  });

  it('flags a break of more than six weeks', () => {
    expect(BREAK_DAYS).toBe(42);
    expect(rules([], '2026-05-19')).toEqual([]);
    expect(advice([], '2026-05-18', today)).toEqual([{ rule: 'break', days: 43, flights: [] }]);
  });

  it('flags many low circles only with enough of them', () => {
    const terrain = (lowCircles: number, circles: number) => ({
      ...monthFlight('2026-06-01', { circles }),
      terrain: { circles, lowCircles, leeS: null }
    });
    expect(rules([terrain(4, 20)])).toEqual([]);
    expect(rules([terrain(5, 40)])).toEqual([]);
    expect(advice([terrain(8, 40)], today, today)).toEqual([
      { rule: 'low', low: 8, circles: 40, flights: [{ id: '2026-06-01', date: '2026-06-01' }] }
    ]);
  });

  it('flags lee side time and puts it first', () => {
    const item = { ...monthFlight('2026-06-01'), terrain: { circles: 0, lowCircles: 0, leeS: 90 } };
    expect(rules([item], '2026-01-01')).toEqual(['lee', 'break']);
  });

  it('flags steep circles only when they climb less', () => {
    const better = monthFlight('2026-06-01', { circles: 30, bands: bands(400, 400, 200, 240) });
    const worse = monthFlight('2026-06-01', { circles: 30, bands: bands(400, 400, 200, 100) });
    expect(rules([better])).toEqual([]);
    expect(advice([worse], today, today)[0]).toMatchObject({ rule: 'steep', steep: 10, climb: 0.5, other: 1 });
  });

  it('flags a lot of time in weak climbs', () => {
    expect(rules([monthFlight('2026-06-01', { thermalS: 500, weakS: 500 })])).toEqual([]);
    expect(rules([monthFlight('2026-06-01', { thermalS: 1000, weakS: 300 })])).toEqual([]);
    expect(rules([monthFlight('2026-06-01', { thermalS: 1000, weakS: 400 })])).toEqual(['weak']);
  });
});
