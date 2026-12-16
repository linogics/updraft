import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchQnh } from './qnh';

const reply = (pressure_msl: unknown[]) =>
  vi.fn(async () => ({
    ok: true,
    json: async () => ({ hourly: { time: ['2026-07-10T10:00', '2026-07-10T11:00', '2026-07-10T12:00'], pressure_msl } })
  }));

afterEach(() => vi.unstubAllGlobals());

describe('fetchQnh', () => {
  it('picks the nearest hour from the archive for old flights and caches it', async () => {
    const f = reply([1010, 1018, 1020]);
    vi.stubGlobal('fetch', f);
    const t = Date.UTC(2026, 6, 10, 11, 20);
    expect(await fetchQnh(47.123, 8.454, t)).toBe(1018);
    expect(await fetchQnh(47.121, 8.454, t + 60_000)).toBe(1018);
    expect(f).toHaveBeenCalledTimes(1);
    expect(String((f.mock.calls as unknown[][])[0][0])).toContain('archive-api.open-meteo.com');
    expect(String((f.mock.calls as unknown[][])[0][0])).toContain('start_date=2026-07-10');
  });

  it('uses the forecast API for recent flights', async () => {
    const f = reply([1010, 1018, 1020]);
    vi.stubGlobal('fetch', f);
    await fetchQnh(10, 10, Date.now() - 3600_000);
    expect(String((f.mock.calls as unknown[][])[0][0])).toContain('api.open-meteo.com/v1/forecast');
  });

  it('asks for enough forecast days for a later day and gives up past the forecast', async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 6, 8, 18) });
    const f = reply([1010, 1018, 1020]);
    vi.stubGlobal('fetch', f);
    expect(await fetchQnh(20, 20, Date.UTC(2026, 6, 10, 12))).toBe(1020);
    expect(String((f.mock.calls as unknown[][])[0][0])).toContain('past_days=0&forecast_days=3&');
    // The nearest hour the service has is days away.
    expect(await fetchQnh(20, 20, Date.UTC(2026, 6, 14, 12))).toBeUndefined();
    expect(await fetchQnh(20, 20, Date.UTC(2026, 7, 10, 12))).toBeUndefined();
    expect(f).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('returns undefined for bad data and failures', async () => {
    vi.stubGlobal('fetch', reply([5, null, 'x']));
    expect(await fetchQnh(1, 1, Date.UTC(2026, 6, 10, 11))).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await fetchQnh(2, 2, Date.UTC(2026, 6, 10, 11))).toBeUndefined();
  });
});
