import { describe, expect, it } from 'vitest';

import type { XcZone, ZoneHour } from '#lib/sync/api/http';

import {
  bandFactor,
  clockOf,
  dayOf,
  DEFAULT_POLAR,
  distanceStep,
  hourState,
  launchPoint,
  type PilotLevel,
  rankZones,
  scoreDay,
  TRIANGLE_FACTOR,
  windFactor,
  xcSpeed
} from './xcZones';

const T0 = new Date(2026, 6, 1, 10).getTime();
const hour = (i: number, over: Partial<ZoneHour> = {}): ZoneHour => ({
  t: T0 + i * 3_600_000,
  thermal: 2.5,
  ceiling: 2800,
  wind: 3,
  windDir: 270,
  cloudLow: 0,
  cloudMid: 0,
  cloudHigh: 0,
  rain: 0,
  storm: 0,
  ...over
});
const zone = (id: string, hours: ZoneHour[]): XcZone => ({ id, lat: 46.125, lon: 7.125, elevation: 1500, hours });
const DAY = new Date(T0).toLocaleDateString('sv');

describe('xc speed', () => {
  it('rises with the climb and is zero without one', () => {
    expect(xcSpeed(DEFAULT_POLAR, 0)).toBe(0);
    expect(xcSpeed(DEFAULT_POLAR, 3)).toBeGreaterThan(xcSpeed(DEFAULT_POLAR, 1));
  });

  it('takes the wind as a penalty', () => {
    expect(windFactor(0, 10)).toBe(1);
    expect(windFactor(5, 10)).toBeCloseTo(0.75);
    expect(windFactor(12, 10)).toBe(0);
  });

  it('flies nowhere when the wind reaches the speed', () => {
    expect(windFactor(10, 10)).toBe(0);
    expect(windFactor(15, 10)).toBe(0);
    expect(windFactor(3, 0)).toBe(0);
  });

  it('thins the band', () => {
    expect(bandFactor(3000)).toBe(1);
    expect(bandFactor(1000)).toBeCloseTo(0.4);
    expect(bandFactor(1750)).toBeCloseTo(0.7);
  });
});

describe('hours and days', () => {
  it('refuses rain, storm, strong wind, a low ceiling and no thermals', () => {
    expect(hourState(hour(0), 'skilled').flyable).toBe(true);
    expect(hourState(hour(0, { rain: 0.5 }), 'skilled')).toEqual({ flyable: false, warnings: ['rain'] });
    expect(hourState(hour(0, { storm: 60 }), 'skilled').flyable).toBe(false);
    expect(hourState(hour(0, { wind: 9 }), 'skilled').flyable).toBe(false);
    expect(hourState(hour(0, { wind: 9 }), 'expert').flyable).toBe(true);
    expect(hourState(hour(0, { ceiling: 800 }), 'skilled').flyable).toBe(false);
    expect(hourState(hour(0, { thermal: 0 }), 'skilled').flyable).toBe(false);
  });

  it('warns for strong but flyable wind', () => {
    expect(hourState(hour(0, { wind: 6.5 }), 'skilled')).toEqual({ flyable: true, warnings: ['wind'] });
  });

  it('sums the distance, window and triangle', () => {
    const z = zone('a', [hour(0), hour(1), hour(2, { rain: 1 }), hour(3)]);
    const s = scoreDay(z, DAY, DEFAULT_POLAR, 'skilled');
    expect(s.open).toBeGreaterThan(0);
    expect(s.triangle).toBeCloseTo(s.open * TRIANGLE_FACTOR);
    expect(s.window).toEqual({ from: T0, to: T0 + 4 * 3_600_000 });
    expect(s.warnings).toEqual(['rain']);
    expect(s.hours.map((h) => h.flyable)).toEqual([true, true, false, true]);
  });

  it('is lower for a relaxed pilot, a thin band and strong wind', () => {
    const open = (h: Partial<ZoneHour>, level: PilotLevel = 'skilled') =>
      scoreDay(zone('a', [hour(0, h)]), DAY, DEFAULT_POLAR, level).open;
    expect(open({}, 'relaxed')).toBeLessThan(open({}, 'expert'));
    expect(open({ ceiling: 1200 })).toBeLessThan(open({}));
    expect(open({ wind: 6 })).toBeLessThan(open({}));
  });

  it('ranks zones and leaves out the ones without distance', () => {
    const good = zone('good', [hour(0, { thermal: 3 })]);
    const weak = zone('weak', [hour(0, { thermal: 1 })]);
    const none = zone('none', [hour(0, { thermal: 0 })]);
    expect(rankZones([weak, none, good], DAY, DEFAULT_POLAR, 'skilled').map((r) => r.zone.id)).toEqual([
      'good',
      'weak'
    ]);
  });
});

describe('colors and launch', () => {
  it('steps the distance', () => {
    expect([0, 10, 30, 99, 250].map(distanceStep)).toEqual([-1, 0, 1, 2, 5]);
  });

  it('launches from the highest site inside the cell, else the center', () => {
    const z = { lat: 46.125, lon: 7.125 };
    const sites = [
      { lat: 46.1, lon: 7.1, alt: 1500 },
      { lat: 46.2, lon: 7.2, alt: 2100 },
      { lat: 50, lon: 7, alt: 3000 }
    ];
    expect(launchPoint(z, sites)).toEqual({ lat: 46.2, lon: 7.2 });
    expect(launchPoint(z, [])).toEqual(z);
  });
});

describe('days in the zone of the weather place', () => {
  it('uses the offset from UTC and not the browser zone', () => {
    const t = Date.UTC(2026, 6, 1, 22, 30);
    expect(dayOf(t, 0)).toBe('2026-07-01');
    expect(dayOf(t, 7200)).toBe('2026-07-02');
    expect(clockOf(t, 7200)).toBe('00:30');
    expect(dayOf(t, -3 * 3600)).toBe('2026-07-01');
  });

  it('scores the hours of the day of that zone', () => {
    const t = Date.UTC(2026, 6, 1, 22);
    const z = zone('a', [hour(0, { t })]);
    expect(scoreDay(z, '2026-07-02', DEFAULT_POLAR, 'skilled', 7200).open).toBeGreaterThan(0);
    expect(scoreDay(z, '2026-07-01', DEFAULT_POLAR, 'skilled', 7200).open).toBe(0);
  });
});
