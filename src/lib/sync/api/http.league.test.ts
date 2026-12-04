import { Code } from '@connectrpc/connect';
import { straight } from '@linogics/updraft-analysis/domain/testing/tracks';
import { describe, expect, it } from 'vitest';

import { SyncApi } from './http';
import { createMemoryServer } from './memory-server';

const handle = createMemoryServer({
  tokens: { a: 'acc-a' },
  clubs: { c1: { name: 'Alps', members: ['acc-a'] } },
  league: true
});
const api = new SyncApi({ url: 'http://sync.test', token: () => 'a', fetch: (i, n) => handle(new Request(i, n)) });

describe('SyncApi league', () => {
  it('scores a shared flight, groups the fly day and lists the badges', async () => {
    const fixes = straight(
      { t: Date.UTC(2026, 6, 15, 10), lat: 47.5, lon: 11.1, alt: 1500 },
      { headingDeg: 90, speed: 10, climb: 0, duration: 1800, dt: 60 }
    );
    const data = { date: '2026-07-15', pilot: 'Pia', site: 'Hill', sourceName: 'a.igc', hasTrack: true, clubs: ['c1'] };
    await api.putItem(
      'flights',
      'f1',
      {
        data: { ...data, club: { tag: 1 } },
        times: Object.fromEntries(
          Object.keys(data)
            .concat('club')
            .map((k) => [k, 1])
        )
      },
      null
    );
    await api.putFixes('f1', fixes);

    const board = await api.getLeaderboard('c1', 'XContest', 2026);
    expect(board.analysisVersion).not.toBe('');
    expect(board.entries).toMatchObject([{ rank: 1, pilot: { id: 'acc-a' } }]);
    expect(board.entries[0].distanceKm).toBeGreaterThan(0);

    const days = await api.listFlyDays('c1');
    expect(days).toMatchObject({ days: [{ date: '2026-07-15', site: 'Hill', pilotCount: 1 }], next: '' });
    expect(days.days[0].keys).toEqual(board.entries[0].keys);

    const badges = await api.listPilotBadges('c1', 'acc-a');
    expect(badges.badges.length).toBeGreaterThan(0);
  }, 120_000);

  it('rejects a league that is not built in', async () => {
    await expect(api.getLeaderboard('c1', 'my-plugin', 2026)).rejects.toMatchObject({ code: Code.InvalidArgument });
  });
});
