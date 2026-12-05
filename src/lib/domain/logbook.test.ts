import { describe, expect, it } from 'vitest';

import {
  badgesEmptyReason,
  breakdown,
  cleanTags,
  filterFlights,
  filterFromQuery,
  filterToQuery,
  hasExtraFilter,
  monthly,
  NO_FILTER,
  totals,
  totalXcPoints,
  yearly
} from './logbook';

const HOUR = 3_600_000;
const flight = (date: string, hours: number) => ({ date, startTime: 0, endTime: hours * HOUR });
const hoursOf = (f: { startTime: number; endTime: number }) => (f.endTime - f.startTime) / HOUR;

describe('logbook', () => {
  it('sums known xc points', () => {
    const fs = [
      { id: 'a', ...flight('2026-01-01', 1) },
      { id: 'b', ...flight('2026-02-01', 1) },
      { id: 'c', ...flight('2026-03-01', 1) }
    ];
    const points = { a: 10.5, b: 4 };
    expect(totalXcPoints(fs, points)).toBe(14.5);
  });

  it('sums flights and airtime', () => {
    expect(totals([flight('2026-01-01', 1), flight('2026-01-02', 0.5)])).toEqual({ flights: 2, seconds: 5400 });
  });

  it('buckets hours per month and drops months out of range', () => {
    const out = monthly(
      [flight('2026-11-03', 2), flight('2026-11-20', 1), flight('2026-09-01', 0.5), flight('2025-01-01', 9)],
      3,
      new Date('2026-11-22T12:00:00Z'),
      hoursOf
    );
    expect(out).toEqual([
      { month: '2026-09', value: 0.5, count: 1 },
      { month: '2026-10', value: 0, count: 0 },
      { month: '2026-11', value: 3, count: 2 }
    ]);
  });

  it('sums track km and counts flights so the caller can average', () => {
    const fs = [
      { ...flight('2026-11-03', 1), trackKm: 30 },
      { ...flight('2026-11-20', 3), trackKm: 10 },
      { ...flight('2026-11-21', 2), trackKm: undefined }
    ];
    const [m] = monthly(fs, 1, new Date('2026-11-22T12:00:00Z'), (f) => f.trackKm ?? 0);
    expect(m).toEqual({ month: '2026-11', value: 40, count: 3 });

    const [y] = yearly(fs, hoursOf);
    expect(y.value / y.count).toBe(2);
  });

  it('crosses the year boundary', () => {
    expect(monthly([], 2, new Date('2026-01-10T00:00:00Z'), hoursOf).map((m) => m.month)).toEqual([
      '2025-12',
      '2026-01'
    ]);
  });

  it('breaks down by site with Unknown label, by hours', () => {
    const rows = breakdown(
      [
        { ...flight('2026-01-01', 1), site: 'A', maxAlt: 1000 },
        { ...flight('2026-01-02', 2), site: null },
        { ...flight('2026-01-03', 0.5), site: 'A', maxAlt: 2000 }
      ],
      'site'
    );
    expect(rows.map((r) => r.label)).toEqual(['Unknown', 'A']);
    expect(rows[1]).toEqual({ label: 'A', flights: 2, hours: 1.5, maxAlt: 2000, longestMin: 60 });
    expect(rows[0].maxAlt).toBeUndefined();
  });

  it('breaks down by year newest first and fills yearly gaps', () => {
    const fs = [flight('2024-05-01', 1), flight('2026-05-01', 2)];
    expect(breakdown(fs, 'year').map((r) => r.label)).toEqual(['2026', '2024']);
    expect(yearly(fs, hoursOf)).toEqual([
      { year: '2024', value: 1, count: 1 },
      { year: '2025', value: 0, count: 0 },
      { year: '2026', value: 2, count: 1 }
    ]);
    expect(yearly([], hoursOf)).toEqual([]);
  });
});

describe('cleanTags', () => {
  it('trims, cuts to 32 characters and drops empty and duplicate tags', () => {
    expect(cleanTags([' a ', 'A', '', '  ', 'b'])).toEqual(['a', 'b']);
    expect(cleanTags(['x'.repeat(40)])[0]).toHaveLength(32);
  });
});

describe('logbook tags', () => {
  const fs = [
    { ...flight('2026-01-01', 1), tags: ['Thermik', 'Soaring'] },
    { ...flight('2026-01-02', 2), tags: ['thermik'] },
    { ...flight('2026-01-03', 0.5) }
  ];

  it('filters by exact tag ignoring case and searches tags', () => {
    const run = (f: Partial<typeof NO_FILTER>) => filterFlights(fs, { ...NO_FILTER, ...f }).map((x) => x.date);
    expect(run({ tag: 'THERMIK' })).toEqual(['2026-01-01', '2026-01-02']);
    expect(run({ tag: 'therm' })).toEqual([]);
    expect(run({ q: 'soar' })).toEqual(['2026-01-01']);
  });

  it('round trips the tag in the query', () => {
    const f = { ...NO_FILTER, tag: 'Soaring' };
    expect(filterFromQuery(filterToQuery(f))).toEqual(f);
  });

  it('breaks down by tag ignoring case, a flight counts in each tag and untagged ones go under none', () => {
    const rows = breakdown(fs, 'tag');
    expect(rows.map((r) => [r.label, r.flights])).toEqual([
      ['Thermik', 2],
      ['Soaring', 1],
      ['No tag', 1]
    ]);
  });
});

describe('logbook filter', () => {
  const fs = [
    { ...flight('2026-03-01', 1), site: 'Brauneck', glider: 'Iota', pilot: 'Ann', trackKm: 20 },
    { ...flight('2026-05-10', 3), site: 'Wallberg', glider: 'Zeno', notes: 'Rotor day', trackKm: 80 },
    { ...flight('2026-06-01', 0.25) }
  ];
  const run = (f: Partial<typeof NO_FILTER>) => filterFlights(fs, { ...NO_FILTER, ...f }).map((x) => x.date);

  it('keeps everything without a filter', () => expect(run({})).toHaveLength(3));
  it('searches site, glider, pilot and notes', () => {
    expect(run({ q: ' braun ' })).toEqual(['2026-03-01']);
    expect(run({ q: 'ZENO' })).toEqual(['2026-05-10']);
    expect(run({ q: 'ann' })).toEqual(['2026-03-01']);
    expect(run({ q: 'rotor' })).toEqual(['2026-05-10']);
  });
  it('filters by inclusive date range', () => {
    expect(run({ from: '2026-05-10' })).toEqual(['2026-05-10', '2026-06-01']);
    expect(run({ to: '2026-05-10' })).toEqual(['2026-03-01', '2026-05-10']);
  });
  it('matches site and glider exactly, ignoring case', () => {
    expect(run({ site: 'wallberg' })).toEqual(['2026-05-10']);
    expect(run({ site: 'wall' })).toEqual([]);
    expect(run({ glider: 'IOTA' })).toEqual(['2026-03-01']);
  });
  it('filters by track length and duration', () => {
    expect(run({ minKm: 50 })).toEqual(['2026-05-10']);
    expect(run({ minMin: 60 })).toEqual(['2026-03-01', '2026-05-10']);
  });
  it('combines fields', () => {
    expect(run({ q: 'a', minKm: 10, to: '2026-04-01' })).toEqual(['2026-03-01']);
  });
  it('round trips the query and writes only active fields', () => {
    const f = {
      q: 'x',
      from: '2026-01-01',
      to: '2026-02-01',
      site: 'A',
      glider: 'B',
      tag: 'T',
      minKm: 12.5,
      minMin: 30
    };
    expect(filterFromQuery(filterToQuery(f))).toEqual(f);
    expect(filterToQuery(NO_FILTER).size).toBe(0);
  });
  it('drops garbage', () => {
    const q = new URLSearchParams('from=yesterday&to=2026-1-1&km=abc&min=-4');
    expect(filterFromQuery(q)).toEqual(NO_FILTER);
    expect(filterFromQuery(new URLSearchParams('km=Infinity')).minKm).toBe(0);
  });
});

describe('hasExtraFilter', () => {
  it('ignores the search text and spots every other field', () => {
    expect(hasExtraFilter({ ...NO_FILTER, q: 'alps' })).toBe(false);
    expect(hasExtraFilter(NO_FILTER)).toBe(false);
    for (const f of [
      { from: '2026-01-01' },
      { to: 'x' },
      { site: 'x' },
      { glider: 'x' },
      { tag: 'x' },
      { minKm: 5 },
      { minMin: 5 }
    ]) {
      expect(hasExtraFilter({ ...NO_FILTER, ...f })).toBe(true);
    }
  });
});

describe('badgesEmptyReason', () => {
  it('tells an empty logbook from one without flights that count', () => {
    expect(badgesEmptyReason(0, 0)).toBe('no-flights');
    expect(badgesEmptyReason(2, 0)).toBe('none-count');
    expect(badgesEmptyReason(2, 1)).toBeNull();
  });
});
