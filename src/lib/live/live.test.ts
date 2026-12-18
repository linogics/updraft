import { afterEach, describe, expect, it, vi } from 'vitest';

import type { LiveFix, LivePilot } from '../sync/api/http';
import { UNIT_PRESETS } from '../ui/units';
import {
  ageMinutes,
  direction,
  isStale,
  localDay,
  markerStyle,
  navigateLinks,
  pollWhileVisible,
  rangeFrom,
  sortPilots,
  STALE_MS,
  trailToFlight
} from './live';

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
    expect(navigateLinks({ lat: 1, lon: 2 }, 'A (b)').geo).toBe('geo:1.00000,2.00000?q=1.00000,2.00000(A%20%28b%29)');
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
  const info = { id: 'f1', pilot: 'Pia', sourceName: 'Live tracker Pia', notes: 'n' };
  const ok = (r: ReturnType<typeof trailToFlight>) => ('flight' in r ? r.flight : null);

  it('builds a sorted flight and marks the source', () => {
    const f = ok(trailToFlight([fix(3000, 46.2), fix(1000, 46), fix(2000, 46.1), fix(2000, 50)], info));
    expect(f?.fixes.map((x) => x.t)).toEqual([1000, 2000, 3000]);
    expect(f?.fixes[1].lat).toBe(46.1);
    expect(f).toMatchObject({ id: 'f1', sourceName: 'Live tracker Pia', pilot: 'Pia', notes: 'n' });
  });

  it('drops bad fixes and refuses below two fixes', () => {
    expect(trailToFlight([fix(1), fix(2, 95)], info)).toEqual({ error: 'too_few' });
    expect(trailToFlight([fix(1), fix(Number.NaN)], info)).toEqual({ error: 'too_few' });
    expect(trailToFlight([], info)).toEqual({ error: 'too_few' });
  });

  it('carries the last known altitude through fixes with altitude 0', () => {
    const f = ok(
      trailToFlight([fix(1000, 46, 8, 0), fix(2000, 46, 8, 1200), fix(3000, 46, 8, 0), fix(4000, 46, 8, 1500)], info)
    );
    expect(f?.fixes.map((x) => x.alt)).toEqual([1200, 1200, 1200, 1500]);
  });

  it('refuses a trail without any altitude', () => {
    expect(trailToFlight([fix(1000, 46, 8, 0), fix(2000, 46, 8, 0)], info)).toEqual({ error: 'no_altitude' });
  });

  it('keeps only the last part after a gap over 30 minutes', () => {
    const gap = STALE_MS + 1;
    const f = ok(trailToFlight([fix(1000), fix(2000), fix(2000 + gap), fix(3000 + gap)], info));
    expect(f?.fixes.map((x) => x.t)).toEqual([2000 + gap, 3000 + gap]);
    // The earlier part has one fix less than two when the last part is a single fix.
    expect(trailToFlight([fix(1000), fix(2000), fix(2000 + gap)], info)).toEqual({ error: 'too_few' });
  });

  it('dates the flight by the local day', () => {
    const t = new Date(2026, 6, 1, 23, 30).getTime();
    expect(ok(trailToFlight([fix(t), fix(t + 60_000)], info))?.date).toBe('2026-07-01');
    expect(localDay(new Date(2026, 0, 2, 0, 5).getTime())).toBe('2026-01-02');
  });
});

describe('markerStyle', () => {
  it('fades a stale pilot and marks SOS', () => {
    expect(markerStyle(pilot({ label: 'Pia' }), 1_000_000)).toEqual({ text: 'Pia', alpha: 1, sos: false });
    expect(markerStyle(pilot({ label: 'Pia', stale: true }), 1_000_000).alpha).toBeLessThan(1);
    expect(markerStyle(pilot({ label: 'Pia', sos: true }), 1_000_000)).toMatchObject({ text: 'SOS Pia', sos: true });
  });
});

describe('pollWhileVisible', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('ticks at once, then every interval, and stops while the tab is hidden', () => {
    vi.useFakeTimers();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('document', doc);
    const tick = vi.fn();
    const stop = pollWhileVisible(tick, 1000);
    expect(tick).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(2000);
    expect(tick).toHaveBeenCalledTimes(3);

    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(5000);
    expect(tick).toHaveBeenCalledTimes(3);

    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(tick).toHaveBeenCalledTimes(4);

    stop();
    vi.advanceTimersByTime(5000);
    expect(tick).toHaveBeenCalledTimes(4);
  });
});
