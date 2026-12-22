import { Code, ConnectError } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { ClubService } from '../gen/updraft/v1alpha1/club_pb';
import { withFake } from './fake-features';
import { SyncApi } from './http';
import { createMemoryServer } from './memory-server';

const handle = withFake(createMemoryServer({ tokens: { a: 'acc-a' } }), {
  features: [],
  routes: (router) =>
    router.rpc(ClubService.method.listMembers, () => {
      throw new ConnectError('gone', Code.NotFound);
    })
});
const api = new SyncApi({ url: 'http://sync.test', token: () => 'a', fetch: (i, n) => handle(new Request(i, n)) });

describe('withFake', () => {
  it('passes a NOT_FOUND of the fake on and leaves the other calls to the kit', async () => {
    await expect(api.listMembers('c1')).rejects.toMatchObject({ code: Code.NotFound, message: 'gone' });
    expect(await api.listClubs()).toEqual([]);
  });
});
