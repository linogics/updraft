import 'fake-indexeddb/auto';

import { Code } from '@connectrpc/connect';
import type { Flight } from '@linogics/updraft-analysis/domain/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IndexedDbFlightRepository } from '../storage/indexeddb';
import { withFake } from './api/fake-features';
import { SyncClient } from './client.svelte';
import { AuthService } from './gen/updraft/v1alpha1/auth_pb';
import { ClubService } from './gen/updraft/v1alpha1/club_pb';
import { Feature } from './gen/updraft/v1alpha1/meta_pb';
import { SyncService } from './gen/updraft/v1alpha1/sync_pb';
import { feedOf, newServer, serverFetch, stubBrowser, TOKEN_A } from './testing';

const flight = (id: string): Flight => ({
  id,
  sourceName: `${id}.igc`,
  pilot: 'P',
  glider: null,
  site: null,
  date: '2026-07-15',
  fixes: [{ t: 0, lat: 47, lon: 11, alt: 1000 }]
});

const CONFIG = { url: 'http://localhost:8090' };
const LOGIN = { identity: 'a@example.org', password: 'secret-pass' };
const STORED = `updraft_http_auth:${CONFIG.url}`;

const setup = (handle = newServer({ clubs: { c1: { name: 'One', members: ['acc-a'] } } })) => {
  const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
  const client = new SyncClient({
    repo,
    engine: { cooldownMs: 0 },
    api: { fetch: serverFetch(handle) }
  });
  return { repo, client, handle };
};

const configure = () => localStorage.setItem('syncConfig', JSON.stringify(CONFIG));
const stored = () =>
  localStorage.setItem(STORED, JSON.stringify({ token: TOKEN_A, user: 'a@example.org', id: 'acc-a' }));

beforeEach(() => {
  stubBrowser();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: false }))
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('SyncClient', () => {
  it('starts the engine on init only with a stored session', async () => {
    const a = setup();
    configure();
    await a.client.init();

    expect(a.client.engine).toBeNull();
    expect(a.client.methods).toEqual([{ kind: 'password' }]);

    stored();
    const b = setup();
    await b.client.init();

    expect(b.client.engine).not.toBeNull();
    expect(b.client.session).toEqual({ user: 'a@example.org' });
    await b.client.disconnect();
  });

  it('refuses a server that does not speak v2', async () => {
    const { client } = setup();
    configure();
    vi.stubGlobal('fetch', vi.fn());
    const bad = new SyncClient({ repo: setup().repo, api: { fetch: async () => Response.json({ version: 1 }) } });

    await bad.connect(CONFIG);

    expect(bad.error).toBe('Something answered, but it is not an updraft server.');
    expect(bad.config).toBeNull();
    expect(bad.session).toBeNull();
    expect(client.error).toBeNull();
  });

  it('offers clubs only when signed in to a server that has them', async () => {
    const { client } = setup();
    configure();
    await client.init();

    expect(client.hasClub).toBe(false);
    expect(() => client.clubEntries('c1')).toThrow('Sign in');

    await client.signIn({ kind: 'password' }, LOGIN);

    expect(client.hasClub).toBe(true);
    expect(client.clubs).toMatchObject([{ id: 'c1', name: 'One', role: 'owner' }]);
    expect(await client.clubEntries('c1')).toEqual([]);
    void client.disconnect();

    const plain = setup(newServer());
    configure();
    await plain.client.init();
    await plain.client.signIn({ kind: 'password' }, LOGIN);
    expect(plain.client.hasClub).toBe(false);
    await plain.client.disconnect();
  });

  it('does nothing without a config', async () => {
    const { client } = setup();
    await client.init();

    expect(client.ready).toBe(true);
    expect(client.config).toBeNull();
  });

  it('shows a wrong password and stays signed out', async () => {
    const { client } = setup();
    configure();
    await client.init();

    await client.signIn({ kind: 'password' }, { identity: 'a@example.org', password: 'nope' });

    expect(client.error).toBe('Wrong email or password');
    expect(client.session).toBeNull();
  });

  it('signs in through the auth service', async () => {
    const { client, handle } = setup();
    configure();
    await client.init();
    const calls: string[] = [];
    const seen = serverFetch(handle);
    const spy = new SyncClient({
      repo: setup().repo,
      api: { fetch: (i, init) => (calls.push(new Request(i).url), seen(i, init)) }
    });
    await spy.connect(CONFIG);
    calls.length = 0;

    await spy.signIn({ kind: 'password' }, LOGIN);
    expect(calls.some((c) => c.endsWith('/updraft.v1alpha1.AuthService/SignIn'))).toBe(true);
    await spy.disconnect();
  });

  it('uploads everything on the first sign in and switches accounts', async () => {
    const { client, repo, handle } = setup();
    await repo.save(flight('f'));
    configure();
    await client.init();

    await client.signIn({ kind: 'password' }, LOGIN);

    expect((await feedOf(handle)).map((i) => i.id)).toEqual(['f']);
    expect((await repo.getSyncState()).account).toBe(`${CONFIG.url}|acc-a`);
    await client.syncNow();
    expect((await repo.getSyncState()).cursors.flights).toBeTruthy();

    // A token the server dropped keeps the data, the same account signs in again without a question.
    client['signedOut']();
    const cursor = (await repo.getSyncState()).cursors.flights;
    await client.signIn({ kind: 'password' }, LOGIN);
    expect((await repo.getSyncState()).cursors.flights).toBe(cursor);
    expect(client.pending).toBeNull();
    await client.disconnect();
  });

  it('signOut stops the engine and wipes the cache and the sync state', async () => {
    const { client, repo } = setup();
    await repo.save(flight('f'));
    configure();
    await client.init();
    await client.signIn({ kind: 'password' }, LOGIN);

    await client.signOut();

    expect(client.engine).toBeNull();
    expect(client.session).toBeNull();
    expect(localStorage.getItem(STORED)).toBeNull();
    expect(await repo.list()).toEqual([]);
    expect(await repo.metas('flights')).toEqual([]);
    expect(await repo.getSyncState()).toEqual({ cursors: {} });
  });

  it('disconnect keeps the records and forgets the server versions', async () => {
    const { client, repo } = setup();
    await repo.save(flight('f'));
    configure();
    await client.init();
    await client.signIn({ kind: 'password' }, LOGIN);
    expect(await repo.metas('flights')).toHaveLength(1);

    await client.disconnect();

    expect((await repo.list()).map((f) => f.id)).toEqual(['f']);
    expect(await repo.metas('flights')).toEqual([]);
    expect(await repo.getSyncState()).toEqual({ cursors: {} });
    expect(client.config).toBeNull();
  });

  describe('connect prompt', () => {
    const feed = async (handle: ReturnType<typeof newServer>) =>
      (await feedOf(handle)).filter((i) => !i.deleted).map((i) => i.id);

    /** A server that already holds flight `s` of this account. */
    const withServerFlight = async () => {
      const handle = newServer();
      const other = setup(handle);
      await other.repo.save(flight('s'));
      configure();
      await other.client.init();
      await other.client.signIn({ kind: 'password' }, LOGIN);
      await other.client.disconnect();
      return handle;
    };

    it('uploads local data without asking when the server is empty', async () => {
      const { client, repo, handle } = setup();
      await repo.save(flight('f'));
      configure();
      await client.init();

      await client.signIn({ kind: 'password' }, LOGIN);

      expect(client.pending).toBeNull();
      expect(await feed(handle)).toEqual(['f']);
      await client.disconnect();
    });

    it('downloads server data without asking when the device is empty', async () => {
      const handle = await withServerFlight();
      const { client, repo } = setup(handle);
      configure();
      await client.init();

      await client.signIn({ kind: 'password' }, LOGIN);

      expect(client.pending).toBeNull();
      expect((await repo.list()).map((f) => f.id)).toEqual(['s']);
      await client.disconnect();
    });

    it('keep this device uploads with the server versions and deletes the extras', async () => {
      const handle = await withServerFlight();
      const { client, repo } = setup(handle);
      await repo.save(flight('l'));
      configure();
      await client.init();

      const done = client.signIn({ kind: 'password' }, LOGIN);
      await vi.waitFor(() => expect(client.pending).not.toBeNull());
      expect(client.pending).toMatchObject({
        local: { flights: 1 },
        server: { flights: 1 },
        uploads: 1,
        deletes: 1
      });
      client.choose('local');
      await done;

      expect(client.pending).toBeNull();
      expect(client.uploadErrors).toEqual([]);
      expect(await feed(handle)).toEqual(['l']);
      expect((await repo.list()).map((f) => f.id)).toEqual(['l']);
      await client.disconnect();
    });

    it('keep this device overwrites an item the server has under the same id', async () => {
      const handle = await withServerFlight();
      const { client, repo } = setup(handle);
      await repo.save(flight('s'));
      configure();
      await client.init();

      const done = client.signIn({ kind: 'password' }, LOGIN);
      await vi.waitFor(() => expect(client.pending).not.toBeNull());
      client.choose('local');
      await done;

      expect(client.uploadErrors).toEqual([]);
      expect(await feed(handle)).toEqual(['s']);
      await client.disconnect();
    });

    it('keep the server replaces the local data', async () => {
      const handle = await withServerFlight();
      const { client, repo } = setup(handle);
      await repo.save(flight('l'));
      configure();
      await client.init();

      const done = client.signIn({ kind: 'password' }, LOGIN);
      await vi.waitFor(() => expect(client.pending).not.toBeNull());
      client.choose('server');
      await done;

      expect((await repo.list()).map((f) => f.id)).toEqual(['s']);
      expect(await feed(handle)).toEqual(['s']);
      expect((await repo.getSyncState()).account).toBe(`${CONFIG.url}|acc-a`);
      await client.disconnect();
    });

    it('cancel signs out and keeps the local data', async () => {
      const handle = await withServerFlight();
      const { client, repo } = setup(handle);
      await repo.save(flight('l'));
      configure();
      await client.init();

      const done = client.signIn({ kind: 'password' }, LOGIN);
      await vi.waitFor(() => expect(client.pending).not.toBeNull());
      client.choose('cancel');
      await done;

      expect(client.session).toBeNull();
      expect(client.engine).toBeNull();
      expect(localStorage.getItem(STORED)).toBeNull();
      expect((await repo.list()).map((f) => f.id)).toEqual(['l']);
      expect(await feed(handle)).toEqual(['s']);
      expect((await repo.getSyncState()).account).toBeUndefined();
    });

    it('asks again after a disconnect when both sides hold data', async () => {
      const { client, repo } = setup();
      await repo.save(flight('f'));
      configure();
      await client.init();
      await client.signIn({ kind: 'password' }, LOGIN);
      await client.disconnect();
      await repo.save(flight('g'));
      await client.connect(CONFIG);

      const done = client.signIn({ kind: 'password' }, LOGIN);
      await vi.waitFor(() => expect(client.pending).not.toBeNull());
      expect(client.pending).toMatchObject({ uploads: 2, deletes: 0 });
      client.choose('local');
      await done;

      expect(client.uploadErrors).toEqual([]);
      await client.disconnect();
    });
  });

  it('tells subscribers when a pull applied records and loads a missing track on demand', async () => {
    const handle = newServer();
    const other = setup(handle);
    await other.repo.save(flight('remote'));
    configure();
    await other.client.init();
    await other.client.signIn({ kind: 'password' }, LOGIN);
    await other.client.disconnect();

    const { client, repo } = setup(handle);
    configure();
    await client.init();
    const seen: number[] = [];
    const off = client.onApplied((n) => seen.push(n));

    await client.signIn({ kind: 'password' }, LOGIN);

    expect(seen).toEqual([1]);
    expect(await repo.get('remote')).toBeUndefined();
    expect((await client.fetchTrack('remote')).length).toBe(1);
    expect((await repo.get('remote'))?.fixes).toHaveLength(1);
    off();
    void client.disconnect();
  });

  it('forgets the token when the server refuses it', async () => {
    const { client } = setup();
    configure();
    localStorage.setItem(STORED, JSON.stringify({ token: 'expired', user: 'a@example.org', id: 'acc-a' }));
    await client.init();

    await client.syncNow();
    await vi.waitFor(() => expect(client.session).toBeNull());

    expect(client.error).toBe('Signed out, sign in again.');
    expect(localStorage.getItem(STORED)).toBeNull();
  });

  it('rejects an invalid server before touching storage', async () => {
    const { client } = setup();
    await client.connect({ url: 'http://evil.example' });

    expect(client.config).toBeNull();
    expect(client.error).not.toBeNull();
    expect(localStorage.getItem('syncConfig')).toBeNull();
  });
});

describe('SyncClient sign in discovery', () => {
  const discovering = () =>
    withFake(newServer({ clubs: {} }), {
      features: [Feature.SSO_DISCOVERY],
      routes: (router) =>
        router.rpc(AuthService.method.discoverSignIn, (req) => {
          if (req.email === 'down@mail.example') throw new Error('boom');

          return req.email.endsWith('@club.example')
            ? { password: false, provider: { id: 'club', label: 'Club' } }
            : { password: true };
        })
    });

  it('offers discovery only when the server has it', async () => {
    const plain = setup();
    configure();
    await plain.client.init();
    expect(plain.client.canDiscover).toBe(false);

    const extra = setup(discovering());
    await extra.client.init();
    expect(extra.client.canDiscover).toBe(true);
  });

  it('answers the method of an address and keeps a failure as the error', async () => {
    const { client } = setup(discovering());
    configure();
    await client.init();

    expect(await client.discover('pia@club.example')).toEqual({
      password: false,
      provider: { id: 'club', label: 'Club' }
    });
    expect(await client.discover('pia@mail.example')).toEqual({ password: true });
    expect([client.busy, client.error]).toEqual([false, null]);

    expect(await client.discover('down@mail.example')).toBeNull();
    expect(client.error).not.toBeNull();
    expect(client.busy).toBe(false);
  });
});

describe('SyncClient clubs', () => {
  const signedIn = async (handle = newServer({ clubs: {} })) => {
    const s = setup(handle);
    configure();
    await s.client.init();
    await s.client.signIn({ kind: 'password' }, LOGIN);
    return s;
  };

  it('announces tags only when the server has them', async () => {
    const plain = await signedIn();
    expect(plain.client.hasClubTags).toBe(false);
    await plain.client.disconnect();

    const extra = await signedIn(
      withFake(newServer({ clubs: {} }), { features: [Feature.CLUB_TAGS], routes: () => {} })
    );
    expect(extra.client.hasClubTags).toBe(true);
    await extra.client.disconnect();
  });

  it('offers club routes only when the server has them', async () => {
    const plain = await signedIn();
    expect(plain.client.hasClubRoutes).toBe(false);
    await plain.client.disconnect();

    const extra = await signedIn(
      withFake(newServer({ clubs: {} }), { features: [Feature.CLUB_ROUTES], routes: () => {} })
    );
    expect(extra.client.hasClubRoutes).toBe(true);
    await extra.client.signOut();
    expect(extra.client.hasClubRoutes).toBe(false);
    await extra.client.disconnect();

    const noClubs = await signedIn(withFake(newServer(), { features: [Feature.CLUB_ROUTES], routes: () => {} }));
    expect(noClubs.client.hasClubRoutes).toBe(false);
    await noClubs.client.disconnect();
  });

  it('offers club tasks only when the server has them', async () => {
    const plain = await signedIn();
    expect(plain.client.hasClubTasks).toBe(false);
    await plain.client.disconnect();

    const extra = await signedIn(
      withFake(newServer({ clubs: {} }), { features: [Feature.CLUB_TASKS], routes: () => {} })
    );
    expect(extra.client.hasClubTasks).toBe(true);
    await extra.client.signOut();
    expect(extra.client.hasClubTasks).toBe(false);
    await extra.client.disconnect();

    const noClubs = await signedIn(withFake(newServer(), { features: [Feature.CLUB_TASKS], routes: () => {} }));
    expect(noClubs.client.hasClubTasks).toBe(false);
    await noClubs.client.disconnect();
  });

  it('offers club flights in the feed only with the community, the clubs and a session', async () => {
    const all = [Feature.DISCOVER, Feature.COMMUNITY, Feature.COMMUNITY_CLUB_FLIGHTS];
    const offered = await signedIn(withFake(newServer({ clubs: {} }), { features: all, routes: () => {} }));
    expect(offered.client.hasFeedClubFlights).toBe(true);
    await offered.client.signOut();
    expect(offered.client.hasFeedClubFlights).toBe(false);

    const none = await signedIn(withFake(newServer({ clubs: {} }), { features: all.slice(0, 2), routes: () => {} }));
    expect(none.client.hasFeedClubFlights).toBe(false);
    await none.client.disconnect();

    const alone = [Feature.DISCOVER, Feature.COMMUNITY_CLUB_FLIGHTS];
    const bare = await signedIn(withFake(newServer({ clubs: {} }), { features: alone, routes: () => {} }));
    expect(bare.client.hasFeedClubFlights).toBe(false);
    await bare.client.disconnect();
  });

  it('offers server rendering only with the feature, a web site and a session', async () => {
    const render = { features: [Feature.RENDER], routes: () => {} };
    const offered = await signedIn(withFake(newServer({ webUrl: 'https://club.example/' }), render));
    expect(offered.client.renderUrl).toBe('https://club.example/render');
    await offered.repo.save(flight('mine'));
    expect(await offered.client.syncedFlightIds()).toEqual(new Set(['mine']));
    const [meta] = await offered.repo.metas('flights');
    vi.spyOn(offered.repo, 'metas').mockResolvedValueOnce([{ ...meta, deleted: true }]);
    expect(await offered.client.syncedFlightIds()).toEqual(new Set());
    await offered.client.signOut();
    expect(offered.client.renderUrl).toBe('');

    for (const server of [newServer({ webUrl: 'https://club.example/' }), withFake(newServer(), render)]) {
      const without = await signedIn(server);
      expect(without.client.renderUrl).toBe('');
      await without.client.disconnect();
    }
  });

  it('opens the change stream only when the server has it and closes it on disconnect', async () => {
    let open = 0;
    const handle = withFake(newServer({ clubs: {} }), {
      features: [Feature.WATCH],
      routes: (router) =>
        router.rpc(SyncService.method.watchChanges, async function* (_req, ctx) {
          open++;
          yield { feed: { case: 'clubId', value: 'c1' }, cursor: '1' };
          await new Promise((resolve) => ctx.signal.addEventListener('abort', resolve));
          open--;
        })
    });
    const { client } = setup(handle);
    const seen = new Promise<string>((resolve) => client.onClubChange(resolve));
    configure();
    await client.init();
    await client.signIn({ kind: 'password' }, LOGIN);
    expect([await seen, open]).toEqual(['c1', 1]);

    await client.disconnect();
    await vi.waitFor(() => expect(open).toBe(0));
  });

  it('keeps the club list in step with the leave rules', async () => {
    const { client } = await signedIn(
      newServer({
        clubs: { c1: { name: 'One', members: ['acc-a'] }, c2: { name: 'Two', members: ['acc-b', 'acc-a'] } }
      })
    );
    expect(client.clubs.map((c) => c.role)).toEqual(['owner', 'member']);

    await expect(client.leaveClub('c1')).rejects.toMatchObject({ code: Code.FailedPrecondition });
    expect(client.clubs).toHaveLength(2);

    await client.leaveClub('c2');
    expect(client.clubs.map((c) => c.name)).toEqual(['One']);
    await client.disconnect();
  });

  it('keeps the club list when a refresh fails and tells the caller that changed clubs', async () => {
    let down = false;
    const base = newServer({
      clubs: { c1: { name: 'One', members: ['acc-a'] }, c2: { name: 'Two', members: ['acc-b', 'acc-a'] } }
    });
    const handle = (req: Request) =>
      down && req.url.endsWith('.ClubService/ListClubs') ? Response.error() : base(req);
    const { client } = setup(handle as typeof base);
    configure();
    await client.init();
    await client.signIn({ kind: 'password' }, LOGIN);
    expect(client.clubs).toHaveLength(2);

    down = true;
    await client.refreshClubs();
    expect(client.clubs).toHaveLength(2);

    await expect(client.leaveClub('c2')).rejects.toThrow();
    expect(client.clubs).toHaveLength(2);
    await client.disconnect();
  });

  it('lists the tags of all clubs once, sorted', async () => {
    const tags: Record<string, string[]> = { c1: ['xc'], c2: ['xc', 'air'] };
    const { client } = await signedIn(
      withFake(newServer({ clubs: { c1: { name: 'A', members: ['acc-a'] }, c2: { name: 'B', members: ['acc-a'] } } }), {
        features: [Feature.CLUB_TAGS],
        routes: (router) =>
          router.rpc(ClubService.method.listClubTags, (req) => ({
            tags: (tags[req.clubId] ?? []).map((name) => ({ name }))
          }))
      })
    );

    expect(await client.allClubTags()).toEqual(['air', 'xc']);
    await client.disconnect();
  });
});
