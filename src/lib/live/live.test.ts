import { describe, expect, it } from 'vitest';

import type { LiveFix, LivePilot } from '../sync/api/http';
import { UNIT_PRESETS } from '../ui/units';
import { ageMinutes, direction, isStale, navigateLinks, rangeFrom, sortPilots, STALE_MS, trailToFlight } from './live';

const fix = (t: number, lat = 46, lon = 8, alt = 1000): LiveFix => ({ t, lat, lon, alt, speed: 0, vario: 0 });
const pilot = (over: Partial<LivePilot>): LivePilot => ({
  trackerId: 't',
  label: 'A',
  source: 'ogn',
  mine: false,
  trail: [],
  last: fix(1_000_000),
  stale: false,
  sos: false,
  ...over
});

describe('isStale', () => {
  const now = 10_000_000;
  it('is fresh within 30 minutes', () => {
    expect(isStale(pilot({ last: fix(now - STALE_MS) }), now)).toBe(false);
  });

  it('is stale after 30 minutes, without a fix or when the server says so', () => {
    expect(isStale(pilot({ last: fix(now - STALE_MS - 1) }), now)).toBe(true);
    expect(isStale(pilot({ last: null }), now)).toBe(true);
    expect(isStale(pilot({ last: fix(now), stale: true }), now)).toBe(true);
  });
});

describe('ageMinutes', () => {
  it('floors and never goes negative', () => {
    expect(ageMinutes(0, 119_000)).toBe(1);
    expect(ageMinutes(5000, 1000)).toBe(0);
  });
});

describe('direction and range', () => {
  it('maps bearings to the rose', () => {
    expect(direction(0)).toBe('n');
    expect(direction(359)).toBe('n');
    expect(direction(44)).toBe('ne');
    expect(direction(180)).toBe('s');
    expect(direction(-90)).toBe('w');
  });

  it('formats the range in the units of the pilot', () => {
    const r = rangeFrom({ lat: 46, lon: 8 }, { lat: 46, lon: 9 }, UNIT_PRESETS.metric);
    expect(r.direction).toBe('e');
    expect(r.bearing).toBe(90);
    expect(r.distance).toMatch(/^7[78]/);
  });
});

describe('navigateLinks', () => {
  it('builds a geo uri with an encoded label', () => {
    const l = navigateLinks({ lat: 46.5, lon: 8.25 }, 'Pia & Co');
    expect(l.geo).toBe('geo:46.50000,8.25000?q=46.50000,8.25000(Pia%20%26%20Co)');
    expect(l.web).toContain('mlat=46.50000&mlon=8.25000');
  });
});

describe('sortPilots', () => {
  it('puts SOS first and stale last', () => {
    const now = 1_000_000;
    const list = sortPilots(
      [
        pilot({ label: 'b' }),
        pilot({ label: 'z', sos: true }),
        pilot({ label: 'a', stale: true }),
        pilot({ label: 'a2' })
      ],
      now
    );
    expect(list.map((p) => p.label)).toEqual(['z', 'a2', 'b', 'a']);
  });
});

describe('trailToFlight', () => {
  const info = { id: 'f1', label: 'Pia', pilot: 'Pia' };

  it('builds a sorted flight and marks the source', () => {
    const f = trailToFlight([fix(3000, 46.2), fix(1000, 46), fix(2000, 46.1), fix(2000, 50)], info);
    expect(f?.fixes.map((x) => x.t)).toEqual([1000, 2000, 3000]);
    expect(f?.fixes[1].lat).toBe(46.1);
    expect(f).toMatchObject({ id: 'f1', sourceName: 'Live tracker Pia', pilot: 'Pia', date: '1970-01-01' });
  });

  it('drops bad fixes and returns null below two fixes', () => {
    expect(trailToFlight([fix(1), fix(2, 95)], info)).toBeNull();
    expect(trailToFlight([fix(1), fix(Number.NaN)], info)).toBeNull();
    expect(trailToFlight([], info)).toBeNull();
  });
});
