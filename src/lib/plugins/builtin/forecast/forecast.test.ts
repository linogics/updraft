import { describe, expect, it, vi } from 'vitest';

import {
  cloudBase,
  daysOf,
  daySummary,
  flyability,
  gridAround,
  type Hour,
  hoursOf,
  loadForecast,
  loadWindGrid,
  parseForecast,
  windAt
} from './forecast';

const hour = (time: string, patch: Partial<Hour> = {}): Hour => ({
  time,
  wind10: 2,
  dir10: 270,
  gust: 4,
  wind850: 5,
  dir850: 270,
  wind700: 10,
  dir700: 270,
  temp: 20,
  dew: 10,
  cloudLow: 0,
  cloudMid: 0,
  cloudHigh: 0,
  blh: 1500,
  cape: 100,
  rain: 0,
  rainChance: 0,
  pressure: 1015,
  sounding: [
    { level: 850, temp: 10, dew: 0, height: 1500 },
    { level: 700, temp: 0, dew: -10, height: 3000 }
  ] as Hour['sounding'],
  ...patch
});

describe('parseForecast', () => {
  it('reads the hours and turns missing values into NaN', () => {
    const f = parseForecast({
      elevation: 600,
      hourly: { time: ['2026-12-14T00:00', '2026-12-14T01:00'], wind_speed_10m: [3, null], temperature_850hPa: [5, 6] }
    });
    expect(f.elevation).toBe(600);
    expect(f.hours[0].wind10).toBe(3);
    expect(f.hours[1].wind10).toBeNaN();
    expect(f.hours[1].sounding.find((s) => s.level === 850)!.temp).toBe(6);
  });

  it('throws without hourly times', () => {
    expect(() => parseForecast({})).toThrow('no forecast');
  });
});

describe('parseForecast offset from UTC', () => {
  it('reads the offset and leaves it out when missing', () => {
    const hourly = { time: ['2026-07-01T00:00'] };
    expect(parseForecast({ hourly, utc_offset_seconds: 7200 }).utcOffset).toBe(7200);
    expect(parseForecast({ hourly }).utcOffset).toBeUndefined();
    expect(parseForecast({ hourly, utc_offset_seconds: 'x' }).utcOffset).toBeUndefined();
  });
});

describe('loadForecast', () => {
  const body = { elevation: 0, hourly: { time: ['2026-12-14T00:00'] } };
  const fetcher = vi.fn(async () => new Response(JSON.stringify(body)));

  it('keeps the answer for one hour', async () => {
    const data = new Map<string, string>();
    const store = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v)
    };
    await loadForecast(46, 8, { fetcher, store, now: 0 });
    await loadForecast(46, 8, { fetcher, store, now: 3599_000 });
    expect(fetcher).toHaveBeenCalledTimes(1);
    await loadForecast(46, 8, { fetcher, store, now: 3601_000 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('rejects on an HTTP error', async () => {
    const bad = async () => new Response('', { status: 500 });
    await expect(loadForecast(1, 1, { fetcher: bad, store: undefined })).rejects.toThrow('HTTP 500');
  });
});

describe('weather helpers', () => {
  it('finds the cloud base and the wind at a height', () => {
    expect(cloudBase({ temp: 20, dew: 10 })).toBe(1250);
    expect(windAt(hour('t'), 2250, 500)).toBeCloseTo(7.5);
    expect(windAt(hour('t'), 0, 500)).toBe(2);
  });

  it('groups by day', () => {
    const f = { elevation: 0, hours: [hour('2026-12-14T12:00'), hour('2026-12-15T12:00')] };
    expect(daysOf(f)).toEqual(['2026-12-14', '2026-12-15']);
    expect(hoursOf(f, '2026-12-15')).toHaveLength(1);
  });

  it('rates the day from its flying hours', () => {
    expect(flyability([hour('2026-12-14T12:00')])).toEqual({ level: 'good', reasons: [] });
    expect(flyability([hour('2026-12-14T12:00', { wind10: 7 })])).toEqual({ level: 'marginal', reasons: ['wind'] });
    expect(flyability([hour('2026-12-14T12:00', { cape: 1500, gust: 10 })])).toEqual({
      level: 'poor',
      reasons: ['gust', 'storm']
    });
    expect(flyability([hour('2026-12-14T12:00', { gust: NaN })])).toEqual({ level: 'marginal', reasons: ['missing'] });
    // Night wind does not count.
    expect(flyability([hour('2026-12-14T03:00', { wind10: 20 }), hour('2026-12-14T12:00')]).level).toBe('good');
  });

  it('sums up a day', () => {
    const s = daySummary([hour('2026-12-14T13:00')], 500);
    expect(s).toMatchObject({ wind10: 2, cloudBase: 1750, thermalTop: 2000, level: 'good' });
  });
});

describe('wind grid', () => {
  it('builds a grid and reads one answer per point', async () => {
    const pts = gridAround(46, 8, 3, 0.5);
    expect(pts).toHaveLength(9);
    expect(pts[0]).toEqual({ lat: 45.5, lon: 7.5 });
    const answer = pts.map((_, i) => ({
      hourly: { time: ['2026-12-14T12:00'], wind_speed_850hPa: [i], wind_direction_850hPa: [180] }
    }));
    const grid = await loadWindGrid(pts, {
      fetcher: async () => new Response(JSON.stringify(answer)),
      store: undefined
    });
    expect(grid[4].speed[850]).toEqual([4]);
    expect(grid[4].dir[850]).toEqual([180]);
    expect(grid[4].speed[700]).toEqual([]);
  });
});

describe('forecast cache', () => {
  it('keeps a few fresh answers and drops old ones', async () => {
    const data = new Map<string, string>([
      ['updraft.forecast.old', '{}'],
      ['updraft.forecast.places', '[]'],
      ['other', 'x']
    ]);
    const store = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
      key: (i: number) => [...data.keys()][i] ?? null,
      get length() {
        return data.size;
      }
    };
    const body = { elevation: 0, hourly: { time: [] } };
    const fetcher = async () => new Response(JSON.stringify(body));
    for (let i = 0; i < 9; i++) await loadForecast(40 + i, 8, { fetcher, store, now: i });
    const kept = [...data.keys()].filter((k) => k.startsWith('updraft.forecast.v1.'));
    expect(kept).toHaveLength(6);
    expect(data.has('updraft.forecast.old')).toBe(false);
    expect(data.has('updraft.forecast.places')).toBe(true);
    expect(data.has('other')).toBe(true);
  });
});
