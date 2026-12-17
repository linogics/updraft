import { describe, expect, it } from 'vitest';

import { boxOf, EMPTY_FORM, monthBars, statTotals, toFilter } from './filter';

const stat = (year: number, month: number, flights: number, over50 = 0) => ({
  year,
  month,
  flights,
  totalKm: flights * 10,
  maxKm: flights,
  over50,
  over100: 0,
  over200: 0
});

describe('toFilter', () => {
  it('leaves an empty form empty', () => {
    expect(toFilter(EMPTY_FORM)).toEqual({ filter: {} });
  });

  it('keeps only what is set, with sorted unique months', () => {
    const box = { south: 46, west: 7, north: 47, east: 8 };
    expect(
      toFilter({
        ...EMPTY_FORM,
        boxes: { ...EMPTY_FORM.boxes, takeoff: box },
        months: [7, 6, 7, 13],
        gliderClass: ' EN-B ',
        minKm: 20
      })
    ).toEqual({ filter: { takeoff: box, months: [6, 7], gliderClass: 'EN-B', minKm: 20 } });
  });

  it('refuses a crossed box wider than 5 degrees but allows it for takeoff', () => {
    const wide = { south: 40, west: 0, north: 41, east: 6 };
    expect(toFilter({ ...EMPTY_FORM, boxes: { ...EMPTY_FORM.boxes, crossed: wide } })).toEqual({
      error: 'crossed_size'
    });
    expect(toFilter({ ...EMPTY_FORM, boxes: { ...EMPTY_FORM.boxes, takeoff: wide } })).toHaveProperty('filter');
  });

  it('refuses bad boxes, years and distances', () => {
    expect(
      toFilter({ ...EMPTY_FORM, boxes: { ...EMPTY_FORM.boxes, landing: { south: 5, west: 0, north: 1, east: 1 } } })
    ).toEqual({
      error: 'box'
    });
    expect(toFilter({ ...EMPTY_FORM, yearFrom: 2026, yearTo: 2020 })).toEqual({ error: 'years' });
    expect(toFilter({ ...EMPTY_FORM, minKm: 50, maxKm: 10 })).toEqual({ error: 'km' });
  });
});

describe('boxOf', () => {
  it('orders the corners', () => {
    expect(boxOf({ lat: 47, lon: 8 }, { lat: 46, lon: 7 })).toEqual({ south: 46, north: 47, west: 7, east: 8 });
  });
});

describe('stats', () => {
  const stats = [stat(2026, 7, 3, 1), stat(2025, 12, 2), stat(2026, 1, 1)];

  it('orders bars by month and labels them', () => {
    expect(monthBars(stats, 'flights')).toEqual([
      { label: '2025-12', value: 2 },
      { label: '2026-01', value: 1 },
      { label: '2026-07', value: 3 }
    ]);
  });

  it('sums the months', () => {
    expect(statTotals(stats)).toMatchObject({ flights: 6, totalKm: 60, maxKm: 3, over50: 1 });
  });
});
