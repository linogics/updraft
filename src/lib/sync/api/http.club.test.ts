import { Code } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { ApiError, SyncApi } from './http';
import { createMemoryServer } from './memory-server';

const handle = createMemoryServer({
  tokens: { a: 'acc-a', b: 'acc-b' },
  clubs: {},
  clubExtras: true
});
const as = (token: string) =>
  new SyncApi({ url: 'http://sync.test', token: () => token, fetch: (i, n) => handle(new Request(i, n)) });
const a = as('a');
const b = as('b');

describe('SyncApi clubs', () => {
  it('creates a club and lists it with the role and the questions', async () => {
    const club = await a.createClub({ name: 'Alps', description: 'Fly', questions: ['Why?'] });

    expect(club).toMatchObject({ name: 'Alps', description: 'Fly', role: 'owner', questions: ['Why?'] });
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

  it('invites, answers the question form and lets an admin accept', async () => {
    const { id } = await a.createClub({ name: 'Ask', description: '', questions: ['Glider?'] });
    const invite = await a.createInvite(id);

    expect(await b.getInvite(invite.token)).toEqual({
      name: 'Ask',
      description: '',
      questions: ['Glider?'],
      clubId: ''
    });
    const joined = await b.joinClub(invite.token, ['Delta']);
    expect(joined.kind).toBe('applied');

    const [app] = await a.listApplications(id);
    expect(app).toMatchObject({ questions: ['Glider?'], answers: ['Delta'] });
    await a.acceptApplication(id, app.id);

    expect((await b.listClubs()).map((c) => c.id)).toContain(id);
    await expect(a.acceptApplication(id, app.id)).rejects.toMatchObject({ code: Code.NotFound });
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

  it('keeps club tags', async () => {
    const { id } = await a.createClub({ name: 'Tags', description: '', questions: [] });

    await a.putClubTag(id, 'xc');
    await a.putClubTag(id, 'soaring');
    await a.putClubTag(id, 'cross', 'xc');
    expect(await a.listClubTags(id)).toEqual(['cross', 'soaring']);

    await a.deleteClubTag(id, 'soaring');
    expect(await a.listClubTags(id)).toEqual(['cross']);
    await expect(a.deleteClubTag(id, 'soaring')).rejects.toBeInstanceOf(ApiError);
  });
});
