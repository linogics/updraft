// The contract suite of the Connect sync spec in proto/updraft/v1alpha1. It calls a server through the generated
// clients, so it works with any implementation. A group is skipped when the server does not announce its feature.
import { Code, ConnectError, createClient, type Transport } from '@connectrpc/connect';
import { createConnectTransport } from '@connectrpc/connect-web';
import { scoreClubTaskFlight } from '@linogics/updraft-analysis/club/task';
import { destination } from '@linogics/updraft-analysis/domain/geo';
import type { Fix } from '@linogics/updraft-analysis/domain/model';
import { straight } from '@linogics/updraft-analysis/domain/testing/tracks';
import { BUILTIN_LEAGUES } from '@linogics/updraft-analysis/xc/builtinLeagues';
import { solveFlight } from '@linogics/updraft-analysis/xc/solve';
import { afterAll, beforeAll, describe, expect, it, type TestContext } from 'vitest';

import { AccountService } from '../gen/updraft/v1alpha1/account_pb';
import { AuthService } from '../gen/updraft/v1alpha1/auth_pb';
import { ClubService, MemberVisibility, Role } from '../gen/updraft/v1alpha1/club_pb';
import { type ClubRoute, ClubRouteService } from '../gen/updraft/v1alpha1/club_route_pb';
import { type ClubTask, type ClubTaskEntry, ClubTaskService } from '../gen/updraft/v1alpha1/club_task_pb';
import { CommunityService, type FeedItem, HighlightKind } from '../gen/updraft/v1alpha1/community_pb';
import { DiscoverService, Visibility } from '../gen/updraft/v1alpha1/discover_pb';
import { FeedService } from '../gen/updraft/v1alpha1/feed_pb';
import { GliderService } from '../gen/updraft/v1alpha1/glider_pb';
import { LeagueService } from '../gen/updraft/v1alpha1/league_pb';
import { LiveService, TrackerSource } from '../gen/updraft/v1alpha1/live_pb';
import { Feature, MetaService } from '../gen/updraft/v1alpha1/meta_pb';
import { PlannerDataService } from '../gen/updraft/v1alpha1/planner_pb';
import { NotificationChannel, NotificationKind, SocialService } from '../gen/updraft/v1alpha1/social_pb';
import {
  Collection,
  type Item,
  ItemSchema,
  SyncService,
  type WatchChangesResponse
} from '../gen/updraft/v1alpha1/sync_pb';
import { solveProof } from '../proof';
import { CURSOR_EXPIRED, ErrorInfoSchema } from './retry';

export interface ContractEnv {
  /** Server address, any path prefix stays. Not needed with a `transport`. */
  url: string;
  /** An account the suite may write to. */
  token: string;
  /** A second account, enables the isolation and club tests. */
  token2?: string;
  /** A club both accounts belong to. The first account owns it and the second is a member. The suite never creates or changes clubs. */
  club?: string;
  /** An address of an organization with its own provider. Enables the provider case of sign in discovery. */
  ssoEmail?: string;
  /** Replaces the HTTP transport, for a server that runs in the same process. */
  transport?: Transport;
}

const bytesOf = (s: string) => new TextEncoder().encode(s);
const json = (v: object) => bytesOf(JSON.stringify(v));
const parse = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(b)) as Record<string, unknown>;
const fix = { time: 1, lat: 46.5, lon: 8.1, alt: 1200 };

async function collect<T>(stream: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const m of stream) out.push(m);
  return out;
}

/** A server may score in the background, so a check is tried again until it passes or the time is up. */
async function eventually<T>(check: () => Promise<T>, ms = 90_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return await check();
    } catch (e) {
      if (Date.now() > end) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

/** Auth calls are rate limited on real servers, so a RESOURCE_EXHAUSTED answer waits and tries again. */
async function unlimited<T>(call: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (e) {
      if (!(e instanceof ConnectError) || e.code !== Code.ResourceExhausted || attempt >= 10) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

/** A cursor no server has handed out: unknown text, and a number far above any counter. */
const UNKNOWN_CURSORS = ['contract~unknown~cursor', String(Number.MAX_SAFE_INTEGER)];

/** Expects INVALID_ARGUMENT with the reason CURSOR_EXPIRED. */
async function expired(call: Promise<unknown>) {
  const e = await fails(call, Code.InvalidArgument);
  expect(e.findDetails(ErrorInfoSchema)[0]?.reason).toBe(CURSOR_EXPIRED);
}

/** Expects the call to fail with `code`. Returns the error for a look at its details. */
async function fails(call: Promise<unknown>, code: Code): Promise<ConnectError> {
  const e: unknown = await call.then(
    () => null,
    (err: unknown) => err
  );
  expect(e).toBeInstanceOf(ConnectError);
  expect((e as ConnectError).code).toBe(code);
  return e as ConnectError;
}

export function contractSuite(env: ContractEnv) {
  // Read lazily, a caller may fill the url after the suite is registered.
  const base = () =>
    env.transport ?? createConnectTransport({ baseUrl: env.url.replace(/\/$/, ''), useBinaryFormat: true });
  const prefix = `contract-${Math.random().toString(36).slice(2, 10)}`;
  const written: { token: string; collection: Collection; id: string }[] = [];
  let features: Feature[] = [];
  let signup = false;
  let proofOfWork = false;
  let emailConfirmation = false;
  let pushKey = '';
  let limits = { maxPage: 100, maxItemBytes: 0, maxTrackBytes: 0 };
  let n = 0;

  const newId = () => `${prefix}-${++n}`;

  /** The clients of one account. `null` sends no token. */
  const as = (token: string | null = env.token) => {
    const t = base();
    const authed = (h: HeadersInit | undefined) => {
      const headers = new Headers(h);
      if (token) headers.set('authorization', `Bearer ${token}`);
      return headers;
    };

    const transport: Transport = {
      unary: (m, s, ms, h, i, c) => t.unary(m, s, ms, authed(h), i, c),
      stream: (m, s, ms, h, i, c) => t.stream(m, s, ms, authed(h), i, c)
    };
    return {
      meta: createClient(MetaService, transport),
      auth: createClient(AuthService, transport),
      account: createClient(AccountService, transport),
      sync: createClient(SyncService, transport),
      club: createClient(ClubService, transport),
      clubRoutes: createClient(ClubRouteService, transport),
      clubTasks: createClient(ClubTaskService, transport),
      discover: createClient(DiscoverService, transport),
      live: createClient(LiveService, transport),
      community: createClient(CommunityService, transport),
      planner: createClient(PlannerDataService, transport),
      feed: createClient(FeedService, transport),
      league: createClient(LeagueService, transport),
      glider: createClient(GliderService, transport),
      social: createClient(SocialService, transport)
    };
  };

  async function put(
    id: string,
    data: object,
    times: Record<string, number>,
    version?: string,
    token = env.token,
    collection = Collection.FLIGHTS
  ) {
    written.push({ token, collection, id });
    return as(token).sync.putItem({
      collection,
      id,
      data: json(data),
      times,
      precondition: {
        kind: version === undefined ? { case: 'create', value: true } : { case: 'version', value: version }
      }
    });
  }

  const get = (id: string, token = env.token, collection = Collection.FLIGHTS) =>
    as(token)
      .sync.getItem({ collection, id })
      .then((r) => r.item as Item);

  const del = (id: string, version: string, token = env.token) =>
    as(token).sync.deleteItem({ collection: Collection.FLIGHTS, id, version });

  const changes = async (collection: Collection, cursor = '', pageSize = 0, token = env.token) =>
    collect(as(token).sync.listChanges({ collection, cursor, pageSize }));

  // The cursor after everything that is there now, so a test sees only its own changes.
  async function endCursor(collection: Collection): Promise<string> {
    const pages = await changes(collection);
    return pages[pages.length - 1]?.cursor ?? '';
  }

  async function changesSince(cursor: string, token?: string) {
    const items = (await changes(Collection.FLIGHTS, cursor, 2, token)).flatMap((p) => p.items);
    return items.filter((i) => i.id.startsWith(prefix));
  }

  /** A solved challenge, or none when the server asks for none. */
  async function proof() {
    if (!proofOfWork) return undefined;
    const c = await unlimited(() => as(null).auth.getSignUpChallenge({}));
    return solveProof(c.challenge, c.difficulty);
  }

  /**
   * A throwaway account, so a test may fill it up or delete it. Skips the test when the server has no sign up or
   * wants the email confirmed first.
   */
  async function fresh(ctx: TestContext) {
    if (!signup || emailConfirmation) ctx.skip();

    const email = `${prefix}-${++n}@example.invalid`;
    const solved = await proof();
    const res = await unlimited(() => as(null).auth.signUp({ email, password: 'contract-pass-1', proof: solved }));
    return { email, token: res.session?.token ?? '', name: res.session?.user?.name ?? '' };
  }

  /** Deletes a throwaway account after its test, best effort. */
  const drop = (a: { email: string; token: string }) =>
    as(a.token)
      .account.deleteAccount({ confirmEmail: a.email, password: 'contract-pass-1' })
      .catch(() => {});

  const hasClubs = () => features.includes(Feature.CLUBS);
  const needClubs = (ctx: TestContext) => {
    if (!hasClubs() || !env.token2 || !env.club) ctx.skip();
  };

  const needTwo = (ctx: TestContext, feature?: Feature) => {
    if (!hasClubs() || !env.token2 || !env.club || (feature !== undefined && !features.includes(feature))) ctx.skip();
  };

  /** Sets who sees the first account in the club. Skips the test when the server has no membership settings. */
  async function membership(ctx: TestContext) {
    const clubId = env.club ?? '';
    const was = (await as().club.listClubs({})).clubs.find((c) => c.id === clubId)?.settings;
    if (!was) ctx.skip();
    const set = (visibility: MemberVisibility) =>
      as().club.updateMembershipSettings({ clubId, settings: { visibility, shareByDefault: was.shareByDefault } });
    return { set, restore: () => set(was.visibility) };
  }

  beforeAll(async () => {
    const caps = await as(null).meta.getCapabilities({});
    features = caps.features;
    signup = !!caps.auth?.signup;
    proofOfWork = !!caps.auth?.proofOfWork;
    emailConfirmation = !!caps.auth?.emailConfirmation;
    pushKey = caps.webPushPublicKey;
    limits = {
      maxPage: caps.limits?.maxPage || 100,
      maxItemBytes: Number(caps.limits?.maxItemBytes ?? 0),
      maxTrackBytes: Number(caps.limits?.maxTrackBytes ?? 0)
    };
  });

  afterAll(async () => {
    // Tombstones stay on the server, there is no way to purge them.
    for (const w of written) {
      const cur = await as(w.token)
        .sync.getItem({ collection: w.collection, id: w.id })
        .catch(() => null);

      if (cur?.item && !cur.item.deleted) {
        await as(w.token)
          .sync.deleteItem({ collection: w.collection, id: w.id, version: cur.item.version })
          .catch(() => {});
      }
    }
  });

  describe('capabilities and auth', () => {
    it('answers capabilities without a token', async () => {
      const caps = await as(null).meta.getCapabilities({});
      expect(caps.limits?.maxPage).toBeGreaterThanOrEqual(1);
      expect(caps.auth).toBeDefined();
    });

    it('answers UNAUTHENTICATED without a token', async () => {
      await fails(collect(as(null).sync.listChanges({ collection: Collection.FLIGHTS })), Code.Unauthenticated);
      await fails(
        as(null).sync.putItem({
          collection: Collection.FLIGHTS,
          id: newId(),
          data: json({}),
          precondition: { kind: { case: 'create', value: true } }
        }),
        Code.Unauthenticated
      );
    });

    it('answers UNAUTHENTICATED for a wrong password', async (ctx) => {
      if (!(await as(null).meta.getCapabilities({})).auth?.password) ctx.skip();

      await fails(
        unlimited(() => as(null).auth.signIn({ email: `${prefix}@example.invalid`, password: 'wrong-password' })),
        Code.Unauthenticated
      );
    });
  });

  describe('sign up', () => {
    const signUp = (solved?: { challenge: string; nonce: string }) =>
      unlimited(() =>
        as(null).auth.signUp({ email: `${prefix}-up@example.invalid`, password: 'contract-pass-1', proof: solved })
      );

    it('answers UNIMPLEMENTED to a challenge without proof of work', async (ctx) => {
      if (proofOfWork) ctx.skip();

      await fails(
        unlimited(() => as(null).auth.getSignUpChallenge({})),
        Code.Unimplemented
      );
    });

    it('refuses a missing, a wrong and a used proof', async (ctx) => {
      if (!signup || !proofOfWork) ctx.skip();

      const refused = async (solved?: { challenge: string; nonce: string }) => {
        const e = await fails(signUp(solved), Code.InvalidArgument);
        expect(e.findDetails(ErrorInfoSchema)[0]).toMatchObject({ reason: 'PROOF_OF_WORK', domain: 'updraft' });
      };

      await refused();
      const solved = (await proof())!;
      await refused({ ...solved, challenge: 'contract-unknown-challenge' });

      await refused({ ...solved, nonce: 'x'.repeat(33) });

      // A refused proof may use the challenge up, so this one is fresh.
      const good = (await proof())!;
      const res = await signUp(good);
      if (res.session) await drop({ email: `${prefix}-up@example.invalid`, token: res.session.token });
      await refused(good);
    });

    it('answers the same without a session for a new and a repeated email', async (ctx) => {
      if (!signup || !emailConfirmation) ctx.skip();

      const first = await signUp(await proof());
      const second = await signUp(await proof());
      expect(first.session).toBeUndefined();
      expect(second).toEqual(first);
    });
  });

  describe('sign in discovery', () => {
    const discover = (email: string) => unlimited(() => as(null).auth.discoverSignIn({ email }));

    it('answers UNIMPLEMENTED without the feature', async (ctx) => {
      if (features.includes(Feature.SSO_DISCOVERY)) ctx.skip();

      await fails(discover(`${prefix}@example.invalid`), Code.Unimplemented);
    });

    it('answers password for an address of no organization', async (ctx) => {
      if (!features.includes(Feature.SSO_DISCOVERY)) ctx.skip();

      const res = await discover(`${prefix}@example.invalid`);
      expect(res.password).toBe(true);
      expect(res.provider).toBeUndefined();
    });

    it('answers the provider of an organization address', async (ctx) => {
      if (!features.includes(Feature.SSO_DISCOVERY) || !env.ssoEmail) return ctx.skip();

      const res = await discover(env.ssoEmail);
      const oauth = (await as(null).meta.getCapabilities({})).auth?.oauth ?? [];
      expect(res.provider?.id).toBeTruthy();
      expect(oauth.map((p) => p.id)).toContain(res.provider?.id);
    });
  });

  describe('items', () => {
    it('creates, reads, updates and checks preconditions', async () => {
      const id = newId();
      const noCondition = as().sync.putItem({ collection: Collection.FLIGHTS, id, data: json({}) });
      await fails(noCondition, Code.InvalidArgument);

      const created = await put(id, { name: 'a' }, { name: 1 });
      const read = await get(id);
      expect(read).toMatchObject({ id, version: created.version, deleted: false, times: { name: 1 } });
      expect(parse(read.data)).toEqual({ name: 'a' });

      const again = await fails(put(id, { name: 'b' }, { name: 2 }), Code.AlreadyExists);
      expect(again.findDetails(ItemSchema)[0]?.version).toBe(created.version);

      const updated = await put(id, { name: 'b' }, { name: 2 }, created.version);
      expect(updated.version).not.toBe(created.version);

      const stale = await fails(put(id, { name: 'c' }, { name: 3 }, created.version), Code.FailedPrecondition);
      expect(stale.findDetails(ItemSchema)[0]?.version).toBe(updated.version);
    });

    it('answers NOT_FOUND for unknown items', async () => {
      const id = newId();
      await fails(get(id), Code.NotFound);
      await fails(put(id, {}, {}, 'nope'), Code.NotFound);
      await fails(del(id, 'nope'), Code.NotFound);
    });

    it('keeps a tombstone and revives it', async () => {
      const id = newId();
      const created = await put(id, { a: 1 }, { a: 1 });
      await fails(del(id, 'stale'), Code.FailedPrecondition);
      await del(id, created.version);

      const tomb = await get(id);
      expect(tomb).toMatchObject({ id, deleted: true });
      expect(tomb.data).toHaveLength(0);
      expect(tomb.version).not.toBe(created.version);

      await fails(put(id, { a: 2 }, { a: 2 }), Code.AlreadyExists);
      await put(id, { a: 2 }, { a: 2 }, tomb.version);
      expect(parse((await get(id)).data)).toEqual({ a: 2 });
    });

    it('stores camera paths, routes and gliders', async () => {
      await put(newId(), { points: [] }, { points: 1 }, undefined, env.token, Collection.CAMERA_PATHS);
      await put(newId(), { name: 'Alps', points: [] }, { name: 1, points: 1 }, undefined, env.token, Collection.ROUTES);
      const glider = newId();
      await put(
        glider,
        { name: 'Aspen', polar: null },
        { name: 1, polar: 1 },
        undefined,
        env.token,
        Collection.GLIDERS
      );
      expect(parse((await get(glider, env.token, Collection.GLIDERS)).data)).toMatchObject({ name: 'Aspen' });
      const feed = await changes(Collection.GLIDERS);
      expect(feed.flatMap((p) => p.items).some((i) => i.id === glider)).toBe(true);
    });

    it('answers INVALID_ARGUMENT for data over the limit', async (ctx) => {
      if (limits.maxItemBytes > 10_000_000) ctx.skip();

      await fails(put(newId(), { pad: 'x'.repeat(limits.maxItemBytes + 1) }, {}), Code.InvalidArgument);
    });

    it('keeps the items of each account apart', async (ctx) => {
      if (!env.token2) ctx.skip();

      const id = newId();
      await put(id, {}, {});
      await fails(get(id, env.token2), Code.NotFound);
    });
  });

  describe('prefs', () => {
    const PREFS = Collection.PREFS;
    const account = async (token: string, data: object) => {
      const cur = await get('account', token, PREFS).catch(() => null);
      const kind = cur
        ? ({ case: 'version', value: cur.version } as const)
        : ({ case: 'create', value: true } as const);
      const res = await as(token).sync.putItem({
        collection: PREFS,
        id: 'account',
        data: json(data),
        precondition: { kind }
      });
      return { prev: cur, version: res.version };
    };

    // Puts the item back the way it was, so the test leaves the account as it found it.
    const restore = async (token: string, prev: Item | null) => {
      const cur = await get('account', token, PREFS).catch(() => null);
      if (!cur) return;

      if (prev && !prev.deleted) {
        await as(token).sync.putItem({
          collection: PREFS,
          id: 'account',
          data: prev.data,
          times: prev.times,
          precondition: { kind: { case: 'version', value: cur.version } }
        });
      } else if (!cur.deleted) {
        await as(token).sync.deleteItem({ collection: PREFS, id: 'account', version: cur.version });
      }
    };

    it('stores the account item and checks its version', async () => {
      const first = await account(env.token, { units: 'a' });
      try {
        expect(parse((await get('account', env.token, PREFS)).data)).toEqual({ units: 'a' });

        const second = await account(env.token, { units: 'b' });
        expect(second.version).not.toBe(first.version);

        const stale = await fails(
          as().sync.putItem({
            collection: PREFS,
            id: 'account',
            data: json({ units: 'c' }),
            precondition: { kind: { case: 'version', value: first.version } }
          }),
          Code.FailedPrecondition
        );
        expect(stale.findDetails(ItemSchema)[0]?.version).toBe(second.version);
      } finally {
        await restore(env.token, first.prev);
      }
    });

    it('answers INVALID_ARGUMENT for any other id', async () => {
      const id = newId();
      await fails(put(id, {}, {}, undefined, env.token, PREFS), Code.InvalidArgument);
      await fails(get(id, env.token, PREFS), Code.InvalidArgument);
      await fails(as().sync.deleteItem({ collection: PREFS, id, version: '1' }), Code.InvalidArgument);
    });

    it('keeps the prefs of each account apart', async (ctx) => {
      if (!env.token2) ctx.skip();

      const a = await account(env.token, { owner: 'a' });
      const b = await account(env.token2 ?? '', { owner: 'b' });
      try {
        expect(parse((await get('account', env.token, PREFS)).data)).toEqual({ owner: 'a' });
        expect(parse((await get('account', env.token2, PREFS)).data)).toEqual({ owner: 'b' });
      } finally {
        await restore(env.token, a.prev);
        await restore(env.token2 ?? '', b.prev);
      }
    });
  });

  describe('feed', () => {
    it('streams changes in order and pages with a cursor', async () => {
      const start = await endCursor(Collection.FLIGHTS);
      const [a, b, c] = [newId(), newId(), newId()];
      const ra = await put(a, { n: 1 }, { n: 1 });
      await put(b, { n: 2 }, { n: 1 });
      await put(c, { n: 3 }, { n: 1 });

      const pages = await changes(Collection.FLIGHTS, start, 2);
      expect(pages[0].items).toHaveLength(2);
      expect(pages[0].items.map((i) => i.id)).toEqual([a, b]);
      expect((await changesSince(start)).map((i) => i.id)).toEqual([a, b, c]);

      const mid = await endCursor(Collection.FLIGHTS);
      await put(a, { n: 9 }, { n: 2 }, ra.version);
      await del(b, (await get(b)).version);

      const found = await changesSince(mid);
      expect(found.map((i) => [i.id, i.deleted])).toEqual([
        [a, false],
        [b, true]
      ]);
      expect(found[1].data).toHaveLength(0);
    });

    it('sends nothing when the client is caught up', async () => {
      const end = await endCursor(Collection.FLIGHTS);
      expect(await changes(Collection.FLIGHTS, end)).toEqual([]);
    });

    it('answers CURSOR_EXPIRED for an unknown cursor and INVALID_ARGUMENT for a bad page size', async () => {
      for (const cursor of UNKNOWN_CURSORS) await expired(changes(Collection.FLIGHTS, cursor));
      await fails(changes(Collection.FLIGHTS, '', limits.maxPage + 1), Code.InvalidArgument);
      await fails(changes(Collection.FLIGHTS, '', -1), Code.InvalidArgument);
    });
  });

  describe('watch', () => {
    /** Opens WatchChanges and writes until an event matches. The stream may open only after the first write. */
    async function watchFor(token: string, write: () => Promise<unknown>, match: (e: WatchChangesResponse) => boolean) {
      const ctrl = new AbortController();
      const events: WatchChangesResponse[] = [];
      const reading = (async () => {
        for await (const e of as(token).sync.watchChanges({}, { signal: ctrl.signal })) events.push(e);
      })().catch(() => {});

      try {
        for (let i = 0; i < 5; i++) {
          await write();
          for (const end = Date.now() + 2000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
            const hit = events.find(match);
            if (hit) return hit;
          }
        }

        throw new Error('No change event arrived.');
      } finally {
        ctrl.abort();
        await reading;
      }
    }

    it('tells a watcher that a collection of its account changed', async (ctx) => {
      if (!features.includes(Feature.WATCH)) ctx.skip();

      const id = newId();
      let version: string | undefined;
      const e = await watchFor(
        env.token,
        async () => (version = (await put(id, { n: 1 }, { n: Date.now() }, version)).version),
        (e) => e.feed.case === 'collection' && e.feed.value === Collection.FLIGHTS
      );
      expect(e.cursor).not.toBe('');
      await changes(Collection.FLIGHTS, e.cursor);
    });

    it('tells a member that the feed of a club changed', async (ctx) => {
      needTwo(ctx, Feature.WATCH);

      const id = env.club ?? '';
      const flight = newId();
      let version: string | undefined;
      await watchFor(
        env.token,
        async () =>
          (version = (
            await put(flight, { hasTrack: true, clubs: [id], club: { n: Date.now() } }, {}, version, env.token2)
          ).version),
        (e) => e.feed.case === 'clubId' && e.feed.value === id
      );
    });

    it('answers UNAUTHENTICATED without a token', async (ctx) => {
      if (!features.includes(Feature.WATCH)) ctx.skip();

      const stream = as(null).sync.watchChanges({})[Symbol.asyncIterator]();
      await fails(stream.next(), Code.Unauthenticated);
    });
  });

  describe('tracks', () => {
    const igc = bytesOf('AXXX igc file\r\nB1101355206343N00006198WA0058700558');
    const original = (id: string, content = igc, token = env.token) =>
      as(token).sync.putOriginal({ flightId: id, content, contentType: 'application/x-igc', name: 'a.igc' });

    it('stores each file once and serves it back', async () => {
      const id = newId();
      await fails(original(id), Code.NotFound);

      await put(id, { hasTrack: true }, { hasTrack: 1 });
      await fails(as().sync.getOriginal({ flightId: id }), Code.NotFound);
      await fails(as().sync.getFixes({ flightId: id }), Code.NotFound);

      await original(id);
      const back = await as().sync.getOriginal({ flightId: id });
      expect(back.content).toEqual(igc);
      expect(back).toMatchObject({ contentType: 'application/x-igc', name: 'a.igc' });
      await fails(original(id, bytesOf('other')), Code.AlreadyExists);

      await as().sync.putFixes({ flightId: id, fixes: [fix] });
      expect((await as().sync.getFixes({ flightId: id })).fixes).toMatchObject([fix]);
      await fails(as().sync.putFixes({ flightId: id, fixes: [fix] }), Code.AlreadyExists);
    });

    it('answers INVALID_ARGUMENT for a file over the limit', async (ctx) => {
      if (limits.maxTrackBytes > 20_000_000) ctx.skip();

      const id = newId();
      await put(id, {}, {});
      await fails(original(id, new Uint8Array(limits.maxTrackBytes + 1)), Code.InvalidArgument);
    });

    it('deletes the files with the flight and refuses uploads to it', async () => {
      const id = newId();
      const created = await put(id, { hasTrack: true }, {});
      await original(id);
      await as().sync.putFixes({ flightId: id, fixes: [fix] });
      await del(id, created.version);

      await fails(as().sync.getOriginal({ flightId: id }), Code.NotFound);
      await fails(as().sync.getFixes({ flightId: id }), Code.NotFound);
      await fails(original(id), Code.NotFound);
    });

    it('hides files from other accounts', async (ctx) => {
      if (!env.token2) ctx.skip();

      const id = newId();
      await put(id, {}, {});
      await original(id);
      await fails(as(env.token2).sync.getOriginal({ flightId: id }), Code.NotFound);
    });
  });

  describe('account', () => {
    it('exports every item and the track fixes as an app backup', async () => {
      const [flight, manual, path, route, glider] = [newId(), newId(), newId(), newId(), newId()];
      await put(flight, { hasTrack: true, date: '2024-05-01' }, {});
      await as().sync.putFixes({ flightId: flight, fixes: [fix, { ...fix, time: 2 }] });
      await put(manual, { hasTrack: false, date: '2024-05-02' }, {});
      await put(path, { tracks: { a: 1 } }, {}, undefined, env.token, Collection.CAMERA_PATHS);
      await put(route, { name: 'Alps', points: [] }, {}, undefined, env.token, Collection.ROUTES);
      await put(glider, { name: 'Aspen' }, {}, undefined, env.token, Collection.GLIDERS);

      const chunks = await collect(as().account.exportAccount({}));
      const text = new TextDecoder().decode(
        chunks.reduce((all, c) => Uint8Array.from([...all, ...c.chunk]), new Uint8Array())
      );
      const backup = JSON.parse(text) as Record<string, { id?: string; key?: string; fixes?: unknown[] }[]> &
        Record<string, unknown>;
      expect(backup).toMatchObject({ app: 'updraft', version: 1 });
      expect(typeof backup.exportedAt).toBe('string');
      expect(typeof backup.prefs).toBe('object');
      expect(backup.flights.find((f) => f.id === flight)?.fixes).toMatchObject([
        { t: 1, lat: fix.lat, lon: fix.lon, alt: fix.alt },
        { t: 2 }
      ]);
      expect(backup.manual.find((f) => f.id === manual)).toMatchObject({ hasTrack: false, manual: true });
      expect(backup.cameraPaths.find((c) => c.key === path)).toMatchObject({ tracks: { a: 1 } });
      expect(backup.routes.find((r) => r.id === route)).toMatchObject({ name: 'Alps' });
      expect(backup.gliders.find((g) => g.id === glider)).toMatchObject({ name: 'Aspen' });
      expect(text).not.toContain(env.token);
    });

    it('exports a flight without uploaded fixes as manual', async () => {
      const id = newId();
      await put(id, { hasTrack: true, date: '2024-05-04' }, {});

      const chunks = await collect(as().account.exportAccount({}));
      const text = new TextDecoder().decode(
        chunks.reduce((all, c) => Uint8Array.from([...all, ...c.chunk]), new Uint8Array())
      );
      const backup = JSON.parse(text) as Record<string, { id?: string }[]>;
      expect(backup.flights.find((f) => f.id === id)).toBeUndefined();
      expect(backup.manual.find((f) => f.id === id)).toMatchObject({ hasTrack: false, manual: true });
    });

    it('needs a token to export', async () => {
      await fails(collect(as(null).account.exportAccount({})), Code.Unauthenticated);
    });

    it('refuses a wrong confirmation and ends the session after a delete', async (ctx) => {
      const a = await fresh(ctx);
      await fails(
        as(a.token).account.deleteAccount({ confirmEmail: 'wrong@example.invalid', password: 'contract-pass-1' }),
        Code.InvalidArgument
      );

      for (const password of ['', 'wrong-pass-1']) {
        const e = await fails(
          as(a.token).account.deleteAccount({ confirmEmail: a.email, password }),
          Code.PermissionDenied
        );
        expect(e.findDetails(ErrorInfoSchema)[0]).toMatchObject({ reason: 'WRONG_PASSWORD', domain: 'updraft' });
      }

      await as(a.token).sync.putItem({
        collection: Collection.FLIGHTS,
        id: newId(),
        data: json({}),
        precondition: { kind: { case: 'create', value: true } }
      });
      await as(a.token).account.deleteAccount({ confirmEmail: a.email, password: 'contract-pass-1' });
      await fails(as(a.token).sync.getItem({ collection: Collection.FLIGHTS, id: 'x' }), Code.Unauthenticated);
    });

    it('answers a usage and refuses writes over a limit', async (ctx) => {
      if (!features.includes(Feature.USAGE)) ctx.skip();

      const a = await fresh(ctx);
      try {
        const usage = await as(a.token).account.getUsage({});
        const { storageLimitBytes, flightsLimit } = usage;
        expect(usage.storageBytes).toBeGreaterThanOrEqual(0n);
        if (!storageLimitBytes && !flightsLimit) ctx.skip();

        const pad = 'x'.repeat(Math.min(limits.maxItemBytes - 100, 500_000));
        const ids: string[] = [];
        let refused: ConnectError | null = null;
        for (let i = 0; i < 50 && !refused; i++) {
          ids.push(newId());
          refused = await as(a.token)
            .sync.putItem({
              collection: Collection.FLIGHTS,
              id: ids[i],
              data: json({ pad }),
              precondition: { kind: { case: 'create', value: true } }
            })
            .then(
              () => null,
              (e: unknown) => e as ConnectError
            );
        }

        expect(refused?.code).toBe(Code.ResourceExhausted);
        // Reads still work and nothing is deleted.
        expect((await as(a.token).sync.getItem({ collection: Collection.FLIGHTS, id: ids[0] })).item?.deleted).toBe(
          false
        );
        expect((await as(a.token).account.getUsage({})).storageBytes).toBeGreaterThan(0n);
      } finally {
        await drop(a);
      }
    });
  });

  describe('clubs', () => {
    const feed = async (club: string, cursor = '', token = env.token) => {
      const pages = await collect(as(token).feed.listClubFlights({ clubId: club, cursor }));
      return { items: pages.flatMap((p) => p.flights), cursor: pages[pages.length - 1]?.cursor ?? cursor };
    };

    const summaryOf = (f: { summary: Uint8Array }) => (f.summary.length ? parse(f.summary) : {});

    it('lists the clubs of the pilot', async (ctx) => {
      needClubs(ctx);

      for (const token of [env.token, env.token2]) {
        expect((await as(token).club.listClubs({})).clubs.map((c) => c.id)).toContain(env.club);
      }
    });

    it('answers NOT_FOUND for an unknown club', async (ctx) => {
      needClubs(ctx);

      await fails(feed(`${prefix}-nope`), Code.NotFound);
      await fails(as().feed.getClubFixes({ clubId: `${prefix}-nope`, key: 'k' }), Code.NotFound);
    });

    it('answers CURSOR_EXPIRED for an unknown club feed cursor', async (ctx) => {
      needClubs(ctx);

      for (const cursor of UNKNOWN_CURSORS) await expired(feed(env.club ?? '', cursor));
    });

    it('shows a shared flight to the other member and an unshare as deleted', async (ctx) => {
      needClubs(ctx);

      const club = env.club ?? '';
      const start = (await feed(club)).cursor;
      const id = newId();
      const tag = `${prefix}-tag`;
      const shared = await put(
        id,
        { hasTrack: true, clubs: [club], club: { km: 12, tag } },
        { clubs: 1 },
        undefined,
        env.token2
      );
      await as(env.token2).sync.putFixes({ flightId: id, fixes: [fix] });

      const seen = (await feed(club, start)).items.find((f) => summaryOf(f).tag === tag);
      expect(seen).toMatchObject({ mine: false, deleted: false, hasTrack: true });
      expect(summaryOf(seen!)).toMatchObject({ km: 12 });
      expect(seen?.key).not.toBe(id);

      const own = (await feed(club, start, env.token2)).items.find((f) => f.key === seen?.key);
      expect(own?.mine).toBe(true);
      expect(own?.ownerId).toBe(seen?.ownerId);

      const key = seen?.key ?? '';
      expect((await as().feed.getClubFixes({ clubId: club, key })).fixes).toMatchObject([fix]);
      await fails(as().feed.getClubFixes({ clubId: club, key: `${prefix}-nokey` }), Code.NotFound);

      const mid = (await feed(club)).cursor;
      await put(id, { hasTrack: true, clubs: [], club: { km: 12, tag } }, { clubs: 2 }, shared.version, env.token2);

      expect((await feed(club, mid)).items.find((f) => f.key === key)?.deleted).toBe(true);
      await fails(as().feed.getClubFixes({ clubId: club, key }), Code.NotFound);
    });

    it('shows a deleted flight as deleted', async (ctx) => {
      needClubs(ctx);

      const club = env.club ?? '';
      const start = (await feed(club)).cursor;
      const id = newId();
      const tag = `${prefix}-del`;
      const shared = await put(id, { clubs: [club], club: { tag } }, {}, undefined, env.token2);
      const key = (await feed(club, start)).items.find((f) => summaryOf(f).tag === tag)?.key;
      expect(key).toBeDefined();

      const mid = (await feed(club)).cursor;
      await del(id, shared.version, env.token2);
      expect((await feed(club, mid)).items.find((f) => f.key === key)?.deleted).toBe(true);
    });

    it('never shows the email as the name of a pilot', async (ctx) => {
      needClubs(ctx);

      for (const token of [env.token, env.token2]) {
        const members = (await as(token).club.listMembers({ clubId: env.club ?? '' })).members;
        for (const m of members) expect(m.pilot?.name).not.toContain('@');
      }
    });

    describe('membership', () => {
      /** The club of the options. The first account owns it and the second is a member, it is never created or deleted here. */
      async function club() {
        const id = env.club ?? '';
        const members = (await as().club.listMembers({ clubId: id })).members;
        const owner = members.find((m) => m.role === Role.OWNER)?.pilot?.id ?? '';
        const tag = newId();
        await put(tag, { clubs: [id], club: { tag } }, {}, undefined, env.token2);
        const other = (await feed(id)).items.find((f) => summaryOf(f).tag === tag)?.ownerId ?? '';
        return { id, owner, other };
      }

      it('lists the members and the tags of the club', async (ctx) => {
        needTwo(ctx);

        const { id, owner, other } = await club();
        const members = (await as().club.listMembers({ clubId: id })).members;
        expect(members.map((m) => m.pilot?.id)).toEqual(expect.arrayContaining([owner, other]));
        expect((await as(env.token2).club.listClubs({})).clubs.find((c) => c.id === id)?.role).toBe(Role.MEMBER);
        if (features.includes(Feature.CLUB_TAGS)) {
          const names = (await as(env.token2).club.listClubTags({ clubId: id })).tags.map((t) => t.name);
          expect(names).toEqual([...names].sort());
        }

        await fails(as().club.getInvite({ token: `${prefix}-nope` }), Code.NotFound);
      });

      it('hides the original file unless the owner allows it', async (ctx) => {
        needTwo(ctx);

        const { id } = await club();
        const flight = newId();
        const data = { hasTrack: true, clubs: [id], club: { tag: flight } };
        const shared = await put(flight, data, {}, undefined, env.token2);
        await as(env.token2).sync.putOriginal({
          flightId: flight,
          content: bytesOf('igc'),
          contentType: 'text/plain',
          name: 'a.igc'
        });

        const key = (await feed(id)).items.find((f) => summaryOf(f).tag === flight)?.key ?? '';
        await fails(as().feed.getClubOriginal({ clubId: id, key }), Code.PermissionDenied);

        await put(flight, { ...data, allowOriginal: true }, {}, shared.version, env.token2);
        const file = await as().feed.getClubOriginal({ clubId: id, key });
        expect(new TextDecoder().decode(file.content)).toBe('igc');
      });

      describe('social', () => {
        /** Shares a flight of the second account with the club. Returns its club key. */
        async function share(clubId: string, data: Record<string, unknown> = {}) {
          const id = newId();
          await put(id, { ...data, clubs: [clubId], club: { tag: id } }, {}, undefined, env.token2);
          return (await feed(clubId)).items.find((f) => summaryOf(f).tag === id)?.key ?? '';
        }

        const flight = async (clubId: string, key: string, token = env.token) =>
          (await feed(clubId, '', token)).items.find((f) => f.key === key);

        /** The notifications of an account for one club, newest first. */
        const notes = async (clubId: string, token = env.token, key?: string) => {
          const r = await as(token).social.listNotifications({ pageSize: limits.maxPage });
          const items = r.notifications.filter((x) => x.clubId === clubId && (key === undefined || x.key === key));
          return { items, unread: r.unreadCount };
        };

        it('gives kudos once per pilot and takes them back', async (ctx) => {
          needTwo(ctx, Feature.SOCIAL);

          const { id } = await club();
          const key = await share(id);
          await as().social.addKudos({ clubId: id, key });
          await as().social.addKudos({ clubId: id, key });
          expect(await flight(id, key)).toMatchObject({ kudosCount: 1, kudosGiven: true });
          expect(await flight(id, key, env.token2)).toMatchObject({ kudosCount: 1, kudosGiven: false });

          await as().social.removeKudos({ clubId: id, key });
          await as().social.removeKudos({ clubId: id, key });
          expect(await flight(id, key)).toMatchObject({ kudosCount: 0, kudosGiven: false });
        });

        it('lets the author edit a comment and an admin delete any comment', async (ctx) => {
          needTwo(ctx, Feature.SOCIAL);

          const { id, owner, other } = await club();
          const key = await share(id);
          const mine = (await as().social.addComment({ clubId: id, key, text: '  first  ' })).comment;
          expect(mine).toMatchObject({ text: 'first', author: { id: owner } });
          expect(mine?.updateTime).toBeUndefined();

          const theirs = (await as(env.token2).social.addComment({ clubId: id, key, text: 'second' })).comment;
          expect(theirs?.author?.id).toBe(other);
          await fails(
            as(env.token2).social.editComment({ clubId: id, commentId: mine?.id ?? '', text: 'nope' }),
            Code.PermissionDenied
          );

          const edited = (await as().social.editComment({ clubId: id, commentId: mine?.id ?? '', text: 'changed' }))
            .comment;
          expect(edited?.text).toBe('changed');
          expect(edited?.updateTime).toBeDefined();

          const listed = (await as().social.listComments({ clubId: id, key })).comments;
          expect(listed.map((c) => c.text)).toEqual(['second', 'changed']);
          expect((await flight(id, key))?.commentCount).toBe(2);

          await as().social.deleteComment({ clubId: id, commentId: theirs?.id ?? '' });
          expect((await as(env.token2).social.listComments({ clubId: id, key })).comments).toHaveLength(1);
        });

        it('gives kudos to a comment once per pilot, never to an own comment', async (ctx) => {
          needTwo(ctx, Feature.SOCIAL);

          const { id } = await club();
          const key = await share(id);
          const c = (await as(env.token2).social.addComment({ clubId: id, key, text: 'kudos me' })).comment;
          const commentId = c?.id ?? '';
          const version = (await flight(id, key))?.version;
          expect(c).toMatchObject({ kudosCount: 0, kudosGiven: false });

          await fails(as(env.token2).social.addCommentKudos({ clubId: id, commentId }), Code.FailedPrecondition);
          await as().social.addCommentKudos({ clubId: id, commentId });
          await as().social.addCommentKudos({ clubId: id, commentId });
          const listed = async (token = env.token) =>
            (await as(token).social.listComments({ clubId: id, key })).comments.find((x) => x.id === commentId);
          expect(await listed()).toMatchObject({ kudosCount: 1, kudosGiven: true });
          expect(await listed(env.token2)).toMatchObject({ kudosCount: 1, kudosGiven: false });
          expect((await flight(id, key))?.version).toBe(version);

          await as().social.removeCommentKudos({ clubId: id, commentId });
          await as().social.removeCommentKudos({ clubId: id, commentId });
          expect(await listed()).toMatchObject({ kudosCount: 0, kudosGiven: false });
        });

        it('pages comments newest first', async (ctx) => {
          needTwo(ctx, Feature.SOCIAL);

          const { id } = await club();
          const key = await share(id);
          for (const text of ['one', 'two', 'three']) await as().social.addComment({ clubId: id, key, text });

          const first = await as().social.listComments({ clubId: id, key, pageSize: 2 });
          expect(first.comments.map((c) => c.text)).toEqual(['three', 'two']);
          expect(first.nextPageToken).not.toBe('');

          const rest = await as().social.listComments({ clubId: id, key, pageSize: 2, pageToken: first.nextPageToken });
          expect(rest.comments.map((c) => c.text)).toEqual(['one']);
          expect(rest.nextPageToken).toBe('');
        });

        it('rejects empty and too long comments', async (ctx) => {
          needTwo(ctx, Feature.SOCIAL);

          const { id } = await club();
          const key = await share(id);
          for (const text of ['', '   ', 'x'.repeat(2001)]) {
            await fails(as().social.addComment({ clubId: id, key, text }), Code.InvalidArgument);
          }

          expect((await as().social.addComment({ clubId: id, key, text: 'x'.repeat(2000) })).comment).toBeDefined();
        });

        it('answers NOT_FOUND to a pilot outside the club', async (ctx) => {
          needTwo(ctx, Feature.SOCIAL);
          const outsider = await fresh(ctx);

          try {
            const { id } = await club();
            const key = await share(id);
            await fails(as(outsider.token).social.addKudos({ clubId: id, key }), Code.NotFound);
            await fails(as(outsider.token).social.listComments({ clubId: id, key }), Code.NotFound);
            await fails(as(outsider.token).social.addComment({ clubId: id, key, text: 'hi' }), Code.NotFound);
          } finally {
            await drop(outsider);
          }
        });

        it('notifies the other members, never the actor', async (ctx) => {
          needTwo(ctx, Feature.NOTIFICATIONS);

          const { id, other } = await club();
          const key = await share(id);
          const shared = await eventually(async () => {
            const n = (await notes(id, env.token, key)).items.find((x) => x.kind === NotificationKind.FLIGHT_SHARED);
            expect(n).toBeDefined();
            return n!;
          }, 30_000);
          expect(shared).toMatchObject({ key, actor: { id: other }, read: false, hasTrack: false });

          expect((await notes(id, env.token2, key)).items).toEqual([]);

          await as().social.addComment({ clubId: id, key, text: 'nice' });
          await as().social.addKudos({ clubId: id, key });
          const got = await eventually(async () => {
            const kinds = (await notes(id, env.token2, key)).items.map((x) => x.kind);
            expect(kinds).toContain(NotificationKind.COMMENT);
            expect(kinds).toContain(NotificationKind.KUDOS);
            return kinds;
          }, 30_000);
          expect(got.filter((k) => k === NotificationKind.COMMENT)).toHaveLength(1);
          expect((await notes(id, env.token, key)).items.map((x) => x.kind)).toEqual([NotificationKind.FLIGHT_SHARED]);

          const before = await notes(id, env.token2, key);
          await as(env.token2).social.markNotificationsRead({ notificationId: before.items[0].id });
          const after = await notes(id, env.token2, key);
          expect(after.unread).toBeLessThanOrEqual(before.unread - before.items.length);
          expect(after.items.every((x) => x.read)).toBe(true);
        });

        it('flags a notice whose flight has a track', async (ctx) => {
          needTwo(ctx, Feature.NOTIFICATIONS);

          const { id } = await club();
          const key = await share(id, { hasTrack: true });
          await eventually(async () => {
            expect((await notes(id, env.token, key)).items[0]).toMatchObject({ hasTrack: true });
          }, 30_000);
        });

        it('sends a mention instead of a comment notice and drops ids outside the club', async (ctx) => {
          needTwo(ctx, Feature.NOTIFICATIONS);

          const { id, other } = await club();
          const key = await share(id);
          const c = (
            await as().social.addComment({
              clubId: id,
              key,
              text: '@Other look',
              mentionIds: [other, `${prefix}-nobody`]
            })
          ).comment;
          expect(c?.mentionIds).toEqual([other]);

          const kinds = await eventually(async () => {
            const k = (await notes(id, env.token2, key)).items.map((x) => x.kind);
            expect(k).toContain(NotificationKind.MENTION);
            return k;
          }, 30_000);
          expect(kinds).not.toContain(NotificationKind.COMMENT);
        });

        it('notifies the comment author of a kudos on the comment', async (ctx) => {
          needTwo(ctx, Feature.NOTIFICATIONS);
          if (!features.includes(Feature.SOCIAL)) ctx.skip();

          const { id, other } = await club();
          const key = await share(id);
          const commentId = (await as().social.addComment({ clubId: id, key, text: 'mine' })).comment?.id ?? '';
          await as(env.token2).social.addCommentKudos({ clubId: id, commentId });

          const got = await eventually(async () => {
            const n = (await notes(id, env.token, key)).items.find((x) => x.kind === NotificationKind.KUDOS);
            expect(n).toBeDefined();
            return n!;
          }, 30_000);
          expect(got).toMatchObject({ key, commentId, actor: { id: other } });
        });

        it('keeps notification settings per kind and offered channel', async (ctx) => {
          needTwo(ctx, Feature.NOTIFICATIONS);

          const got = await as().social.getNotificationSettings({});
          expect(pushKey !== '').toBe(got.channels.includes(NotificationChannel.PUSH));
          const missing = [NotificationChannel.PUSH, NotificationChannel.EMAIL].find((c) => !got.channels.includes(c));
          if (missing !== undefined) {
            await fails(
              as().social.updateNotificationSettings({
                settings: [{ kind: NotificationKind.COMMENT, channel: missing, enabled: false }]
              }),
              Code.InvalidArgument
            );
          }

          const channel = got.channels[0];
          if (channel === undefined) return;

          await fails(
            as().social.updateNotificationSettings({
              settings: [{ kind: NotificationKind.KUDOS, channel, enabled: false }]
            }),
            Code.InvalidArgument
          );

          const was = got.settings.find((x) => x.kind === NotificationKind.COMMENT && x.channel === channel)?.enabled;
          await as().social.updateNotificationSettings({
            settings: [{ kind: NotificationKind.COMMENT, channel, enabled: !was }]
          });
          const now = await as().social.getNotificationSettings({});
          expect(now.settings.find((x) => x.kind === NotificationKind.COMMENT && x.channel === channel)?.enabled).toBe(
            !was
          );
          await as().social.updateNotificationSettings({
            settings: [{ kind: NotificationKind.COMMENT, channel, enabled: !!was }]
          });
        });
      });

      describe('glider design', () => {
        const design = (extra: object = {}) =>
          json({
            schemaVersion: 1,
            kind: 'paraglider',
            shape: { span: 1, chord: 1, arch: 0.5 },
            colors: { main: '#e63946', accent: '#f1faee', detail: '#1d3557' },
            layers: [],
            ...extra
          });

        const text = {
          type: 'text',
          text: 'GO',
          font: 'sans',
          surface: 'top',
          u: 0.5,
          v: 0.5,
          scale: 1,
          rotation: 0,
          color: '#ffffff',
          mirror: false
        };

        /** Both accounts start without a design. The suite leaves none behind. */
        async function clear(token: string) {
          const mine = await as(token)
            .glider.getMyDesign({})
            .catch(() => null);
          if (mine?.design) await as(token).glider.deleteMyDesign({ expectedRevision: mine.design.revision });
        }

        afterAll(async () => {
          if (!features.includes(Feature.GLIDER_DESIGN) || !env.token2) return;
          for (const token of [env.token, env.token2]) await clear(token);
        });

        it('stores, reads, replaces and deletes the design of the pilot', async (ctx) => {
          needTwo(ctx, Feature.GLIDER_DESIGN);

          await clear(env.token);
          await fails(as().glider.getMyDesign({}), Code.NotFound);
          const first = await as().glider.putMyDesign({ data: design(), expectedRevision: 0n });
          expect(first.design?.revision).toBeGreaterThanOrEqual(1n);
          const read = await as().glider.getMyDesign({});
          expect(parse(read.design?.data ?? new Uint8Array()).kind).toBe('paraglider');
          const second = await as().glider.putMyDesign({
            data: design({ kind: 'hang' }),
            expectedRevision: first.design?.revision
          });
          expect(second.design?.revision).toBeGreaterThan(first.design?.revision ?? 0n);
          await as().glider.deleteMyDesign({ expectedRevision: second.design?.revision });
          await fails(as().glider.getMyDesign({}), Code.NotFound);
        });

        it('refuses a stale revision with REVISION_CONFLICT', async (ctx) => {
          needTwo(ctx, Feature.GLIDER_DESIGN);

          await clear(env.token);
          const first = await as().glider.putMyDesign({ data: design(), expectedRevision: 0n });
          const e = await fails(
            as().glider.putMyDesign({ data: design(), expectedRevision: 0n }),
            Code.FailedPrecondition
          );
          expect(e.findDetails(ErrorInfoSchema)[0]?.reason).toBe('REVISION_CONFLICT');
          await fails(
            as().glider.deleteMyDesign({ expectedRevision: (first.design?.revision ?? 0n) + 1n }),
            Code.FailedPrecondition
          );
        });

        it('answers INVALID_ARGUMENT for a bad design', async (ctx) => {
          needTwo(ctx, Feature.GLIDER_DESIGN);

          await clear(env.token);
          const bad = [
            bytesOf('not json'),
            design({ kind: 'kite' }),
            design({ shape: { span: 2.5, chord: 1, arch: 0.5 } }),
            design({ colors: { main: 'red', accent: '#ffffff', detail: '#000000' } }),
            design({ layers: [{ ...text, text: 'x'.repeat(17) }] }),
            design({ layers: Array<object>(5).fill(text) }),
            design({ layers: [{ ...text, text: '<script>' }] }),
            design({ layers: [{ ...text, scaleY: 7 }] }),
            design({ layers: Array<object>(25).fill({ ...text, type: 'decal', id: 'star' }) }),
            bytesOf(JSON.stringify({ schemaVersion: 1, pad: 'x'.repeat(5000) }))
          ];

          for (const data of bad) {
            await fails(as().glider.putMyDesign({ data, expectedRevision: 0n }), Code.InvalidArgument);
          }

          await fails(as().glider.getMyDesign({}), Code.NotFound);
        });

        it('stores a wide shape and a stretched layer', async (ctx) => {
          needTwo(ctx, Feature.GLIDER_DESIGN);

          await clear(env.token);
          const shape = { span: 2, chord: 0.5, arch: 2 };
          const r = await as().glider.putMyDesign({
            data: design({ shape, layers: [{ ...text, scale: 6, scaleY: 0.02 }] }),
            expectedRevision: 0n
          });
          const stored = parse(r.design?.data ?? new Uint8Array());
          expect(stored.shape).toEqual(shape);
          expect((stored.layers as object[])[0]).toMatchObject({ scale: 6, scaleY: 0.02 });
        });

        it('drops a layer of an unknown type and keeps the rest', async (ctx) => {
          needTwo(ctx, Feature.GLIDER_DESIGN);

          await clear(env.token);
          const r = await as().glider.putMyDesign({
            data: design({ schemaVersion: 2, layers: [{ type: 'gradient' }, text] }),
            expectedRevision: 0n
          });
          const layers = parse(r.design?.data ?? new Uint8Array()).layers as { type: string }[];
          expect(layers.map((l) => l.type)).toEqual(['text']);
        });

        it('shows the design of a pilot to a member of a shared club', async (ctx) => {
          needTwo(ctx, Feature.GLIDER_DESIGN);

          const { owner, other } = await club();
          await clear(env.token);
          await clear(env.token2!);
          const mine = await as().glider.putMyDesign({ data: design(), expectedRevision: 0n });
          await as(env.token2).glider.putMyDesign({ data: design({ kind: 'hang' }), expectedRevision: 0n });

          const seen = await as(env.token2).glider.getPilotDesigns({ owners: [owner, other, `${prefix}-nobody`] });
          expect(seen.designs.map((d) => d.ownerId).sort()).toEqual([owner, other].sort());
          expect(seen.designs.find((d) => d.ownerId === owner)?.design?.revision).toBe(mine.design?.revision);
          await fails(as().glider.getPilotDesigns({ owners: [] }), Code.InvalidArgument);
          await fails(
            as().glider.getPilotDesigns({ owners: Array.from({ length: 101 }, (_, i) => `${prefix}-${i}`) }),
            Code.InvalidArgument
          );
        });

        it('needs a token', async (ctx) => {
          needTwo(ctx, Feature.GLIDER_DESIGN);

          await fails(as(null).glider.getMyDesign({}), Code.Unauthenticated);
          await fails(as(null).glider.getPilotDesigns({ owners: ['x'] }), Code.Unauthenticated);
        });
      });

      // A short, sparse track the solver finishes fast.
      const track = (lat: number) =>
        straight(
          { t: Date.UTC(2026, 6, 15, 10), lat, lon: 11.1, alt: 1500 },
          { headingDeg: 90, speed: 10, climb: 0, duration: 1800, dt: 60 }
        );

      /** Shares a flight with a track with the club. Returns its club key, its fixes and the stored item. */
      async function shareTrack(clubId: string, token: string, o: { lat?: number; date?: string; fixes?: Fix[] } = {}) {
        const flight = newId();
        const fixes = o.fixes ?? track(o.lat ?? 47.5);
        const data = {
          date: o.date ?? '2026-07-15',
          pilot: 'Contract',
          site: 'Contract Hill',
          glider: 'Contract Wing',
          sourceName: 'a.igc',
          hasTrack: true,
          clubs: [clubId],
          club: { tag: flight }
        };
        const item = await put(flight, data, {}, undefined, token);
        await as(token).sync.putFixes({
          flightId: flight,
          fixes: fixes.map((f) => ({ time: f.t, lat: f.lat, lon: f.lon, alt: f.alt }))
        });
        const key = (await feed(clubId, '', token)).items.find((f) => summaryOf(f).tag === flight)?.key ?? '';
        return { key, fixes, flight, data, version: item.version };
      }

      // The suite cannot make a club read-only or fill it up, so it does not check CLUB_READ_ONLY and the cap.
      describe('club tasks', () => {
        const SLOW = 120_000;
        const DAY = 86_400_000;
        const clubId = env.club ?? '';
        const made: string[] = [];
        const need = (ctx: TestContext) => needTwo(ctx, Feature.CLUB_TASKS);
        const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
        // Every test has days of its own, long ago and picked at random, so no other flight is scored in them.
        let day = Date.UTC(1975, 0, 1) + Math.floor(Math.random() * 300) * 20 * DAY;
        const ownDays = () => (day += 20 * DAY);
        // Tasks far ahead are listed before the ones of other runs.
        const ahead = Date.UTC(9000, 0, 1) + Math.floor(Math.random() * 300_000) * DAY;

        const A = { lat: 47.5, lon: 11.1 };
        const east = (m: number, more: object = {}) => ({ ...destination(A, 90, m), ...more });
        const taskData = (points: object[] = [east(0), east(10_000)], more: object = {}) =>
          json({ points, task: { sss: null, goal: { type: 'cylinder', deadline: null } }, speed: 30, ...more });

        /** Flies east at 10 m/s from the first point of the task, from 10:00 UTC of `t`. */
        const eastward = (t: number, seconds: number, start = A) =>
          straight(
            { t: t + 10 * 3_600_000, ...start, alt: 1500 },
            { headingDeg: 90, speed: 10, climb: 0, duration: seconds, dt: 30 }
          );

        /** Shares a flight of `seconds` on the day `t`. 1800 s reach the goal of the plain task, 600 s do not. */
        const fly = (token: string, t: number, seconds: number, start = A) =>
          shareTrack(clubId, token, { date: dayOf(t), fixes: eastward(t, seconds, start) });

        type Over = Partial<{ id: string; name: string; data: Uint8Array; firstDay: string; lastDay: string }>;

        async function create(over: Over = {}, token = env.token) {
          const req = {
            clubId,
            id: crypto.randomUUID(),
            name: `${prefix} task`,
            data: taskData(),
            firstDay: dayOf(ahead),
            lastDay: dayOf(ahead + 6 * DAY),
            ...over
          };
          made.push(req.id);
          return (await as(token).clubTasks.createClubTask(req)).task!;
        }

        const list = (token = env.token, pageToken = '', pageSize = 0) =>
          as(token).clubTasks.listClubTasks({ clubId, pageToken, pageSize });

        /** Pages through the list until every id is found or the list ends. */
        async function find(ids: string[], token = env.token, pageSize = 0) {
          const found: ClubTask[] = [];
          let pageToken = '';
          do {
            const page = await list(token, pageToken, pageSize);
            if (pageSize) expect(page.tasks.length).toBeLessThanOrEqual(pageSize);
            found.push(...page.tasks.filter((t) => ids.includes(t.id)));
            pageToken = page.nextPageToken;
          } while (pageToken && found.length < ids.length);

          return found;
        }

        const remove = (id: string, token = env.token, at = clubId) =>
          as(token).clubTasks.deleteClubTask({ clubId: at, id });
        const results = (id: string, token = env.token) => as(token).clubTasks.getClubTaskResults({ clubId, id });

        /** Waits until the entries are the flights of `keys`, in this order. */
        const ranked = (id: string, keys: string[], token = env.token) =>
          eventually(async () => {
            const r = await results(id, token);
            expect(r.entries.map((e) => e.key)).toEqual(keys);
            return r;
          });

        /** The entry holds what the analysis package makes of the flight. */
        function expectScore(entry: ClubTaskEntry, data: Uint8Array, flown: { fixes: Fix[]; data: { date: string } }) {
          const want = scoreClubTaskFlight(parse(data), { fixes: flown.fixes, date: flown.data.date })!;
          expect(entry.inGoal).toBe(want.inGoal);
          expect(entry.distanceKm).toBeCloseTo(want.distanceKm, 1);
          if (want.timeMs === null) expect(entry.timeMs).toBeUndefined();
          else expect(Math.abs(Number(entry.timeMs) - want.timeMs)).toBeLessThan(2000);
        }

        afterAll(async () => {
          for (const id of made) await remove(id).catch(() => {});
        });

        it('lists a task of the owner to every member', async (ctx) => {
          need(ctx);

          const data = bytesOf('{ "points": [],\n  "later": {"a": 1.50} }');
          const task = await create({ name: `${prefix} <b>week</b>`, data });
          expect(task).toMatchObject({
            name: `${prefix} <b>week</b>`,
            firstDay: dayOf(ahead),
            lastDay: dayOf(ahead + 6 * DAY)
          });
          expect(task.createTime).toBeDefined();

          const [seen] = await find([task.id], env.token2);
          expect(seen).toMatchObject({ name: task.name, firstDay: task.firstDay, lastDay: task.lastDay });
          expect(Array.from(seen.data)).toEqual(Array.from(data));
        });

        it('lists the latest first day first, in pages', async (ctx) => {
          need(ctx);

          const ids: string[] = [];
          // Created out of order, so a server that lists by the time of creation fails.
          for (const n of [20, 40, 30]) {
            ids.push((await create({ firstDay: dayOf(ahead + n * DAY), lastDay: dayOf(ahead + n * DAY) })).id);
          }

          const latestFirst = [ids[1], ids[2], ids[0]];

          expect((await find(ids)).map((t) => t.id)).toEqual(latestFirst);
          expect((await find(ids, env.token2, 1)).map((t) => t.id)).toEqual(latestFirst);
          expect((await list(env.token, '', 1)).nextPageToken).not.toBe('');
          await fails(list(env.token, `${prefix}-nope`), Code.InvalidArgument);
        });

        it('skips nothing when tasks come and go between the pages', async (ctx) => {
          need(ctx);

          const on = (n: number) => {
            const d = dayOf(ahead + n * DAY);
            return create({ firstDay: d, lastDay: d });
          };

          const ids = [(await on(50)).id, (await on(60)).id, (await on(70)).id];

          let page = await list(env.token, '', 1);
          // Leftovers of an earlier run may come first.
          while (page.tasks[0]?.id !== ids[2] && page.nextPageToken) {
            page = await list(env.token, page.nextPageToken, 1);
          }

          expect(page.tasks.map((t) => t.id)).toEqual([ids[2]]);

          // A server that pages by position repeats a task after the add and skips one after the delete.
          const added = (await on(80)).id;
          const second = await list(env.token, page.nextPageToken, 1);
          expect(second.tasks.map((t) => t.id)).toEqual([ids[1]]);
          await remove(added);
          await remove(ids[2]);
          await remove(ids[1]);
          const third = await list(env.token, second.nextPageToken, 1);
          expect(third.tasks.map((t) => t.id)).toEqual([ids[0]]);
        });

        it('changes nothing on a repeat and refuses other content with a used id', async (ctx) => {
          need(ctx);

          const first = await create();
          const again = await create({ id: first.id });
          expect(again.createTime).toEqual(first.createTime);

          for (const over of [
            { name: 'other' },
            { data: taskData([]) },
            { firstDay: dayOf(ahead + DAY) },
            { lastDay: dayOf(ahead + 5 * DAY) }
          ]) {
            await fails(create({ id: first.id, ...over }), Code.AlreadyExists);
          }

          expect((await find([first.id, `${prefix}-none`])).map((t) => t.name)).toEqual([first.name]);
          await remove(first.id);
          expect((await create({ id: first.id, name: `${prefix} anew` })).name).toBe(`${prefix} anew`);
        });

        it('answers INVALID_ARGUMENT for a bad id, name, data or days', async (ctx) => {
          need(ctx);

          /** A JSON object of exactly `size` bytes. */
          const sized = (size: number) => {
            const base = taskData([], { pad: '' }).length;
            return taskData([], { pad: 'x'.repeat(size - base) });
          };

          expect((await create({ name: 'x'.repeat(100), data: sized(65_536) })).name).toHaveLength(100);
          // Code points count, not UTF-16 units or bytes.
          expect((await create({ name: '\u{1FA82}'.repeat(100) })).name).toBe('\u{1FA82}'.repeat(100));
          // Both days count: one day, and 31 days at most.
          await create({ lastDay: dayOf(ahead) });
          await create({ lastDay: dayOf(ahead + 30 * DAY) });

          for (const over of [
            { id: `${prefix}-no-uuid` },
            { name: '' },
            { name: 'x'.repeat(101) },
            { name: '\u{1FA82}'.repeat(101) },
            { data: sized(65_537) },
            { data: bytesOf('not json') },
            { data: bytesOf('[]') },
            { data: bytesOf('null') },
            { firstDay: '' },
            { lastDay: '' },
            { firstDay: '9000-1-1' },
            { firstDay: '9001-02-29', lastDay: '9001-03-01' },
            { firstDay: '9001-02-27', lastDay: '9001-02-29' },
            { lastDay: dayOf(ahead - DAY) },
            { lastDay: dayOf(ahead + 31 * DAY) }
          ]) {
            await fails(create(over), Code.InvalidArgument);
          }
        });

        it('lets a member read, and only admins create and delete', async (ctx) => {
          need(ctx);

          const task = await create();
          await fails(create({}, env.token2), Code.PermissionDenied);
          await fails(remove(task.id, env.token2), Code.PermissionDenied);
          expect((await results(task.id, env.token2)).entries).toEqual([]);

          await remove(task.id);
          await remove(task.id);
          expect(await find([task.id])).toEqual([]);
          await fails(results(task.id), Code.NotFound);
          await fails(results(crypto.randomUUID()), Code.NotFound);
        });

        it('answers NOT_FOUND to a pilot outside the club', async (ctx) => {
          need(ctx);

          const { id } = await create();
          const nope = `${prefix}-nope`;
          const req = { clubId: nope, id, name: 'a', data: taskData() };
          await fails(as().clubTasks.listClubTasks({ clubId: nope }), Code.NotFound);
          await fails(
            as().clubTasks.createClubTask({ ...req, firstDay: dayOf(ahead), lastDay: dayOf(ahead) }),
            Code.NotFound
          );
          await fails(remove(id, env.token, nope), Code.NotFound);
          await fails(as().clubTasks.getClubTaskResults({ clubId: nope, id }), Code.NotFound);

          const outsider = await fresh(ctx);
          try {
            await fails(list(outsider.token), Code.NotFound);
            await fails(create({}, outsider.token), Code.NotFound);
            await fails(remove(id, outsider.token), Code.NotFound);
            await fails(results(id, outsider.token), Code.NotFound);
          } finally {
            await drop(outsider);
          }
        });

        it(
          'ranks the best flight of each pilot flown from the first to the last day',
          async (ctx) => {
            need(ctx);

            const { owner, other } = await club();
            const first = ownDays();
            const last = first + 2 * DAY;
            const data = taskData();
            // Both would win, but were flown outside the days.
            await fly(env.token2!, first - DAY, 1800);
            await fly(env.token2!, last + DAY, 1800);
            const short = await fly(env.token2!, first, 600);
            await fly(env.token2!, first, 300);
            const spare = await fly(env.token, first, 450);
            const goal = await fly(env.token, last, 1800);
            const task = await create({ data, firstDay: dayOf(first), lastDay: dayOf(last) });

            const r = await ranked(task.id, [goal.key, short.key]);
            expect(r.analysisVersion).not.toBe('');
            expect(r.entries.map((e) => [e.rank, e.pilot?.id])).toEqual([
              [1, owner],
              [2, other]
            ]);
            expect(r.entries[0].pilot?.name).not.toContain('@');
            expectScore(r.entries[0], data, goal);
            expectScore(r.entries[1], data, short);
            await ranked(task.id, [goal.key, short.key], env.token2);

            // A flight that leaves the club leaves the results, the next best one of the pilot counts.
            await put(goal.flight, { ...goal.data, clubs: [] }, {}, goal.version);
            await ranked(task.id, [short.key, spare.key]);
          },
          SLOW
        );

        it(
          'shares a rank for equal results and puts the faster pilot in goal first',
          async (ctx) => {
            need(ctx);

            const { owner, other } = await club();
            const t = ownDays();
            const mine = await fly(env.token, t, 600);
            const theirs = await fly(env.token2!, t, 600);
            const equal = await create({ firstDay: dayOf(t), lastDay: dayOf(t) });
            const byPilot = owner < other ? [mine.key, theirs.key] : [theirs.key, mine.key];
            expect((await ranked(equal.id, byPilot)).entries.map((e) => e.rank)).toEqual([1, 1]);

            const later = ownDays();
            const slow = await shareTrack(clubId, env.token, {
              date: dayOf(later),
              fixes: straight(
                { t: later, ...A, alt: 1500 },
                { headingDeg: 90, speed: 8, climb: 0, duration: 1800, dt: 30 }
              )
            });
            const fast = await fly(env.token2!, later, 1800);
            const race = await create({ firstDay: dayOf(later), lastDay: dayOf(later) });
            expect((await ranked(race.id, [fast.key, slow.key])).entries.map((e) => e.rank)).toEqual([1, 2]);
          },
          SLOW
        );

        it(
          'counts the time from the gate and to the end of speed section',
          async (ctx) => {
            need(ctx);

            const t = ownDays();
            // The recorder runs 10 minutes before the gate and takeoff, far more than the tolerance.
            const east1800 = eastward(t, 1800);
            const waiting = Array.from({ length: 20 }, (_, i) => ({
              ...east1800[0],
              t: east1800[0].t - (20 - i) * 30_000
            }));
            const flown = await shareTrack(clubId, env.token, { date: dayOf(t), fixes: [...waiting, ...east1800] });
            const days = { firstDay: dayOf(t), lastDay: dayOf(t) };
            const gate = taskData([east(0, { type: 'sss', radius: 1000 }), east(10_000)], {
              task: {
                sss: { type: 'race', direction: 'exit', gates: ['10:00:00'] },
                goal: { type: 'cylinder', deadline: null }
              }
            });
            const ess = taskData([east(0), east(5000, { type: 'ess' }), east(10_000)]);

            for (const data of [gate, ess]) {
              const task = await create({ data, ...days });
              expectScore((await ranked(task.id, [flown.key])).entries[0], data, flown);
            }

            // Recorder on before midnight UTC, the gate right after it. A gate on the day of the first fix is 24 h early.
            const night = ownDays();
            const over = await shareTrack(clubId, env.token, {
              date: dayOf(night),
              fixes: straight(
                { t: night + DAY - 300_000, ...A, alt: 1500 },
                { headingDeg: 90, speed: 10, climb: 0, duration: 1800, dt: 30 }
              )
            });
            const atMidnight = taskData([east(0, { type: 'sss', radius: 4000 }), east(10_000)], {
              task: {
                sss: { type: 'race', direction: 'exit', gates: ['00:00:00'] },
                goal: { type: 'cylinder', deadline: null }
              }
            });
            const task = await create({ data: atMidnight, firstDay: dayOf(night), lastDay: dayOf(night) });
            expectScore((await ranked(task.id, [over.key])).entries[0], atMidnight, over);
          },
          SLOW
        );

        it(
          'leaves out who did not start, and scores nobody for data it cannot read',
          async (ctx) => {
            need(ctx);

            const t = ownDays();
            const days = { firstDay: dayOf(t), lastDay: dayOf(t) };
            // Flown far from the task.
            await fly(env.token2!, t, 600, { lat: 45, lon: 7 });
            // Says the day of the task and was flown two days later.
            await shareTrack(clubId, env.token2!, { date: dayOf(t), fixes: eastward(t + 2 * DAY, 1800) });
            const flown = await fly(env.token, t, 1800);
            const task = await create(days);
            await ranked(task.id, [flown.key]);

            const goal = { type: 'cylinder', deadline: null };
            const nobody = [
              // The gate opens after the flight.
              taskData([east(0, { type: 'sss', radius: 1000 }), east(10_000)], {
                task: { sss: { type: 'race', direction: 'exit', gates: ['20:00:00'] }, goal }
              }),
              // The deadline passed before takeoff.
              taskData(undefined, { task: { sss: null, goal: { type: 'cylinder', deadline: '08:00:00' } } }),
              // The deadline passes right after takeoff.
              taskData(undefined, { task: { sss: null, goal: { type: 'cylinder', deadline: '10:00:20' } } }),
              taskData([east(0)]),
              taskData([east(0), { lat: 99, lon: 0 }]),
              json({ points: 'x' })
            ];

            for (const data of nobody) {
              expect((await results((await create({ data, ...days })).id)).entries).toEqual([]);
            }
          },
          SLOW
        );

        it(
          'leaves out a pilot the caller may not see and ranks the others',
          async (ctx) => {
            need(ctx);

            const member = await membership(ctx);
            const t = ownDays();
            const mine = await fly(env.token, t, 1800);
            const theirs = await fly(env.token2!, t, 600);
            const task = await create({ firstDay: dayOf(t), lastDay: dayOf(t) });
            // Scored while visible, so a server that stores the visibility with the score fails.
            await ranked(task.id, [mine.key, theirs.key], env.token2);
            await member.set(MemberVisibility.ADMINS);

            try {
              const seen = await ranked(task.id, [theirs.key], env.token2);
              expect(seen.entries[0].rank).toBe(1);
              expect((await ranked(task.id, [mine.key, theirs.key])).entries.map((e) => e.rank)).toEqual([1, 2]);
            } finally {
              await member.restore();
            }
          },
          SLOW
        );
      });

      describe('league', () => {
        const SLOW = 120_000;

        it(
          'ranks a shared flight with the score of the analysis package',
          async (ctx) => {
            needTwo(ctx, Feature.LEAGUE);

            const { id, other } = await club();
            const { key, fixes } = await shareTrack(id, env.token2!);
            const rules = BUILTIN_LEAGUES.find((l) => l.id === 'XContest')!.rules;
            const points = solveFlight(fixes, 'XContest', rules)?.points ?? 0;

            const board = await eventually(async () => {
              const r = await as().league.getLeaderboard({ clubId: id, league: 'XContest', season: 2026 });
              expect(r.entries.some((e) => e.keys.includes(key))).toBe(true);
              return r;
            });
            // The club has flights of other runs, so the entry is found by its flight.
            const entry = board.entries.find((e) => e.keys.includes(key));
            expect(entry).toMatchObject({ pilot: { id: other } });
            expect(entry?.points).toBeGreaterThanOrEqual(points - 0.1);
            expect(board.analysisVersion).not.toBe('');

            const other2025 = await as().league.getLeaderboard({ clubId: id, league: 'XContest', season: 2025 });
            expect(other2025.entries.some((e) => e.keys.includes(key))).toBe(false);
            await fails(as().league.getLeaderboard({ clubId: id, league: 'nope', season: 2026 }), Code.InvalidArgument);
            await fails(
              as().league.getLeaderboard({ clubId: `${prefix}-nope`, league: 'XContest', season: 2026 }),
              Code.NotFound
            );
          },
          SLOW
        );

        it(
          'groups flights of one day and site into a fly day',
          async (ctx) => {
            needTwo(ctx, Feature.FLY_DAYS);

            const { id } = await club();
            const a = await shareTrack(id, env.token);
            const b = await shareTrack(id, env.token2!, { lat: 47.505 });
            const c = await shareTrack(id, env.token2!, { date: '2026-07-16' });

            // The club has flights of other runs, so the days are found by the flights.
            const days = await eventually(async () => {
              const r = await as().feed.listFlyDays({ clubId: id });
              const keys = r.flyDays.flatMap((d) => d.keys);
              expect([a.key, b.key, c.key].every((k) => keys.includes(k))).toBe(true);
              return r.flyDays;
            });
            const first = days.find((d) => d.keys.includes(a.key));
            const second = days.find((d) => d.keys.includes(c.key));
            expect(first?.keys).toContain(b.key);
            expect(first?.keys).not.toContain(c.key);
            expect(first?.date).toBe('2026-07-15');
            expect(first?.site).toBe('Contract Hill');
            expect(first?.pilotCount).toBeGreaterThanOrEqual(2);
            expect(second?.date).toBe('2026-07-16');
          },
          SLOW
        );

        it(
          'lists the badges a member reached',
          async (ctx) => {
            needTwo(ctx, Feature.BADGES);

            const { id, other } = await club();
            await shareTrack(id, env.token2!);

            const badges = await eventually(async () => {
              const r = await as().league.listPilotBadges({ clubId: id, userId: other });
              expect(r.badges.find((x) => x.id === 'sites')).toBeDefined();
              return r;
            });
            expect(badges.badges.find((x) => x.id === 'sites')).toMatchObject({ tier: 'bronze', value: 1 });
            expect(badges.analysisVersion).not.toBe('');
            await fails(as().league.listPilotBadges({ clubId: id, userId: `${prefix}-nobody` }), Code.NotFound);
          },
          SLOW
        );
      });
    });
  });

  // Nothing here checks that the routes of a member go with a leave, a removal or an account delete, or that a
  // read-only club refuses a share. The suite cannot make or rejoin a member, and it never changes clubs.
  describe('club routes', () => {
    const club = env.club ?? '';
    const shared: string[] = [];
    const need = (ctx: TestContext) => needTwo(ctx, Feature.CLUB_ROUTES);
    const routeData = (more: object = {}) =>
      json({
        points: [{ lat: 46.5, lon: 8.1 }],
        task: { sss: null, goal: { type: 'cylinder', deadline: null } },
        speed: 30,
        league: 'XContest',
        ...more
      });

    async function share(token = env.token, over: { id?: string; name?: string; data?: Uint8Array } = {}) {
      const req = { clubId: club, id: crypto.randomUUID(), name: `${prefix} route`, data: routeData(), ...over };
      shared.push(req.id);
      return (await as(token).clubRoutes.shareRoute(req)).route!;
    }

    const list = (token = env.token, pageToken = '', pageSize = 0) =>
      as(token).clubRoutes.listClubRoutes({ clubId: club, pageToken, pageSize });

    /** Pages through the list until every id is found or the list ends. */
    async function find(ids: string[], token = env.token, pageSize = 0) {
      const found: ClubRoute[] = [];
      let pageToken = '';
      do {
        const page = await list(token, pageToken, pageSize);
        if (pageSize) expect(page.routes.length).toBeLessThanOrEqual(pageSize);
        found.push(...page.routes.filter((r) => ids.includes(r.id)));
        pageToken = page.nextPageToken;
      } while (pageToken && found.length < ids.length);

      return found;
    }

    const remove = (id: string, token = env.token, clubId = club) =>
      as(token).clubRoutes.deleteClubRoute({ clubId, id });

    afterAll(async () => {
      // The owner may delete every route.
      for (const id of shared) await remove(id).catch(() => {});
    });

    it('shares a route that every member lists', async (ctx) => {
      need(ctx);

      const data = routeData();
      const mine = await share(env.token2, { name: `${prefix} <b>ridge</b>`, data });
      expect(mine).toMatchObject({ name: `${prefix} <b>ridge</b>`, mine: true, canDelete: true });
      expect(mine.createTime).toBeDefined();

      const [seen] = await find([mine.id]);
      expect(seen).toMatchObject({ name: mine.name, mine: false, canDelete: true });
      expect(parse(seen.data)).toEqual(parse(data));
      expect(seen.author?.id).toBeTruthy();
      expect(seen.author?.id).toBe(mine.author?.id);
      expect(seen.author?.name).not.toContain('@');

      const theirs = await share();
      expect((await find([theirs.id], env.token2))[0]).toMatchObject({ mine: false, canDelete: false });
    });

    it('lists the newest route first, in pages', async (ctx) => {
      need(ctx);

      const ids: string[] = [];
      for (let i = 0; i < 3; i++) ids.push((await share()).id);
      const newestFirst = [...ids].reverse();

      expect((await find(ids)).map((r) => r.id)).toEqual(newestFirst);
      expect((await find(ids, env.token2, 1)).map((r) => r.id)).toEqual(newestFirst);
      expect((await list(env.token, '', 1)).nextPageToken).not.toBe('');
      await fails(list(env.token, `${prefix}-nope`), Code.InvalidArgument);
    });

    it('keeps the order and skips nothing when routes come and go between the pages', async (ctx) => {
      need(ctx);

      const ids: string[] = [];
      for (let i = 0; i < 3; i++) ids.push((await share()).id);
      const first = await list(env.token, '', 1);
      expect(first.routes.map((r) => r.id)).toEqual([ids[2]]);

      // A server that pages by position repeats a route after the add and skips one after the delete.
      await share();
      const second = await list(env.token, first.nextPageToken, 1);
      expect(second.routes.map((r) => r.id)).toEqual([ids[1]]);
      await remove(ids[2]);
      await remove(ids[1]);
      const third = await list(env.token, second.nextPageToken, 1);
      expect(third.routes.map((r) => r.id)).toEqual([ids[0]]);
    });

    it('returns the data as it was sent, with fields it does not know', async (ctx) => {
      need(ctx);

      const data = bytesOf('{ "points": [],\n  "later": {"a": 1.50} }');
      const { id } = await share(env.token, { data });
      expect(Array.from((await find([id]))[0].data)).toEqual(Array.from(data));
    });

    it('frees the id of a deleted route', async (ctx) => {
      need(ctx);

      const { id } = await share(env.token2);
      await remove(id);
      const again = await share(env.token, { id, name: `${prefix} again` });
      expect(again).toMatchObject({ id, name: `${prefix} again`, mine: true });
      expect((await find([id])).map((r) => r.name)).toEqual([again.name]);
    });

    it('changes nothing on a repeat and refuses other content with a used id', async (ctx) => {
      need(ctx);

      const first = await share(env.token2);
      const again = await share(env.token2, { id: first.id });
      expect(again.createTime).toEqual(first.createTime);

      await fails(share(env.token2, { id: first.id, name: 'other' }), Code.AlreadyExists);
      await fails(share(env.token2, { id: first.id, data: routeData({ speed: 31 }) }), Code.AlreadyExists);
      await fails(share(env.token, { id: first.id }), Code.AlreadyExists);

      const found = (await find([first.id, `${prefix}-none`])).map((r) => r.name);
      expect(found).toEqual([first.name]);
    });

    it('answers INVALID_ARGUMENT for a bad id, name or data', async (ctx) => {
      need(ctx);

      /** A JSON object of exactly `size` bytes. */
      const sized = (size: number) => routeData({ pad: 'x'.repeat(size - routeData({ pad: '' }).length) });
      expect((await share(env.token, { name: 'x'.repeat(100), data: sized(65_536) })).name).toHaveLength(100);
      // Code points count, not UTF-16 units or bytes.
      expect((await share(env.token, { name: '\u{1FA82}'.repeat(100) })).name).toBe('\u{1FA82}'.repeat(100));

      for (const over of [
        { id: `${prefix}-no-uuid` },
        { name: '' },
        { name: 'x'.repeat(101) },
        { name: '\u{1FA82}'.repeat(101) },
        { data: sized(65_537) },
        { data: bytesOf('not json') },
        { data: bytesOf('[]') },
        { data: bytesOf('null') }
      ]) {
        await fails(share(env.token, over), Code.InvalidArgument);
      }
    });

    it('answers NOT_FOUND to a pilot outside the club', async (ctx) => {
      need(ctx);

      const { id } = await share();
      const nope = `${prefix}-nope`;
      await fails(as().clubRoutes.listClubRoutes({ clubId: nope }), Code.NotFound);
      await fails(as().clubRoutes.shareRoute({ clubId: nope, id, name: 'a', data: routeData() }), Code.NotFound);
      await fails(remove(id, env.token, nope), Code.NotFound);

      const outsider = await fresh(ctx);
      try {
        await fails(list(outsider.token), Code.NotFound);
        await fails(share(outsider.token), Code.NotFound);
        await fails(remove(id, outsider.token), Code.NotFound);
      } finally {
        await drop(outsider);
      }
    });

    it('lets the author and the owner delete a route, and no other member', async (ctx) => {
      need(ctx);

      const theirs = await share(env.token2);
      const own = await share(env.token2);
      const owners = await share();

      await fails(remove(owners.id, env.token2), Code.PermissionDenied);
      await remove(theirs.id);
      await remove(own.id, env.token2);
      await remove(own.id, env.token2);
      expect((await find([theirs.id, own.id, owners.id])).map((r) => r.id)).toEqual([owners.id]);
      await remove(owners.id);
      expect(await find([owners.id])).toEqual([]);
    });

    it('shows the route of a member only admins see without the author', async (ctx) => {
      need(ctx);
      const member = await membership(ctx);
      // Shared first, so a server that stores the visibility with the route fails.
      const { id } = await share();
      await member.set(MemberVisibility.ADMINS);

      try {
        const [hidden] = await find([id], env.token2);
        expect(hidden).toMatchObject({ mine: false, canDelete: false });
        expect(hidden.author).toBeUndefined();
        expect((await find([id]))[0].author?.id).toBeTruthy();
      } finally {
        await member.restore();
      }
    });
  });

  describe('discover', () => {
    const needDiscover = (ctx: TestContext) => {
      if (!features.includes(Feature.DISCOVER)) ctx.skip();
    };

    const bbox = { south: 40, west: 5, north: 41, east: 6 };

    it('refuses a box wider than 5 degrees and a bad page token', async (ctx) => {
      needDiscover(ctx);

      await fails(
        as(null).discover.searchFlights({ crossed: { south: 0, west: 0, north: 1, east: 6 } }),
        Code.InvalidArgument
      );
      await fails(as(null).discover.searchFlights({ pageToken: 'not-a-token' }), Code.InvalidArgument);
      await fails(as(null).discover.listScenes({ pageToken: 'not-a-token' }), Code.InvalidArgument);
    });

    it('searches and counts without a session', async (ctx) => {
      needDiscover(ctx);

      const found = await as(null).discover.searchFlights({ crossed: bbox, pageSize: 5 });
      expect(found.flights.length).toBeLessThanOrEqual(5);
      const stats = await as(null).discover.getStats({ takeoff: bbox });
      for (const m of stats.months) {
        expect(m.month).toBeGreaterThanOrEqual(1);
        expect(m.over200).toBeLessThanOrEqual(m.over100);
        expect(m.over100).toBeLessThanOrEqual(m.over50);
      }
    });

    it('lists a public flight and serves its track', async (ctx) => {
      needDiscover(ctx);

      const fixes = Array.from({ length: 10 }, (_, i) => ({
        time: 1_784_000_000_000 + i * 1000,
        lat: 40.5,
        lon: 5.5 + i / 1000,
        alt: 1000
      }));
      const [open, hidden] = [newId(), newId()];
      for (const [id, visibility] of [
        [open, 'public'],
        [hidden, 'private']
      ]) {
        await put(id, { date: '2026-07-15', pilot: 'Contract', sourceName: 'a.igc', hasTrack: true, visibility }, {});
        await as().sync.putFixes({ flightId: id, fixes });
      }

      const flight = await eventually(async () => {
        const r = await as(null).discover.searchFlights({ crossed: bbox, pageSize: 100 });
        const hit = r.flights.find((f) => f.hasTrack);
        expect(hit).toBeDefined();
        return hit!;
      });
      const { fixes: served } = await as(null).discover.getPublicFixes({ id: flight.id });
      expect(served.length).toBeGreaterThan(0);
    }, 120_000);

    it('publishes, lists, hides and unpublishes a scene', async (ctx) => {
      needDiscover(ctx);

      const data = json({ f: [`${prefix}-x`] });
      const made = await as().discover.publishScene({
        title: `${prefix} scene`,
        visibility: Visibility.PUBLIC,
        data,
        flightIds: []
      });
      const id = made.scene?.id ?? '';
      expect(id).toHaveLength(8);

      expect((await as(null).discover.getScene({ id })).scene?.title).toBe(`${prefix} scene`);
      const listed = await as(null).discover.listScenes({ pageSize: 100 });
      expect(listed.scenes.some((x) => x.id === id)).toBe(true);

      await fails(as(null).discover.unpublishScene({ id }), Code.Unauthenticated);
      await as().discover.unpublishScene({ id });
      await as().discover.unpublishScene({ id });
      await fails(as(null).discover.getScene({ id }), Code.NotFound);
    });

    it('answers a report only with a session', async (ctx) => {
      needDiscover(ctx);

      await fails(
        as(null).discover.report({ target: { case: 'sceneId', value: 'abcdefgh' }, reason: 'x' }),
        Code.Unauthenticated
      );
    });
  });

  describe('live', () => {
    const needLive = (ctx: TestContext) => {
      if (!features.includes(Feature.LIVE)) ctx.skip();
    };

    it('needs a session', async (ctx) => {
      needLive(ctx);

      await fails(as(null).live.listLive({}), Code.Unauthenticated);
      await fails(as(null).live.listTrackers({}), Code.Unauthenticated);
      await fails(as(null).live.getTrail({ trackerId: 'x' }), Code.Unauthenticated);
    });

    it('refuses a bad identifier', async (ctx) => {
      needLive(ctx);

      await fails(
        as().live.addTracker({ source: TrackerSource.OGN, identifier: 'not hex', label: 'x' }),
        Code.InvalidArgument
      );
    });

    it('adds, lists, updates and removes a tracker without returning the password', async (ctx) => {
      needLive(ctx);

      const identifier = prefix.replace(/\W/g, '').slice(-12);
      const added = await as().live.addTracker({
        source: TrackerSource.INREACH,
        identifier,
        label: 'contract',
        password: 'secret'
      });
      const id = added.tracker?.id ?? '';
      expect(id).not.toBe('');
      expect(added.tracker?.hasPassword).toBe(true);

      try {
        await fails(
          as().live.addTracker({ source: TrackerSource.INREACH, identifier, label: 'again' }),
          Code.AlreadyExists
        );
        const listed = await as().live.listTrackers({});
        expect(JSON.stringify(listed.trackers)).not.toContain('secret');
        expect(listed.trackers.some((t) => t.id === id)).toBe(true);
        expect((await as().live.updateTracker({ id, label: 'renamed' })).tracker?.label).toBe('renamed');
        expect((await as().live.listLive({})).pilots.some((p) => p.trackerId === id)).toBe(true);
      } finally {
        await as().live.removeTracker({ id });
        await as().live.removeTracker({ id });
      }
    });
  });

  describe('planner data', () => {
    const needPlanner = (ctx: TestContext) => {
      if (!features.includes(Feature.PLANNER_DATA)) ctx.skip();
    };

    it('refuses an area with too many zones', async (ctx) => {
      needPlanner(ctx);

      await fails(
        as(null).planner.getXcZones({ area: { south: 0, west: 0, north: 40, east: 40 } }),
        Code.InvalidArgument
      );
    });

    it('answers without a session and keeps the limits', async (ctx) => {
      needPlanner(ctx);

      const area = { south: 46, west: 7, north: 47, east: 8 };
      const zones = await as(null).planner.getXcZones({ area });
      expect(zones.zones.length).toBeLessThanOrEqual(400);
      for (const z of zones.zones) expect(z.hours.length).toBeLessThanOrEqual(168);

      const winds = await as(null).planner.getValleyWinds({ area });
      expect(winds.segments.length).toBeLessThanOrEqual(2000);
      for (const s of winds.segments) {
        expect(s.lat.length).toBeGreaterThanOrEqual(2);
        expect(s.lat.length).toBe(s.lon.length);
      }
    });
  });

  describe('path network', () => {
    const needPaths = (ctx: TestContext) => {
      if (!features.includes(Feature.PATH_NETWORK)) ctx.skip();
    };

    it('refuses an area with too many tiles', async (ctx) => {
      needPaths(ctx);

      await fails(
        as(null).planner.getPathNetwork({ area: { south: 46, west: 7, north: 47, east: 8 } }),
        Code.InvalidArgument
      );
    });

    it('answers without a session and keeps the lists in step', async (ctx) => {
      needPaths(ctx);

      const area = { south: 46.6, west: 7.8, north: 47.1, east: 8.3 };
      const { tiles } = await as(null).planner.getPathNetwork({ area });
      expect(tiles.length).toBeLessThanOrEqual(25);
      for (const t of tiles) {
        expect(t.row).toBeGreaterThanOrEqual(1366);
        expect(t.row).toBeLessThanOrEqual(1370);
        const nodes = t.nodeId.length;
        for (const list of [t.nodeLat, t.nodeLon, t.nodeHeight]) expect(list.length).toBe(nodes);
        const edges = t.edgeFrom.length;
        const lists = [t.edgeTo, t.edgeLengthM, t.edgeAscentM, t.edgeDescentM, t.edgeDifficulty, t.edgePoints];
        for (const list of lists) expect(list.length).toBe(edges);
        for (const i of [...t.edgeFrom, ...t.edgeTo, ...t.places.map((p) => p.node)]) expect(i).toBeLessThan(nodes);
        const points = t.edgePoints.reduce((a, b) => a + b, 0);
        expect([t.pointLat.length, t.pointLon.length]).toEqual([points, points]);
      }
    });
  });

  describe('community', () => {
    const needCommunity = (ctx: TestContext) => {
      if (!features.includes(Feature.COMMUNITY)) ctx.skip();
    };

    const bbox = { south: 42, west: 6, north: 43, east: 7 };
    const site = `${prefix}-site`;

    /** Turns the profile on and publishes a flight with a track. Returns the public flight id once it is listed. */
    async function publish(token = env.token, at = site) {
      await as(token).community.updateProfile({ enabled: true, name: `${prefix} pilot` });
      // It takes off now, so it leads a feed also when the accounts hold older flights.
      const start = Date.now();
      const fixes = Array.from({ length: 10 }, (_, i) => ({
        time: start + i * 1000,
        lat: 42.5,
        lon: 6.5 + i / 1000,
        alt: 1000
      }));
      const id = newId();
      await put(
        id,
        {
          date: new Date(start).toISOString().slice(0, 10),
          pilot: 'Contract',
          sourceName: 'c.igc',
          hasTrack: true,
          visibility: 'public',
          // A server reads the site from the flight summary.
          club: { site: at }
        },
        {},
        undefined,
        token
      );
      await as(token).sync.putFixes({ flightId: id, fixes });
      return eventually(async () => {
        const r = await as(null).discover.searchFlights({ takeoff: bbox, pageSize: 100 });
        const hit = r.flights.find((f) => f.site === at && f.pilotName === `${prefix} pilot`);
        expect(hit).toBeDefined();
        return hit?.id ?? '';
      });
    }

    /** Reads the profile of an account and returns what puts it back. */
    async function keptProfile(token = env.token) {
      const was = await as(token).community.getProfile({});
      return () =>
        as(token).community.updateProfile({
          enabled: was.enabled,
          // A profile that was never set has no name, and an update needs one.
          name: was.name || `${prefix} pilot`,
          showClubFlights: features.includes(Feature.COMMUNITY_CLUB_FLIGHTS) ? was.showClubFlights : undefined
        });
    }

    it('turns the profile on and off', async (ctx) => {
      needCommunity(ctx);

      await fails(as(null).community.getProfile({}), Code.Unauthenticated);
      await fails(as().community.updateProfile({ enabled: true, name: '  ' }), Code.InvalidArgument);
      await fails(as().community.updateProfile({ enabled: true, name: 'x'.repeat(41) }), Code.InvalidArgument);

      const on = await as().community.updateProfile({ enabled: true, name: `  ${prefix}  ` });
      expect(on).toMatchObject({ enabled: true, name: prefix });
      expect(on.pilotId).not.toBe('');
      expect((await as(null).community.getPilot({ pilotId: on.pilotId })).pilot?.name).toBe(prefix);

      const off = await as().community.updateProfile({ enabled: false, name: prefix });
      expect(off.enabled).toBe(false);
      expect(off.pilotId).toBe(on.pilotId);
      await fails(as(null).community.getPilot({ pilotId: on.pilotId }), Code.NotFound);
    });

    it('follows and unfollows a site and refuses unknown targets', async (ctx) => {
      needCommunity(ctx);

      const target = { target: { case: 'site' as const, value: `${prefix}-follow` } };
      await as().community.follow({ target });
      await as().community.follow({ target });
      const listed = await as().community.listFollows({});
      expect(listed.follows.filter((f) => f.name.toLowerCase() === `${prefix}-follow`)).toHaveLength(1);

      await as().community.unfollow({ target });
      await as().community.unfollow({ target });
      expect((await as().community.listFollows({})).follows.some((f) => f.name === `${prefix}-follow`)).toBe(false);

      await fails(
        as().community.follow({ target: { target: { case: 'pilotId', value: `${prefix}-nobody` } } }),
        Code.NotFound
      );
      await fails(as(null).community.listFollows({}), Code.Unauthenticated);
    });

    it('reads a feed of followed sites and refuses a bad page token', async (ctx) => {
      needCommunity(ctx);

      await fails(as().community.getFeed({ pageToken: 'not-a-token' }), Code.InvalidArgument);
      await fails(as(null).community.getFeed({}), Code.Unauthenticated);

      const target = { target: { case: 'site' as const, value: site.toUpperCase() } };
      await as().community.follow({ target });
      try {
        const id = await publish();
        const feed = await eventually(async () => {
          const r = await as().community.getFeed({ pageSize: 50 });
          expect(r.items.some((i) => i.flight?.id === id)).toBe(true);
          return r;
        });
        const mine = feed.items.find((i) => i.flight?.id === id);
        expect(mine?.pilot?.name).toBe(`${prefix} pilot`);
        expect(mine?.kudosGiven).toBe(false);
      } finally {
        await as().community.unfollow({ target });
      }
    }, 120_000);

    it('lists highlights without a session and checks the box and kinds', async (ctx) => {
      needCommunity(ctx);

      await fails(
        as(null).community.listHighlights({ takeoff: { south: 0, west: 0, north: 3, east: 1 } }),
        Code.InvalidArgument
      );
      await fails(as(null).community.listHighlights({ pageToken: 'not-a-token' }), Code.InvalidArgument);

      const all = await as(null).community.listHighlights({ pageSize: 5 });
      expect(all.items.length).toBeLessThanOrEqual(5);
      for (const i of all.items) expect(i.highlights.length).toBeGreaterThan(0);

      const only = await as(null).community.listHighlights({ kinds: [HighlightKind.FIRST_100_KM], pageSize: 5 });
      for (const i of only.items) expect(i.highlights).toContain(HighlightKind.FIRST_100_KM);
    });

    it('blocks a pilot and lists the block', async (ctx) => {
      needCommunity(ctx);
      if (!env.token2) ctx.skip();

      const other = await as(env.token2).community.updateProfile({ enabled: true, name: `${prefix} other` });
      await as().community.blockPilot({ pilotId: other.pilotId });
      await as().community.blockPilot({ pilotId: other.pilotId });
      try {
        expect((await as().community.listBlocks({})).pilots.some((p) => p.id === other.pilotId)).toBe(true);
      } finally {
        await as().community.unblockPilot({ pilotId: other.pilotId });
        await as().community.unblockPilot({ pilotId: other.pilotId });
      }

      expect((await as().community.listBlocks({})).pilots.some((p) => p.id === other.pilotId)).toBe(false);
      await fails(as().community.blockPilot({ pilotId: `${prefix}-nobody` }), Code.NotFound);
    });

    it('does not reveal through a followed club a member only admins see', async (ctx) => {
      needCommunity(ctx);
      needClubs(ctx);
      const member = await membership(ctx);
      const restore = await keptProfile();
      const fan = as(env.token2).community;
      const club = { target: { case: 'clubId' as const, value: env.club ?? '' } };
      await member.set(MemberVisibility.MEMBERS);

      try {
        const id = await publish(env.token, `${prefix}-admins`);
        const pilot = { target: { case: 'pilotId' as const, value: (await as().community.getProfile({})).pilotId } };
        const shows = (there: boolean) =>
          eventually(async () => {
            expect((await fan.getFeed({ pageSize: 50 })).items.some((i) => i.flight?.id === id)).toBe(there);
          });
        await fan.follow({ target: club });
        try {
          await shows(true);
          await member.set(MemberVisibility.ADMINS);
          await shows(false);
          await fan.follow({ target: pilot });
          await shows(true);
        } finally {
          await fan.unfollow({ target: pilot });
          await fan.unfollow({ target: club });
        }
      } finally {
        await member.restore();
        await restore();
      }
    }, 600_000);

    it('gives kudos and comments on a public flight', async (ctx) => {
      needCommunity(ctx);
      if (!features.includes(Feature.SOCIAL) || !env.token2) ctx.skip();

      const flightId = await publish();
      const guest = as(env.token2).social;
      await guest.addKudos({ flightId });
      await guest.addKudos({ flightId });
      const added = await guest.addComment({ flightId, text: `${prefix} hello` });
      const id = added.comment?.id ?? '';
      expect(id).not.toBe('');

      const listed = await guest.listComments({ flightId });
      expect(listed.comments.some((c) => c.id === id)).toBe(true);

      // Only the author and the flight owner delete.
      await guest.deleteComment({ commentId: id });
      await guest.removeKudos({ flightId });
      await fails(guest.addKudos({ flightId: `${prefix}-nothing` }), Code.NotFound);
    }, 120_000);

    describe('club flights', () => {
      const needClubFlights = (ctx: TestContext) => {
        needClubs(ctx);
        if (!features.includes(Feature.COMMUNITY_CLUB_FLIGHTS)) ctx.skip();
      };

      const tagOf = (i: FeedItem) =>
        i.clubFlight?.flight?.summary.length ? parse(i.clubFlight.flight.summary).tag : undefined;

      const clubRows = async () =>
        (await collect(as().feed.listClubFlights({ clubId: env.club ?? '' }))).flatMap((p) => p.flights);

      // These tests wait for the feed several times.
      const SLOW = 600_000;

      const read = async (includeClubFlights = true, token = env.token) =>
        (await as(token).community.getFeed({ pageSize: 50, includeClubFlights })).items;

      /** Shares a flight with a track with the club. It takes off now, so it leads the feed. Its `tag` finds it again. */
      async function share(
        data: Record<string, unknown> = {},
        { owner = env.token2, time = Date.now(), site = '' } = {}
      ) {
        const id = newId();
        const flight = {
          date: new Date(time).toISOString().slice(0, 10),
          pilot: 'Contract',
          sourceName: 'c.igc',
          hasTrack: true,
          clubs: [env.club],
          club: { tag: id, ...(site && { site }) },
          ...data
        };
        const item = await put(id, flight, {}, undefined, owner);
        await as(owner).sync.putFixes({ flightId: id, fixes: [{ ...fix, time }] });
        const unshare = () => put(id, { ...flight, clubs: [] }, {}, item.version, owner);
        return { id, unshare };
      }

      /** `fan` follows `pilot`, who shows the club flights. Undone after `run`. */
      async function followed(run: (pilotId: string) => Promise<void>, { pilot = env.token2, fan = env.token } = {}) {
        const restore = await keptProfile(pilot);
        const name = `${prefix} friend`;
        const { pilotId } = await as(pilot).community.updateProfile({ enabled: true, name, showClubFlights: true });
        const target = { target: { case: 'pilotId' as const, value: pilotId } };
        await as(fan).community.follow({ target });
        try {
          await run(pilotId);
        } finally {
          await as(fan).community.unfollow({ target });
          await restore();
        }
      }

      const shows = (tag: string, there = true, token = env.token) =>
        eventually(async () => {
          const item = (await read(true, token)).find((i) => tagOf(i) === tag);
          expect(!!item).toBe(there);
          return item;
        });

      it('keeps the setting off until asked and when it is absent', async (ctx) => {
        needClubFlights(ctx);
        const a = await fresh(ctx);

        try {
          const api = as(a.token).community;
          expect((await api.getProfile({})).showClubFlights).toBe(false);
          const name = `${prefix} setting`;
          expect((await api.updateProfile({ enabled: true, name })).showClubFlights).toBe(false);
          expect((await api.updateProfile({ enabled: true, name, showClubFlights: true })).showClubFlights).toBe(true);
          expect((await api.updateProfile({ enabled: true, name })).showClubFlights).toBe(true);
          expect((await api.getProfile({})).showClubFlights).toBe(true);
          expect((await api.updateProfile({ enabled: true, name, showClubFlights: false })).showClubFlights).toBe(
            false
          );
        } finally {
          await drop(a);
        }
      });

      it(
        'lists a club flight only with the include flag, the follow and the setting',
        async (ctx) => {
          needClubFlights(ctx);

          await followed(async (pilotId) => {
            const { id } = await share();
            const item = await shows(id);
            expect(item?.flight).toBeUndefined();
            expect(item?.highlights).toEqual([]);
            expect(item?.pilot?.id).toBe(pilotId);
            expect(item?.clubFlight?.clubId).toBe(env.club);
            expect(item?.clubFlight?.clubName).not.toBe('');
            expect(item?.clubFlight?.flight).toMatchObject({ deleted: false, hasTrack: true });
            expect((await read(false)).some((i) => i.clubFlight)).toBe(false);

            const friend = as(env.token2).community;
            const name = `${prefix} friend`;
            await friend.updateProfile({ enabled: true, name, showClubFlights: false });
            await shows(id, false);
            await friend.updateProfile({ enabled: true, name, showClubFlights: true });
            await friend.updateProfile({ enabled: false, name });
            await shows(id, false);
          });
        },
        SLOW
      );

      it(
        'takes a club flight only for a followed pilot and only while it is shared',
        async (ctx) => {
          needClubFlights(ctx);

          await followed(async (pilotId) => {
            const { id, unshare } = await share();
            await shows(id);

            const pilot = { target: { case: 'pilotId' as const, value: pilotId } };
            const club = { target: { case: 'clubId' as const, value: env.club ?? '' } };
            await as().community.follow({ target: club });
            await as().community.unfollow({ target: pilot });
            try {
              await shows(id, false);
            } finally {
              await as().community.unfollow({ target: club });
              await as().community.follow({ target: pilot });
            }

            await shows(id);
            await unshare();
            await shows(id, false);
          });
        },
        SLOW
      );

      it(
        'orders club flights by the first fix, newest first, across pages',
        async (ctx) => {
          needClubFlights(ctx);

          await followed(async () => {
            const now = Date.now();
            // The newer one is shared first, so the order of the shares does not give the answer.
            const newer = await share({}, { time: now });
            const older = await share({}, { time: now - 60_000 });
            await shows(newer.id);
            await shows(older.id);

            const tags = (await read()).map(tagOf);
            expect(tags.indexOf(newer.id)).toBeLessThan(tags.indexOf(older.id));

            const page = (pageToken = '') =>
              as().community.getFeed({ pageSize: 1, pageToken, includeClubFlights: true });
            const first = await page();
            const second = await page(first.nextPageToken);
            const idOf = (i: FeedItem | undefined) => i?.flight?.id ?? i?.clubFlight?.flight?.key;
            expect(second.items).toHaveLength(1);
            expect(idOf(second.items[0])).not.toBe(idOf(first.items[0]));
          });
        },
        SLOW
      );

      it(
        'leaves out a club flight after a block in either direction, the club keeps it',
        async (ctx) => {
          needClubFlights(ctx);
          const restore = await keptProfile();
          const me = await as().community.updateProfile({ enabled: true, name: `${prefix} fan` });

          try {
            await followed(async (pilotId) => {
              const { id } = await share();
              await shows(id);

              for (const [blocker, blocked] of [
                [env.token, pilotId],
                [env.token2, me.pilotId]
              ]) {
                await as(blocker).community.blockPilot({ pilotId: blocked });
                try {
                  await shows(id, false);
                  expect((await clubRows()).some((f) => !f.deleted && parse(f.summary).tag === id)).toBe(true);
                } finally {
                  await as(blocker).community.unblockPilot({ pilotId: blocked });
                }

                // A server may end a follow on a block.
                await as().community.follow({ target: { target: { case: 'pilotId', value: pilotId } } });
                await shows(id);
              }
            });
          } finally {
            await restore();
          }
        },
        SLOW
      );

      it(
        'keeps the club notifications after a block',
        async (ctx) => {
          needClubFlights(ctx);
          if (!features.includes(Feature.NOTIFICATIONS)) ctx.skip();
          const restore = await keptProfile();
          const me = await as().community.updateProfile({ enabled: true, name: `${prefix} fan` });

          try {
            await followed(async (pilotId) => {
              // Earlier tests left notices of public flights, which a block rightly hides. They must not count here.
              const newest = (await as().social.listNotifications({ pageSize: 1 })).notifications[0];
              if (newest) await as().social.markNotificationsRead({ notificationId: newest.id });
              const { id } = await share();
              await shows(id);
              const key = (await clubRows()).find((f) => !f.deleted && parse(f.summary).tag === id)?.key;
              const notes = async () => {
                const r = await as().social.listNotifications({ pageSize: limits.maxPage });
                return {
                  shared: r.notifications.some((n) => n.clubId === env.club && n.key === key),
                  unread: r.unreadCount,
                  unreadClub: r.notifications.filter((n) => n.clubId && !n.read).length
                };
              };

              const before = await eventually(async () => {
                const n = await notes();
                expect(n.shared).toBe(true);
                return n;
              }, 30_000);

              for (const [blocker, blocked] of [
                [env.token, pilotId],
                [env.token2, me.pilotId]
              ]) {
                await as(blocker).community.blockPilot({ pilotId: blocked });
                try {
                  const after = await notes();
                  expect(after.shared).toBe(true);
                  expect(after.unread).toBeGreaterThanOrEqual(before.unreadClub);
                } finally {
                  await as(blocker).community.unblockPilot({ pilotId: blocked });
                }
              }
            });
          } finally {
            await restore();
          }
        },
        SLOW
      );

      it(
        'hides the club flight of a pilot only admins see',
        async (ctx) => {
          needClubFlights(ctx);
          const member = await membership(ctx);
          await member.set(MemberVisibility.MEMBERS);

          try {
            await followed(
              async () => {
                const { id } = await share({}, { owner: env.token });
                await shows(id, true, env.token2);
                await member.set(MemberVisibility.ADMINS);
                await shows(id, false, env.token2);
              },
              { pilot: env.token, fan: env.token2 }
            );
          } finally {
            await member.restore();
          }
        },
        SLOW
      );

      it(
        'counts kudos of a club flight on the feed item',
        async (ctx) => {
          needClubFlights(ctx);
          if (!features.includes(Feature.SOCIAL)) ctx.skip();

          await followed(async () => {
            const { id } = await share();
            const key = (await shows(id))?.clubFlight?.flight?.key ?? '';
            await as().social.addKudos({ clubId: env.club ?? '', key });
            await eventually(async () => {
              expect((await read()).find((i) => tagOf(i) === id)).toMatchObject({ kudosCount: 1, kudosGiven: true });
            });
          });
        },
        SLOW
      );

      it(
        'shows a flight that is public and shared once, as the public flight',
        async (ctx) => {
          needClubFlights(ctx);

          await followed(async () => {
            const { id } = await share({ visibility: 'public' }, { site: `${prefix}-both` });
            await eventually(async () => {
              const items = await read();
              expect(items.filter((i) => i.flight?.site === `${prefix}-both`)).toHaveLength(1);
              expect(items.some((i) => tagOf(i) === id)).toBe(false);
            }, 60_000);
          });
        },
        SLOW
      );

      it(
        'keeps a page token to its include flag',
        async (ctx) => {
          needClubFlights(ctx);

          await followed(async () => {
            await share();
            const { id } = await share();
            await shows(id);
            // Two public flights, so the answer without club flights has a second page as well.
            await publish(env.token2, `${prefix}-token-1`);
            await publish(env.token2, `${prefix}-token-2`);
            await eventually(async () => expect((await read(false)).length).toBeGreaterThanOrEqual(2));

            const token = async (includeClubFlights: boolean) =>
              (await as().community.getFeed({ pageSize: 1, includeClubFlights })).nextPageToken;

            const withClubs = await token(true);
            expect(withClubs).not.toBe('');
            await as().community.getFeed({ pageToken: withClubs, includeClubFlights: true });
            await fails(as().community.getFeed({ pageToken: withClubs }), Code.InvalidArgument);

            const without = await token(false);
            expect(without).not.toBe('');
            await fails(as().community.getFeed({ pageToken: without, includeClubFlights: true }), Code.InvalidArgument);
          });
        },
        SLOW
      );
    });
  });
}
