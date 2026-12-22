import { Code, ConnectError } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { ClubRouteService } from '../gen/updraft/v1alpha1/club_route_pb';
import { withFake } from './fake-features';
import { QuotaFailureSchema } from './retry';
import { QuotaError, SyncApi } from './http';
import { createMemoryServer } from './memory-server';

const seen: Record<string, unknown> = {};
const data = new TextEncoder().encode('{"speed":30}');
const handle = withFake(createMemoryServer({ tokens: { a: 'acc-a' } }), {
  features: [],
  routes: (router) =>
    router
      .rpc(ClubRouteService.method.listClubRoutes, (req) => {
        seen.list = req;
        return {
          routes: [
            { id: 'r1', name: 'Ridge', data, createTime: { seconds: 60n }, author: { id: 'u', name: 'Ann' } },
            { id: 'r2', name: 'Broken', data: new TextEncoder().encode('[1'), mine: true, canDelete: true },
            { name: 'no id', data }
          ],
          nextPageToken: 'n2'
        };
      })
      .rpc(ClubRouteService.method.shareRoute, (req) => {
        seen.share = req;
        if (req.name === 'full') {
          throw new ConnectError('full', Code.ResourceExhausted, undefined, [
            { desc: QuotaFailureSchema, value: { violations: [] } }
          ]);
        }

        return { route: { id: req.id } };
      })
      .rpc(ClubRouteService.method.deleteClubRoute, (req) => {
        seen.del = req;
        return {};
      })
});
const api = new SyncApi({ url: 'http://sync.test', token: () => 'a', fetch: (i, n) => handle(new Request(i, n)) });

describe('SyncApi club routes', () => {
  it('lists a page, keeps a broken route without data and drops one without an id', async () => {
    expect(await api.listClubRoutes('c1', 't')).toEqual({
      next: 'n2',
      items: [
        {
          id: 'r1',
          name: 'Ridge',
          data: { speed: 30 },
          created: new Date(60_000),
          author: { id: 'u', name: 'Ann' },
          mine: false,
          canDelete: false
        },
        { id: 'r2', name: 'Broken', data: null, created: new Date(0), author: null, mine: true, canDelete: true }
      ]
    });
    expect(seen.list).toMatchObject({ clubId: 'c1', pageToken: 't' });
  });

  it('shares a route as JSON and reports a full club', async () => {
    await api.shareClubRoute('c1', 'id-1', 'Ridge', { speed: 30 });
    const req = seen.share as { data: Uint8Array };
    expect(req).toMatchObject({ clubId: 'c1', id: 'id-1', name: 'Ridge' });
    expect(JSON.parse(new TextDecoder().decode(req.data))).toEqual({ speed: 30 });
    await expect(api.shareClubRoute('c1', 'id-2', 'full', {})).rejects.toBeInstanceOf(QuotaError);
  });

  it('deletes a route', async () => {
    await api.deleteClubRoute('c1', 'r1');
    expect(seen.del).toMatchObject({ clubId: 'c1', id: 'r1' });
  });
});
