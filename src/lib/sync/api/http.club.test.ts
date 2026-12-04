import { Code, ConnectError } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { ClubService } from '../gen/updraft/v1alpha1/club_pb';
import { Feature } from '../gen/updraft/v1alpha1/meta_pb';
import { withFake } from './fake-features';
import { ApiError, SyncApi } from './http';
import { createMemoryServer } from './memory-server';

const kit = createMemoryServer({ tokens: { a: 'acc-a', b: 'acc-b' }, clubs: {} });
const as = (token: string, handle: (req: Request) => Promise<Response> = kit) =>
  new SyncApi({ url: 'http://sync.test', token: () => token, fetch: (i, n) => handle(new Request(i, n)) });
const a = as('a');
const b = as('b');

describe('SyncApi clubs', () => {
  it('creates a club and lists it with the role', async () => {
    const club = await a.createClub({ name: 'Alps', description: 'Fly', questions: [] });

    expect(club).toMatchObject({ name: 'Alps', description: 'Fly', role: 'owner', questions: [] });
    expect(await a.listClubs()).toContainEqual(club);
    expect(await b.listClubs()).not.toContainEqual(club);
  });

  it('updates and deletes a club, a non-member sees NOT_FOUND', async () => {
    const { id } = await a.createClub({ name: 'Old', description: '', questions: [] });

    expect(await a.updateClub(id, { name: 'New', description: 'd', questions: [] })).toMatchObject({ name: 'New' });
    await expect(b.deleteClub(id)).rejects.toMatchObject({ code: Code.NotFound });
    await a.deleteClub(id);
    expect((await a.listClubs()).some((c) => c.id === id)).toBe(false);
  });

  it('lists open invites without the token and revokes one by id', async () => {
    const { id } = await a.createClub({ name: 'Open', description: '', questions: [] });
    const invite = await a.createInvite(id, 1);

    expect(await a.listInvites(id)).toEqual([{ id: invite.id, token: '', expires: invite.expires }]);
    await a.revokeInvite(id, invite.id);
    expect(await a.listInvites(id)).toEqual([]);
    await expect(b.getInvite(invite.token)).rejects.toMatchObject({ code: Code.NotFound });
  });

  it('joins at once without questions and manages members', async () => {
    const { id } = await a.createClub({ name: 'Open', description: '', questions: [] });
    const joined = await b.joinClub((await a.createInvite(id)).token, []);

    expect(joined).toMatchObject({ kind: 'joined', club: { id, role: 'member' } });
    expect(await a.listMembers(id)).toMatchObject([
      { id: 'acc-a', role: 'owner' },
      { id: 'acc-b', role: 'member' }
    ]);

    await a.setRole(id, 'acc-b', 'admin');
    expect((await a.listMembers(id)).find((x) => x.id === 'acc-b')?.role).toBe('admin');

    await expect(a.leaveClub(id)).rejects.toMatchObject({ code: Code.FailedPrecondition });
    await a.transferOwnership(id, 'acc-b');
    expect((await b.listClubs()).find((c) => c.id === id)?.role).toBe('owner');
    await a.leaveClub(id);
    expect((await a.listClubs()).some((c) => c.id === id)).toBe(false);
  });

  it('removes a member', async () => {
    const { id } = await a.createClub({ name: 'Kick', description: '', questions: [] });
    await b.joinClub((await a.createInvite(id)).token, []);

    await a.removeMember(id, 'acc-b');

    expect((await b.listClubs()).some((c) => c.id === id)).toBe(false);
  });
});

describe('SyncApi club extras', () => {
  it('reads the questions of an invite and maps the application flow', async () => {
    let pending = [{ id: 'app1', pilot: { id: 'acc-b', name: 'Bea' }, questions: ['Glider?'], answers: ['Delta'] }];
    const handle = withFake(kit, {
      features: [Feature.CLUB_APPLICATIONS],
      routes: (router) =>
        router
          .rpc(ClubService.method.getInvite, () => ({ clubName: 'Ask', questions: ['Glider?'] }))
          .rpc(ClubService.method.joinClub, () => ({ result: { case: 'applicationId', value: 'app1' } }))
          .rpc(ClubService.method.listApplications, () => ({ applications: pending }))
          .rpc(ClubService.method.acceptApplication, (req) => {
            pending = pending.filter((p) => p.id !== req.applicationId);

            return {};
          })
    });
    const admin = as('a', handle);

    expect(await as('b', handle).getInvite('t')).toEqual({
      name: 'Ask',
      description: '',
      questions: ['Glider?'],
      clubId: ''
    });
    expect(await as('b', handle).joinClub('t', ['Delta'])).toEqual({ kind: 'applied', id: 'app1' });
    expect(await admin.listApplications('c1')).toEqual([
      { id: 'app1', pilot: { id: 'acc-b', name: 'Bea' }, questions: ['Glider?'], answers: ['Delta'] }
    ]);

    await admin.acceptApplication('c1', 'app1');

    expect(await admin.listApplications('c1')).toEqual([]);
  });

  it('keeps club tags', async () => {
    let tags = ['soaring'];
    const handle = withFake(kit, {
      features: [Feature.CLUB_TAGS],
      routes: (router) =>
        router
          .rpc(ClubService.method.listClubTags, () => ({ tags: tags.map((name) => ({ name })) }))
          .rpc(ClubService.method.putClubTag, (req) => {
            tags = [...tags.filter((t) => t !== req.previousName), req.name].sort();

            return {};
          })
          .rpc(ClubService.method.deleteClubTag, (req) => {
            if (!tags.includes(req.name)) throw new ConnectError('no such tag', Code.NotFound);
            tags = tags.filter((t) => t !== req.name);

            return {};
          })
    });
    const api = as('a', handle);

    await api.putClubTag('c1', 'xc');
    await api.putClubTag('c1', 'cross', 'xc');
    expect(await api.listClubTags('c1')).toEqual(['cross', 'soaring']);

    await api.deleteClubTag('c1', 'soaring');
    expect(await api.listClubTags('c1')).toEqual(['cross']);
    await expect(api.deleteClubTag('c1', 'soaring')).rejects.toBeInstanceOf(ApiError);
  });
});
