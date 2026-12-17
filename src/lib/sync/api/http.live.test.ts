import { Code, ConnectError } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { LiveService, TrackerSource } from '../gen/updraft/v1alpha1/live_pb';
import { Feature } from '../gen/updraft/v1alpha1/meta_pb';
import { withFake } from './fake-features';
import { SyncApi } from './http';
import { createMemoryServer } from './memory-server';

const seen: Record<string, unknown> = {};
const tracker = {
  id: 't1',
  source: TrackerSource.SPOT,
  identifier: 'abc',
  label: 'Pia',
  clubIds: ['c1'],
  hasPassword: false
};
const kit = createMemoryServer({ tokens: { a: 'acc-a' } });
const handle = withFake(kit, {
  features: [Feature.LIVE],
  routes: (router) =>
    router
      .rpc(LiveService.method.addTracker, (req) => {
        seen.add = req;
        if (req.identifier === 'dup') throw new ConnectError('exists', Code.AlreadyExists);
        return { tracker: { ...tracker, source: req.source, identifier: req.identifier, hasPassword: !!req.password } };
      })
      .rpc(LiveService.method.updateTracker, (req) => {
        seen.update = req;
        return { tracker: { ...tracker, label: req.label, clubIds: req.clubIds } };
      })
      .rpc(LiveService.method.removeTracker, (req) => {
        seen.remove = req;
        return {};
      })
      .rpc(LiveService.method.listTrackers, () => ({ trackers: [{ ...tracker, error: 'feed down' }] }))
      .rpc(LiveService.method.listLive, (req) => {
        seen.live = req;
        return {
          pilots: [
            {
              trackerId: 't1',
              label: 'Pia',
              source: TrackerSource.INREACH,
              mine: true,
              sos: true,
              trail: [
                { timeMs: 2000n, lat: 2, lon: 2, alt: 1500, speed: 10, vario: 1.5 },
                { timeMs: 1000n, lat: 1, lon: 1 }
              ],
              last: { timeMs: 2000n, lat: 2, lon: 2, alt: 1500, speed: 10, vario: 1.5 }
            },
            { trackerId: 't2', stale: true }
          ]
        };
      })
      .rpc(LiveService.method.getTrail, (req) => {
        seen.trail = req;
        return { points: [{ timeMs: 5n, lat: 1, lon: 2, alt: 3 }] };
      })
});
const api = new SyncApi({ url: 'http://sync.test', token: () => 'a', fetch: (i, n) => handle(new Request(i, n)) });

describe('SyncApi live', () => {
  it('announces the feature', async () => {
    expect((await api.capabilities()).features).toContain(Feature.LIVE);
  });

  it('adds a tracker and sends the password once', async () => {
    const t = await api.addTracker({ source: 'inreach', identifier: 'me', label: 'Pia', clubIds: [], password: 'pw' });
    expect(seen.add).toMatchObject({ source: TrackerSource.INREACH, identifier: 'me', password: 'pw' });
    expect(t).toMatchObject({ source: 'inreach', hasPassword: true });
    expect(JSON.stringify(t)).not.toContain('pw');
    await expect(api.addTracker({ source: 'ogn', identifier: 'dup', label: '', clubIds: [] })).rejects.toMatchObject({
      code: Code.AlreadyExists
    });
  });

  it('lists, updates and removes trackers', async () => {
    expect(await api.listTrackers()).toEqual([
      {
        id: 't1',
        source: 'spot',
        identifier: 'abc',
        label: 'Pia',
        clubIds: ['c1'],
        hasPassword: false,
        error: 'feed down'
      }
    ]);
    expect(await api.updateTracker('t1', { label: 'New', clubIds: [] })).toMatchObject({ label: 'New', clubIds: [] });
    expect(seen.update).toMatchObject({ id: 't1', label: 'New' });
    await api.removeTracker('t1');
    expect(seen.remove).toMatchObject({ id: 't1' });
  });

  it('lists live pilots with the trail oldest first', async () => {
    const pilots = await api.listLive('c1');
    expect(seen.live).toMatchObject({ clubId: 'c1' });
    expect(pilots[0]).toMatchObject({ trackerId: 't1', source: 'inreach', mine: true, sos: true, stale: false });
    expect(pilots[0].trail.map((p) => p.t)).toEqual([1000, 2000]);
    expect(pilots[0].last).toMatchObject({ t: 2000, alt: 1500, speed: 10, vario: 1.5 });
    expect(pilots[1]).toMatchObject({ stale: true, last: null, trail: [] });
  });

  it('reads a trail since a time', async () => {
    expect(await api.getTrail('t1', 123)).toEqual([{ t: 5, lat: 1, lon: 2, alt: 3, speed: 0, vario: 0 }]);
    expect(seen.trail).toMatchObject({ trackerId: 't1', sinceMs: 123n });
  });
});
