import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LiveFix, LivePilot, SyncApi } from '../sync/api/http';

const saved: { id: string; fixes: { t: number }[] }[] = [];
vi.mock('../storage', () => ({
  flightRepository: {
    list: async () => saved.map((f) => ({ id: f.id, startTime: f.fixes[0].t })),
    save: async (f: (typeof saved)[number]) => void saved.push(f)
  }
}));

const { saveTrailAsFlight } = await import('./save');

const fix = (t: number, alt = 1000): LiveFix => ({ t, lat: 46, lon: 8, alt, speed: 0, vario: 0 });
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
const texts = { pilot: 'Pia', sourceName: 'Live tracker Pia', notes: 'n' };
const apiOf = (points: LiveFix[]) => {
  const getTrail = vi.fn(async () => points);
  return { api: { getTrail } as unknown as SyncApi, getTrail };
};

beforeEach(() => {
  saved.length = 0;
});

describe('saveTrailAsFlight', () => {
  it('asks for the window before the last fix and stores the flight', async () => {
    const { api, getTrail } = apiOf([fix(1000), fix(2000)]);
    const r = await saveTrailAsFlight(api, pilot, texts);
    expect(getTrail).toHaveBeenCalledWith('t1', 10_000_000 - 24 * 3_600_000);
    expect(r).toMatchObject({ existing: false });
    expect(saved).toHaveLength(1);
  });

  it('saving again after one more fix gives one flight', async () => {
    const first = await saveTrailAsFlight(apiOf([fix(1000), fix(2000)]).api, pilot, texts);
    const again = await saveTrailAsFlight(apiOf([fix(1000), fix(2000), fix(3000)]).api, pilot, texts);
    expect(again).toEqual({ id: (first as { id: string }).id, existing: true });
    expect(saved).toHaveLength(1);
  });

  it('stores nothing for a trail the converter refuses', async () => {
    expect(await saveTrailAsFlight(apiOf([fix(1)]).api, pilot, texts)).toEqual({ error: 'too_few' });
    expect(await saveTrailAsFlight(apiOf([fix(1, 0), fix(2, 0)]).api, pilot, texts)).toEqual({ error: 'no_altitude' });
    expect(saved).toHaveLength(0);
  });
});
