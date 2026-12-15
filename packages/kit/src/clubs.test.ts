import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Code, ConnectError, createClient, createRouterTransport } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { addUser } from './accounts.ts';
import { clubCommand } from './clubs.ts';
import { AuthService } from './gen/updraft/v1alpha1/auth_pb.js';
import { ClubService, Role } from './gen/updraft/v1alpha1/club_pb.js';
import { FeedService } from './gen/updraft/v1alpha1/feed_pb.js';
import { Collection, SyncService } from './gen/updraft/v1alpha1/sync_pb.js';
import { memoryRoutes } from './server.ts';
import { sqliteStore } from './sqlite.ts';

const flags = { accounts: true, clubs: {}, clock: true, signup: true, tokens: {} } as const;
const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });
const fails = (store: ReturnType<typeof setup>['store'], ...args: string[]) =>
  expect(() => clubCommand(store, args)).toThrow();

function setup() {
  const store = sqliteStore(join(mkdtempSync(join(tmpdir(), 'clubs-')), 'kit.db'));
  const transport = createRouterTransport(memoryRoutes({ ...flags, store }));
  const run = (...args: string[]) => clubCommand(store, args);
  const ids: Record<string, string> = {};
  for (const e of ['a', 'b', 'c']) ids[e] = addUser(store, `${e}@example.org`, 'secret-pass');
  const login = async (e: string) =>
    (await createClient(AuthService, transport).signIn({ email: `${e}@example.org`, password: 'secret-pass' })).session!
      .token;
  return { store, run, transport, ids, login, clubs: createClient(ClubService, transport) };
}

const idOf = (line: string | undefined) => /id (\S+)/.exec(line ?? '')![1];

describe('club CLI', () => {
  it('creates and lists clubs, by id or name', async () => {
    const { run, clubs, login } = setup();
    const id = idOf(run('create', 'Dune Flyers', '--owner', 'A@example.org')[0]);
    expect(run('list')).toEqual([`${id}\tDune Flyers\t1 members`]);
    expect(run('members', 'dune flyers')).toEqual(['a@example.org\towner']);
    expect((await clubs.listClubs({}, bearer(await login('a')))).clubs[0]).toMatchObject({ id, role: Role.OWNER });
    expect(() => run('create', 'X', '--owner', 'nobody@example.org')).toThrow('No such user');
    expect(() => run('create', 'X')).toThrow('--owner');
    expect(() => run('create', ' ', '--owner', 'a@example.org')).toThrow();
  });

  it('invites a pilot who joins, and revokes', async () => {
    const { run, clubs, login } = setup();
    const id = idOf(run('create', 'Club', '--owner', 'a@example.org')[0]);
    const token = run('invite', id, '--days', '30')[1].replace('Token: ', '');
    const invites = run('invites', id);
    expect(invites).toHaveLength(1);

    const b = bearer(await login('b'));
    expect((await clubs.getInvite({ token }, b)).clubName).toBe('Club');
    await clubs.joinClub({ token }, b);
    expect(run('members', id)).toContain('b@example.org\tmember');

    run('revoke', id, invites[0].split('\t')[0]);
    expect(run('invites', id)).toEqual([]);
    const code = ((await clubs.joinClub({ token }, bearer(await login('c'))).catch((e: unknown) => e)) as ConnectError)
      .code;
    expect(code).toBe(Code.NotFound);
    expect(() => run('invite', id, '--days', '3')).toThrow('1, 7 or 30');
    expect(() => run('revoke', id, 'nope')).toThrow();
  });

  it('adds members, sets roles and keeps one owner', () => {
    const { run, store } = setup();
    const id = idOf(run('create', 'Club', '--owner', 'a@example.org')[0]);
    run('add', id, 'b@example.org');
    run('add', id, 'c@example.org', '--role', 'admin');
    fails(store, 'add', id, 'b@example.org');
    fails(store, 'add', id, 'c@example.org', '--role', 'owner');
    expect(run('members', id)).toEqual(['a@example.org\towner', 'b@example.org\tmember', 'c@example.org\tadmin']);

    run('role', id, 'b@example.org', 'admin');
    expect(run('members', id)).toContain('b@example.org\tadmin');
    fails(store, 'role', id, 'a@example.org', 'member');
    fails(store, 'role', id, 'b@example.org', 'owner');

    run('owner', id, 'c@example.org');
    expect(run('members', id)).toEqual(['a@example.org\tadmin', 'b@example.org\tadmin', 'c@example.org\towner']);
    fails(store, 'owner', id, 'c@example.org');
    run('remove', id, 'a@example.org');
    fails(store, 'remove', id, 'c@example.org');
    fails(store, 'remove', id, 'a@example.org');
  });

  it('tombstones the flights of a removed member and cleans up on delete', async () => {
    const { run, transport, login, store } = setup();
    const id = idOf(run('create', 'Club', '--owner', 'a@example.org')[0]);
    run('add', id, 'b@example.org');
    const [a, b] = [bearer(await login('a')), bearer(await login('b'))];
    const data = new TextEncoder().encode(JSON.stringify({ clubs: [id], club: { x: 1 } }));
    await createClient(SyncService, transport).putItem(
      { collection: Collection.FLIGHTS, id: 'f1', data, precondition: { kind: { case: 'create', value: true } } },
      b
    );
    const feed = createClient(FeedService, transport);
    const list = async () => {
      const out = [];
      for await (const page of feed.listClubFlights({ clubId: id }, a)) out.push(...page.flights);
      return out;
    };

    expect((await list())[0]).toMatchObject({ deleted: false });

    run('remove', id, 'b@example.org');
    expect((await list())[0]).toMatchObject({ deleted: true });

    run('delete', 'Club');
    expect(run('list')).toEqual([]);
    expect(store.map('clubs').size).toBe(0);
    await expect(list()).rejects.toMatchObject({ code: Code.NotFound });
  });

  it('shows a club that the CLI makes while the server runs, and rejects bad commands', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'clubs-')), 'kit.db');
    const server = sqliteStore(path);
    const cli = sqliteStore(path);
    addUser(cli, 'a@example.org', 'secret-pass');
    const client = createClient(ClubService, createRouterTransport(memoryRoutes({ ...flags, store: server })));
    const token = (
      await createClient(AuthService, createRouterTransport(memoryRoutes({ ...flags, store: server }))).signIn({
        email: 'a@example.org',
        password: 'secret-pass'
      })
    ).session!.token;
    expect((await client.listClubs({}, bearer(token))).clubs).toEqual([]);
    clubCommand(cli, ['create', 'Live', '--owner', 'a@example.org']);
    expect((await client.listClubs({}, bearer(token))).clubs).toHaveLength(1);

    for (const args of [
      [],
      ['nope'],
      ['list', 'extra'],
      ['members'],
      ['invite', 'nope'],
      ['role', 'Live', 'a@example.org']
    ]) {
      expect(() => clubCommand(cli, args)).toThrow();
    }

    cli.close();
    server.close();
  });
});
