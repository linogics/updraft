// Runs the contract suite against the SQLite store with real accounts and the clock numbering,
// and checks that the state survives a restart.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Code, ConnectError, createClient, createRouterTransport } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { contractSuite } from '../../../src/lib/sync/api/contract';
import { addUser, listUsers, resetPassword } from './accounts.ts';
import { AuthService } from './gen/updraft/v1alpha1/auth_pb.js';
import { ClubService } from './gen/updraft/v1alpha1/club_pb.js';
import { Collection, SyncService } from './gen/updraft/v1alpha1/sync_pb.js';
import { memoryRoutes } from './server.ts';
import { sqliteStore } from './sqlite.ts';

const file = () => join(mkdtempSync(join(tmpdir(), 'kit-')), 'kit.db');
const flags = { accounts: true, clubs: {}, clock: true, signup: true } as const;
const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });
const put = (id: string, n: number) => ({
  collection: Collection.ROUTES,
  id,
  data: new TextEncoder().encode(JSON.stringify({ n })),
  precondition: { kind: { case: 'create' as const, value: true } }
});

const transport = createRouterTransport(memoryRoutes({ ...flags, tokens: {}, store: sqliteStore(file()) }));
const auth = createClient(AuthService, transport);
const clubs = createClient(ClubService, transport);

const t1 = (await auth.signUp({ email: 'one@example.org', password: 'contract-pass-1' })).session!.token;
const t2 = (await auth.signUp({ email: 'two@example.org', password: 'contract-pass-1' })).session!.token;
const club = (await clubs.createClub({ name: 'Contract club' }, bearer(t1))).club!;
const invite = (await clubs.createInvite({ clubId: club.id }, bearer(t1))).invite!;
await clubs.joinClub({ token: invite.token }, bearer(t2));

describe('sqlite kit', () => {
  contractSuite({ url: '', token: t1, token2: t2, club: club.id, transport });

  it('keeps the data after a restart and numbers on', async () => {
    const path = file();
    let store = sqliteStore(path);
    const id = addUser(store, 'pilot@example.org', 'secret-pass');
    const first = createRouterTransport(memoryRoutes({ ...flags, tokens: {}, store }));
    const token = (
      await createClient(AuthService, first).signIn({ email: 'pilot@example.org', password: 'secret-pass' })
    ).session!.token;
    const { version } = await createClient(SyncService, first).putItem(put('a', 1), bearer(token));
    store.close();

    store = sqliteStore(path);
    const again = createClient(SyncService, createRouterTransport(memoryRoutes({ ...flags, tokens: {}, store })));
    const { item } = await again.getItem({ collection: Collection.ROUTES, id: 'a' }, bearer(token));
    expect(item?.version).toBe(version);
    expect(listUsers(store)[0]?.id).toBe(id);

    const second = await again.putItem(put('b', 2), bearer(token));
    expect(BigInt(second.version)).toBeGreaterThan(BigInt(version));
    store.close();
  });
});

describe('accounts', () => {
  const setup = () => {
    const store = sqliteStore(file());
    const client = createClient(AuthService, createRouterTransport(memoryRoutes({ ...flags, tokens: {}, store })));
    return { store, client };
  };

  const code = async (call: Promise<unknown>) => ((await call.catch((e: unknown) => e)) as ConnectError).code;

  it('signs up, signs in and signs out', async () => {
    const { store, client } = setup();
    const up = await client.signUp({ email: 'Pilot@Example.org', password: 'secret-pass' });
    expect(await code(client.signUp({ email: 'pilot@example.org', password: 'secret-pass' }))).toBe(Code.AlreadyExists);
    expect(await code(client.signUp({ email: 'x@example.org', password: 'short' }))).toBe(Code.InvalidArgument);

    const wrong = await code(client.signIn({ email: 'pilot@example.org', password: 'nope-nope' }));
    expect(wrong).toBe(Code.Unauthenticated);
    expect(await code(client.signIn({ email: 'who@example.org', password: 'secret-pass' }))).toBe(wrong);

    const token = (await client.signIn({ email: 'PILOT@example.org', password: 'secret-pass' })).session!.token;
    expect(token).not.toBe(up.session!.token);

    const sync = createClient(SyncService, createRouterTransport(memoryRoutes({ ...flags, tokens: {}, store })));
    await sync.putItem(put('a', 1), bearer(token));
    await client.signOut({}, bearer(token));
    expect(await code(sync.getItem({ collection: Collection.ROUTES, id: 'a' }, bearer(token)))).toBe(
      Code.Unauthenticated
    );
    store.close();
  });

  it('adds, resets and lists users from the helpers', async () => {
    const { store, client } = setup();
    addUser(store, 'a@example.org', 'first-pass', 'Ann');
    expect(() => addUser(store, 'A@example.org', 'first-pass')).toThrow();
    expect(listUsers(store)).toMatchObject([{ email: 'a@example.org', name: 'Ann' }]);

    resetPassword(store, 'a@example.org', 'second-pass');
    expect(await code(client.signIn({ email: 'a@example.org', password: 'first-pass' }))).toBe(Code.Unauthenticated);
    expect((await client.signIn({ email: 'a@example.org', password: 'second-pass' })).session?.user?.name).toBe('Ann');
    store.close();
  });

  it('sees users that the CLI adds and resets while the server runs', async () => {
    const path = file();
    const server = sqliteStore(path);
    const client = createClient(
      AuthService,
      createRouterTransport(memoryRoutes({ ...flags, tokens: {}, store: server }))
    );
    // The CLI opens the same file in another process.
    const cli = sqliteStore(path);

    addUser(cli, 'b@example.org', 'first-pass', 'Bea');
    const token = (await client.signIn({ email: 'b@example.org', password: 'first-pass' })).session!.token;
    expect(token).not.toBe('');

    resetPassword(cli, 'b@example.org', 'second-pass');
    expect(await code(client.signOut({}, bearer(token)))).toBe(Code.Unauthenticated);
    expect((await client.signIn({ email: 'b@example.org', password: 'second-pass' })).session?.user?.name).toBe('Bea');
    cli.close();
    server.close();
  });
});
