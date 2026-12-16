import { describe, expect, it } from 'vitest';

import { affected, classify, foehnDay, foehnToday, leeCells, loadFoehn, pairFor, PAIRS } from './foehn';

describe('foehn', () => {
  it('finds the station pair for a place in the Alps', () => {
    expect(pairFor({ lat: 46.0, lon: 7.0 })?.id).toBe('aosta');
    expect(pairFor({ lat: 46.8, lon: 8.2 })?.id).toBe('gotthard');
    expect(pairFor({ lat: 47.1, lon: 11.0 })?.id).toBe('brenner');
    expect(pairFor({ lat: 47.0, lon: 12.7 })?.id).toBe('tauern');
    expect(pairFor({ lat: 47.0, lon: 14.0 })?.id).toBe('carinthia');
    expect(pairFor({ lat: 52, lon: 8 })).toBeUndefined();
    expect(pairFor({ lat: 47, lon: 16 })).toBeUndefined();
  });

  it('classifies the regime from pressure and ridge wind', () => {
    expect(classify(5, 12, 190)).toEqual({ regime: 'south', lee: true });
    expect(classify(-6, 10, 350)).toEqual({ regime: 'north', lee: true });
    // Strong wind from the south without pressure difference: lee waves only.
    expect(classify(1, 12, 170)).toEqual({ regime: 'none', lee: true });
    // Pressure difference but weak or along-ridge wind.
    expect(classify(6, 4, 180)).toEqual({ regime: 'none', lee: false });
    expect(classify(6, 15, 270)).toEqual({ regime: 'none', lee: false });
    expect(classify(NaN, 15, 180)).toEqual({ regime: 'none', lee: false });
  });

  it('marks the lee side of the ridge as affected', () => {
    const gotthard = PAIRS.find((p) => p.id === 'gotthard')!;
    expect(affected({ lat: 47, lon: 8.5 }, gotthard, 'south')).toBe(true);
    expect(affected({ lat: 46.2, lon: 8.5 }, gotthard, 'south')).toBe(false);
    expect(affected({ lat: 46.2, lon: 8.5 }, gotthard, 'north')).toBe(true);
    expect(affected({ lat: 47, lon: 8.5 }, gotthard, 'none')).toBe(false);
    // Visp lies north of Monte Rosa but south of the Gotthard latitude.
    expect(affected({ lat: 46.29, lon: 7.88 }, gotthard, 'south')).toBe(true);
    // Domodossola lies south of the Simplon.
    expect(affected({ lat: 46.12, lon: 8.29 }, gotthard, 'south')).toBe(false);
    expect(affected({ lat: 46.12, lon: 8.29 }, gotthard, 'north')).toBe(true);
  });

  it.each([
    ['Zermatt', 46.02, 7.75, 'north'],
    ['Sion', 46.23, 7.36, 'north'],
    ['Bourg-Saint-Maurice', 45.62, 6.77, 'north'],
    ['Aosta', 45.74, 7.32, 'south'],
    ['Locarno', 46.17, 8.8, 'south'],
    ['St. Moritz', 46.5, 9.84, 'north'],
    ['Scuol', 46.8, 10.3, 'north'],
    ['Livigno', 46.54, 10.13, 'north'],
    ['Santa Maria Val Muestair', 46.6, 10.43, 'south'],
    ['Merano', 46.67, 11.16, 'south'],
    ['Bolzano', 46.5, 11.35, 'south'],
    ['Innsbruck', 47.27, 11.39, 'north'],
    ['Lienz', 46.83, 12.77, 'south'],
    ['Zell am See', 47.32, 12.8, 'north'],
    ['Villach', 46.61, 13.85, 'south'],
    ['Tamsweg', 47.12, 13.81, 'south'],
    ['Radstadt', 47.38, 13.46, 'north'],
    ['Schladming', 47.39, 13.69, 'north'],
    ['Liezen', 47.57, 14.24, 'north']
  ])('puts %s on the side its river drains to', (_, lat, lon, side) => {
    const place = { lat, lon };
    const pair = pairFor(place)!;
    expect(affected(place, pair, 'south')).toBe(side === 'north');
    expect(affected(place, pair, 'north')).toBe(side === 'south');
  });

  it('reads the three points of a pair', async () => {
    const hourly = (p: number, s?: number, d?: number) => ({
      hourly: { time: ['2026-12-14T12:00'], pressure_msl: [p], wind_speed_700hPa: [s], wind_direction_700hPa: [d] }
    });
    const body = [hourly(1020), hourly(1014), hourly(0, 15, 180)];
    const hours = await loadFoehn(PAIRS[0], {
      fetcher: async () => new Response(JSON.stringify(body)),
      store: undefined
    });
    expect(hours).toEqual([{ time: '2026-12-14T12:00', dp: 6, speed: 15, dir: 180, regime: 'south', lee: true }]);
    expect(foehnDay(hours)).toEqual({ regime: 'south', lee: true });
  });

  it('warns for a foehn today on the lee side of the route start only', async () => {
    const hourly = (p: number, s?: number, d?: number) => ({
      hourly: { time: ['2026-12-14T12:00'], pressure_msl: [p], wind_speed_700hPa: [s], wind_direction_700hPa: [d] }
    });
    const body = [hourly(1020), hourly(1014), hourly(0, 15, 180)];
    const options = { fetcher: async () => new Response(JSON.stringify(body)), store: undefined };
    const north = { lat: 47, lon: 8.5 };
    expect(await foehnToday(north, '2026-12-14', options)).toBe(true);
    expect(await foehnToday(north, '2026-12-15', options)).toBe(false);
    expect(await foehnToday({ lat: 46.2, lon: 8.5 }, '2026-12-14', options)).toBe(false);
    expect(await foehnToday(undefined, '2026-12-14', options)).toBe(false);
    expect(await foehnToday({ lat: 52, lon: 8 }, '2026-12-14', options)).toBe(false);
  });

  it('rejects an answer without three points', async () => {
    const fetcher = async () => new Response('{}');
    await expect(loadFoehn(PAIRS[1], { fetcher, store: undefined })).rejects.toThrow('no foehn data');
  });

  it('finds lee slopes facing away from the wind', () => {
    // Ground falls to the north, 200 m per row of 0.01 degrees, about 18 %.
    const size = 5;
    const heights = Array.from({ length: size * size }, (_, i) => 2000 - Math.floor(i / size) * 200);
    // Wind from the south blows north, so the north facing slopes are lee.
    expect(leeCells(heights, size, 0.01, 47, 180)).toHaveLength(9);
    expect(leeCells(heights, size, 0.01, 47, 0)).toHaveLength(0);
  });
});
