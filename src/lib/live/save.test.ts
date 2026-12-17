import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LiveFix, LivePilot, SyncApi } from '../sync/api/http';

const saved: unknown[] = [];
let stored: { id: string; startTime: number; endTime: number; fixCount: number }[] = [];
vi.mock('../storage', () => ({
  flightRepository: { list: async () => stored, save: async (f: unknown) => void saved.push(f) }
}));

const { saveTrailAsFlight } = await import('./save');

const fix = (t: number): LiveFix => ({ t, lat: 46, lon: 8, alt: 1000, speed: 0, vario: 0 });
const pilot: LivePilot = {
  trackerId: 't1',
  label: 'Pia',
  source: 'spot',
  mine: true,
  trail: [],
  last: fix(10_000_000),
  stale: false,
  sos: false
};

const apiOf = (points: LiveFix[]) => {
  const getTrail = vi.fn(async () => points);
  return { api: { getTrail } as unknown as SyncApi, getTrail };
};

beforeEach(() => {
  saved.length = 0;
  stored = [];
});

describe('saveTrailAsFlight', () => {
  it('asks for the window before the last fix and stores the flight', async () => {
    const { api, getTrail } = apiOf([fix(1000), fix(2000)]);
    const r = await saveTrailAsFlight(api, pilot, 'Pia');
    expect(getTrail).toHaveBeenCalledWith('t1', 10_000_000 - 8 * 3_600_000);
    expect(r).toMatchObject({ existing: false });
    expect(saved).toHaveLength(1);
  });

  it('opens the stored flight when the same trail was saved before', async () => {
    stored = [{ id: 'old', startTime: 1000, endTime: 2000, fixCount: 2 }];
    const r = await saveTrailAsFlight(apiOf([fix(1000), fix(2000)]).api, pilot, 'Pia');
    expect(r).toEqual({ id: 'old', existing: true });
    expect(saved).toHaveLength(0);
  });

  it('stores nothing for a trail without two fixes', async () => {
    expect(await saveTrailAsFlight(apiOf([fix(1)]).api, pilot, 'Pia')).toBeNull();
    expect(saved).toHaveLength(0);
  });
});
