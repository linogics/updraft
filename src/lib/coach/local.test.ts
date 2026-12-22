import { beforeEach, describe, expect, it, vi } from 'vitest';

import { COACH_VERSION } from './figures';
import { coachItems, type CoachRecord, type CoachRepo } from './local';
import { noFigures } from './testData';

const summary = (id: string, fixCount = 10) =>
  ({ id, date: '2026-05-01', fixCount, startTime: 0, endTime: 1000 }) as never;

describe('coachItems', () => {
  const store = new Map<string, CoachRecord>();
  const repo: CoachRepo = {
    get: async (id) => (id === 'gone' ? undefined : ({ id, fixes: [] } as never)),
    getCoachStats: async (id) => store.get(id),
    putCoachStats: async (r) => void store.set(r.id, r)
  };
  const compute = vi.fn(async (_fixes: unknown, terrain: boolean) => ({
    figures: noFigures(),
    ...(terrain && { terrain: { circles: 0, lowCircles: 0, leeS: null } })
  }));

  beforeEach(() => {
    store.clear();
    compute.mockClear();
  });

  it('computes once, then reads the cache', async () => {
    await coachItems([summary('a')], { repo, compute });
    const res = await coachItems([summary('a')], { repo, compute });
    expect(res?.items).toHaveLength(1);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it('computes again after a changed track or a new figure version', async () => {
    await coachItems([summary('a')], { repo, compute });
    await coachItems([summary('a', 9)], { repo, compute });
    store.set('a', { ...store.get('a')!, v: COACH_VERSION - 1 });
    await coachItems([summary('a', 9)], { repo, compute });
    expect(compute).toHaveBeenCalledTimes(3);
  });

  it('adds terrain figures only for the flights that need them', async () => {
    await coachItems([summary('a'), summary('b')], { repo, compute });
    const res = await coachItems([summary('a'), summary('b')], { repo, compute, terrainIds: new Set(['a']) });
    expect(compute).toHaveBeenCalledTimes(3);
    expect(res?.items.map((i) => !!i.terrain)).toEqual([true, false]);
  });

  it('counts flights without a track and skips demo and manual flights', async () => {
    const manual = { ...(summary('m') as object), manual: true } as never;
    const res = await coachItems([summary('gone'), summary('demo-1'), manual], { repo, compute });
    expect(res).toEqual({ items: [], missing: 1, failed: 0 });
  });

  it('counts the flights that fail to compute', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    compute.mockRejectedValueOnce(new Error('bad track'));
    const res = await coachItems([summary('a'), summary('b')], { repo, compute });
    expect(res).toMatchObject({ missing: 0, failed: 1 });
    expect(res?.items).toHaveLength(1);
  });

  it('stops when a newer run took over', async () => {
    expect(await coachItems([summary('a')], { repo, compute, isCurrent: () => false })).toBeNull();
  });
});
