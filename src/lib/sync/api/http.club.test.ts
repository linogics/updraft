import { Code } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { ClubService } from '../gen/updraft/v1alpha1/club_pb';
import { Feature } from '../gen/updraft/v1alpha1/meta_pb';
import { withFake } from './fake-features';
import { SyncApi } from './http';
import { createMemoryServer } from './memory-server';

const kit = createMemoryServer({ tokens: { a: 'acc-a', b: 'acc-b' }, clubs: {} });
const as = (token: string, handle: (req: Request) => Promise<Response> = kit) =>
  new SyncApi({ url: 'http://sync.test', token: () => token, fetch: (i, n) => handle(new Request(i, n)) });

describe('SyncApi clubs', () => {
  it('lists a club with the role of the pilot', async () => {
    const kit = createMemoryServer({
      tokens: { a: 'acc-a', b: 'acc-b' },
      clubs: { c1: { name: 'Alps', members: ['acc-a', 'acc-b'] } }
    });
    const owner = as('a', kit);
    const member = as('b', kit);

    expect(await owner.listClubs()).toMatchObject([{ id: 'c1', name: 'Alps', role: 'owner' }]);
    expect(await member.listClubs()).toMatchObject([{ id: 'c1', role: 'member' }]);
    expect(await owner.listMembers('c1')).toMatchObject([
      { id: 'acc-a', role: 'owner' },
      { id: 'acc-b', role: 'member' }
    ]);
  });

  it('answers NOT_FOUND to a non-member and lets a member leave', async () => {
    const kit = createMemoryServer({
      tokens: { a: 'acc-a', b: 'acc-b', c: 'acc-c' },
      clubs: { c1: { name: 'Alps', members: ['acc-a', 'acc-b'] } }
    });

    await expect(as('c', kit).listMembers('c1')).rejects.toMatchObject({ code: Code.NotFound });
    await expect(as('a', kit).leaveClub('c1')).rejects.toMatchObject({ code: Code.FailedPrecondition });
    await as('b', kit).leaveClub('c1');
    expect(await as('b', kit).listClubs()).toEqual([]);
  });
});

describe('SyncApi club extras', () => {
  it('reads the questions of an invite and maps the application answer', async () => {
    const handle = withFake(kit, {
      features: [Feature.CLUB_APPLICATIONS],
      routes: (router) =>
        router
          .rpc(ClubService.method.getInvite, () => ({ clubName: 'Ask', questions: ['Glider?'] }))
          .rpc(ClubService.method.joinClub, () => ({ result: { case: 'applicationId', value: 'app1' } }))
    });

    expect(await as('b', handle).getInvite('t')).toEqual({
      name: 'Ask',
      description: '',
      questions: ['Glider?'],
      clubId: ''
    });
    expect(await as('b', handle).joinClub('t', ['Delta'])).toEqual({ kind: 'applied', id: 'app1' });
  });

  it('lists club tags', async () => {
    const handle = withFake(kit, {
      features: [Feature.CLUB_TAGS],
      routes: (router) =>
        router.rpc(ClubService.method.listClubTags, () => ({ tags: [{ name: 'cross' }, { name: 'soaring' }] }))
    });

    expect(await as('a', handle).listClubTags('c1')).toEqual(['cross', 'soaring']);
  });
});
