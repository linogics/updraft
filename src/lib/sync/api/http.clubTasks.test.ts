import { Code, ConnectError } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { ClubTaskService } from '../gen/updraft/v1alpha1/club_task_pb';
import { withFake } from './fake-features';
import { QuotaError, SyncApi } from './http';
import { createMemoryServer } from './memory-server';
import { QuotaFailureSchema } from './retry';

const seen: Record<string, unknown> = {};
const data = new TextEncoder().encode('{"speed":30}');
const days = { firstDay: '2026-07-01', lastDay: '2026-07-07' };
const entry = { rank: 1, pilot: { id: 'u', name: 'Ann' }, key: 'k', inGoal: true, distanceKm: 9.6, timeMs: 960_000n };
const handle = withFake(createMemoryServer({ tokens: { a: 'acc-a' } }), {
  features: [],
  routes: (router) =>
    router
      .rpc(ClubTaskService.method.listClubTasks, (req) => {
        seen.list = req;
        return {
          tasks: [
            { id: 't1', name: 'Week', data, ...days },
            { id: 't2', name: 'Broken', data: new TextEncoder().encode('[1'), ...days },
            { name: 'no id', data, ...days },
            { id: 't3', name: 'no day', data, firstDay: '<b>', lastDay: '2026-07-07' },
            { id: 't4', name: 'no last day', data, firstDay: '2026-07-01', lastDay: '<b>' }
          ],
          nextPageToken: 'n2'
        };
      })
      .rpc(ClubTaskService.method.createClubTask, (req) => {
        seen.create = req;
        if (req.name === 'full') {
          throw new ConnectError('full', Code.ResourceExhausted, undefined, [
            { desc: QuotaFailureSchema, value: { violations: [] } }
          ]);
        }

        return { task: { id: req.id } };
      })
      .rpc(ClubTaskService.method.deleteClubTask, (req) => {
        seen.del = req;
        return {};
      })
      .rpc(ClubTaskService.method.getClubTaskResults, (req) => {
        seen.results = req;
        return {
          analysisVersion: '1.2.3',
          entries: [
            entry,
            // The same pilot again, no key, no pilot and figures no result can have.
            entry,
            { ...entry, pilot: { id: 'v' }, key: '' },
            { ...entry, pilot: undefined },
            { ...entry, pilot: { id: 'w' }, distanceKm: Number.NaN },
            { ...entry, pilot: { id: 'below' }, distanceKm: -1 },
            { rank: 2, pilot: { id: 'x' }, key: 'k2', distanceKm: 6, timeMs: 5n },
            { rank: 3, pilot: { id: 'y' }, key: 'k3', inGoal: true, distanceKm: 9.6 },
            { rank: 4, pilot: { id: 'z' }, key: 'k4', inGoal: true, distanceKm: 9.6, timeMs: -1n }
          ]
        };
      })
});
const api = new SyncApi({ url: 'http://sync.test', token: () => 'a', fetch: (i, n) => handle(new Request(i, n)) });

describe('SyncApi club tasks', () => {
  it('lists a page, keeps a broken task without data and drops one without an id or a day', async () => {
    expect(await api.listClubTasks('c1', 't')).toEqual({
      next: 'n2',
      items: [
        { id: 't1', name: 'Week', data: { speed: 30 }, ...days },
        { id: 't2', name: 'Broken', data: null, ...days }
      ]
    });
    expect(seen.list).toMatchObject({ clubId: 'c1', pageToken: 't' });
  });

  it('creates a task with the route as JSON and reports a full club', async () => {
    await api.createClubTask('c1', 'id-1', 'Week', { speed: 30 }, days.firstDay, days.lastDay);
    const req = seen.create as { data: Uint8Array };
    expect(req).toMatchObject({ clubId: 'c1', id: 'id-1', name: 'Week', ...days });
    expect(JSON.parse(new TextDecoder().decode(req.data))).toEqual({ speed: 30 });
    await expect(api.createClubTask('c1', 'id-2', 'full', {}, days.firstDay, days.lastDay)).rejects.toBeInstanceOf(
      QuotaError
    );
  });

  it('deletes a task', async () => {
    await api.deleteClubTask('c1', 't1');
    expect(seen.del).toMatchObject({ clubId: 'c1', id: 't1' });
  });

  it('reads the results and drops entries no result can have', async () => {
    expect(await api.getClubTaskResults('c1', 't1')).toEqual({
      analysisVersion: '1.2.3',
      entries: [
        { rank: 1, pilot: { id: 'u', name: 'Ann' }, key: 'k', inGoal: true, distanceKm: 9.6, timeMs: 960_000 },
        { rank: 2, pilot: { id: 'x', name: '' }, key: 'k2', inGoal: false, distanceKm: 6, timeMs: null },
        { rank: 3, pilot: { id: 'y', name: '' }, key: 'k3', inGoal: true, distanceKm: 9.6, timeMs: null },
        { rank: 4, pilot: { id: 'z', name: '' }, key: 'k4', inGoal: true, distanceKm: 9.6, timeMs: null }
      ]
    });
    expect(seen.results).toMatchObject({ clubId: 'c1', id: 't1' });
  });
});
