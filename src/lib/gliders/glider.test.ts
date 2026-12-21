import { describe, expect, it } from 'vitest';

import { checkNotice, type Glider, parseGlider, sameGlider } from './glider';
import { gliderStats } from './stats';

const glider: Glider = {
  id: 'g1',
  name: 'Aspen',
  brand: 'Advance',
  model: 'Alpha',
  size: 'M',
  class: 'B',
  colors: { main: '#e63946', accent: '#f1faee', detail: '#1d3557' },
  polar: { vMinSink: 9.5, minSink: 1.1, vBestGlide: 11, bestGlide: 9, vTop: 15 },
  createdAt: 1,
  updatedAt: 2
};

describe('parseGlider', () => {
  it('returns a clean copy and accepts a missing polar', () => {
    expect(parseGlider({ ...glider, extra: 1 })).toEqual(glider);
    expect(parseGlider({ ...glider, polar: null, class: '' })).toMatchObject({ polar: null, class: '' });
  });

  it('keeps a valid pattern, accepts records without one and rejects an unknown one', () => {
    expect(parseGlider({ ...glider, pattern: 'stripes' })?.pattern).toBe('stripes');
    expect(parseGlider(glider)).not.toHaveProperty('pattern');
    expect(parseGlider({ ...glider, pattern: 'dots' })).toBeNull();
  });

  it('keeps an optional stall speed and rejects a broken one', () => {
    const polar = { ...glider.polar!, vStall: 7 };
    expect(parseGlider({ ...glider, polar })?.polar).toEqual(polar);
    expect(parseGlider(glider)?.polar).not.toHaveProperty('vStall');
    for (const vStall of [10, 0, '7', null]) expect(parseGlider({ ...glider, polar: { ...polar, vStall } })).toBeNull();
  });

  it('keeps an optional check date and rejects a broken one', () => {
    expect(parseGlider({ ...glider, checkDue: '2028-02-29' })?.checkDue).toBe('2028-02-29');
    expect(parseGlider(glider)).not.toHaveProperty('checkDue');
    for (const checkDue of ['2027-02-29', '2027-2-1', '', 1, null]) {
      expect(parseGlider({ ...glider, checkDue })).toBeNull();
    }
  });

  it('rejects invalid records', () => {
    expect(parseGlider({ ...glider, name: ' ' })).toBeNull();
    expect(parseGlider({ ...glider, class: 'E' })).toBeNull();
    expect(parseGlider({ ...glider, colors: { ...glider.colors, main: 'red' } })).toBeNull();
    expect(parseGlider({ ...glider, polar: { ...glider.polar, vTop: 1 } })).toBeNull();
    expect(parseGlider({ ...glider, polar: undefined })).toBeNull();
    expect(parseGlider(null)).toBeNull();
  });
});

describe('checkNotice', () => {
  it('starts 30 days before the date and turns overdue the day after', () => {
    const at = (today: string) => checkNotice('2027-03-31', today);
    expect(at('2027-02-28')).toBeNull();
    expect(at('2027-03-01')).toBe('soon');
    expect(at('2027-03-31')).toBe('soon');
    expect(at('2027-04-01')).toBe('overdue');
    expect(checkNotice(undefined, '2027-03-31')).toBeNull();
  });
});

describe('gliderStats', () => {
  const f = (id: string, date: string, min: number, g: string | null) => ({
    id,
    date,
    startTime: 0,
    endTime: min * 60_000,
    glider: g
  });
  const flights = [
    f('a', '2026-05-01', 60, 'aspen'),
    f('b', '2026-06-01', 120, ' Aspen '),
    f('c', '2026-07-01', 30, 'Other')
  ];

  it('links by name without case and counts airtime, longest, best XC and dates', () => {
    expect(sameGlider(' Aspen', 'aspen ')).toBe(true);
    expect(gliderStats(flights, glider, { a: 40, b: 25, c: 99 })).toEqual({
      flights: 2,
      airtime: 3 * 3600,
      longest: 2 * 3600,
      bestXc: 40,
      first: '2026-05-01',
      last: '2026-06-01'
    });
  });

  it('is empty for a glider without flights', () => {
    expect(gliderStats([], glider, {})).toEqual({
      flights: 0,
      airtime: 0,
      longest: 0,
      bestXc: null,
      first: null,
      last: null
    });
  });
});
