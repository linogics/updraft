import { describe, expect, it } from 'vitest';

import { progress } from './progress';
import { monthFlight } from './testData';

const flight = (date: string, circles: number) =>
  monthFlight(date, { circles, bank: { sum: 30 * circles, n: circles }, circleS: 20, climbM: 10 });

describe('progress', () => {
  it('is empty without circles', () => {
    expect(progress([monthFlight('2026-01-01')])).toEqual([]);
  });

  it('lists every month from first to last, with gaps for thin ones', () => {
    const out = progress([flight('2025-11-03', 10), flight('2026-01-05', 4), flight('2026-02-01', 12)]);
    expect(out.map((m) => m.month)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
    expect(out.map((m) => m.bank)).toEqual([30, null, null, 30]);
    expect(out.map((m) => m.circles)).toEqual([10, 0, 4, 12]);
  });

  it('keeps the last 12 months', () => {
    const out = progress([flight('2024-01-01', 10), flight('2026-02-01', 10)]);
    expect(out).toHaveLength(12);
    expect(out[0].month).toBe('2025-03');
  });
});
