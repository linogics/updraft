import { Code, ConnectError } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { FeedService } from '../gen/updraft/v1alpha1/feed_pb';
import { LeagueService } from '../gen/updraft/v1alpha1/league_pb';
import { Feature } from '../gen/updraft/v1alpha1/meta_pb';
import { withFake } from './fake-features';
import { SyncApi } from './http';
import { createMemoryServer } from './memory-server';

const kit = createMemoryServer({ tokens: { a: 'acc-a' }, clubs: { c1: { name: 'Alps', members: ['acc-a'] } } });
const handle = withFake(kit, {
  features: [Feature.LEAGUE, Feature.BADGES, Feature.FLY_DAYS],
  routes: (router) =>
    router
      .rpc(LeagueService.method.getLeaderboard, (req) => {
        if (req.league !== 'XContest') throw new ConnectError('unknown league', Code.InvalidArgument);

        return {
          analysisVersion: 'v1',
          entries: [{ rank: 1, pilot: { id: 'acc-a', name: 'Pia' }, points: 12.5, distanceKm: 25, keys: ['k1'] }]
        };
      })
      .rpc(LeagueService.method.listPilotBadges, () => ({
        analysisVersion: 'v1',
        badges: [{ id: 'dist', tier: 'gold', value: 25, key: 'k1' }]
      }))
      .rpc(FeedService.method.listFlyDays, () => ({
        flyDays: [{ date: '2026-07-15', site: 'Hill', keys: ['k1'], pilotCount: 1 }],
        nextPageToken: ''
      }))
});
const api = new SyncApi({ url: 'http://sync.test', token: () => 'a', fetch: (i, n) => handle(new Request(i, n)) });

describe('SyncApi league', () => {
  it('maps the leaderboard, the fly days and the badges', async () => {
    expect(await api.getLeaderboard('c1', 'XContest', 2026)).toEqual({
      analysisVersion: 'v1',
      entries: [{ rank: 1, pilot: { id: 'acc-a', name: 'Pia' }, points: 12.5, distanceKm: 25, keys: ['k1'] }]
    });
    expect(await api.listFlyDays('c1')).toEqual({
      days: [{ date: '2026-07-15', site: 'Hill', pilotCount: 1, keys: ['k1'] }],
      next: ''
    });
    expect(await api.listPilotBadges('c1', 'acc-a')).toEqual({
      analysisVersion: 'v1',
      badges: [{ id: 'dist', tier: 'gold', value: 25, key: 'k1' }]
    });
  });

  it('surfaces an INVALID_ARGUMENT of the server', async () => {
    await expect(api.getLeaderboard('c1', 'my-plugin', 2026)).rejects.toMatchObject({ code: Code.InvalidArgument });
  });
});
