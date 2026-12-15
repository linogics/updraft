// The contract suite of the Connect sync spec in proto/updraft/v1alpha1. It calls a server through the generated
// clients, so it works with any implementation. A group is skipped when the server does not announce its feature.
import { timestampDate, timestampFromDate } from '@bufbuild/protobuf/wkt';
import { Code, ConnectError, createClient, type Transport } from '@connectrpc/connect';
import { createConnectTransport } from '@connectrpc/connect-web';
import { straight } from '@linogics/updraft-analysis/domain/testing/tracks';
import { BUILTIN_LEAGUES } from '@linogics/updraft-analysis/xc/builtinLeagues';
import { solveFlight } from '@linogics/updraft-analysis/xc/solve';
import { afterAll, beforeAll, describe, expect, it, type TestContext } from 'vitest';

import { AccountService } from '../gen/updraft/v1alpha1/account_pb';
import { AuthService } from '../gen/updraft/v1alpha1/auth_pb';
import { ClubService, Role } from '../gen/updraft/v1alpha1/club_pb';
import { FeedService } from '../gen/updraft/v1alpha1/feed_pb';
import { LeagueService } from '../gen/updraft/v1alpha1/league_pb';
import { Feature, MetaService } from '../gen/updraft/v1alpha1/meta_pb';
import { NotificationChannel, NotificationKind, SocialService } from '../gen/updraft/v1alpha1/social_pb';
import {
  Collection,
  type Item,
  ItemSchema,
  SyncService,
  type WatchChangesResponse
} from '../gen/updraft/v1alpha1/sync_pb';
import { solveProof } from '../proof';
import { CLUB_OWNER, CURSOR_EXPIRED, ErrorInfoSchema } from './retry';

export interface ContractEnv {
  /** Server address, any path prefix stays. Not needed with a `transport`. */
  url: string;
  /** An account the suite may write to. */
  token: string;
  /** A second account, enables the isolation and club tests. */
  token2?: string;
  /** A club id both accounts belong to. */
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
  const clubsMade: string[] = [];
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
      feed: createClient(FeedService, transport),
      league: createClient(LeagueService, transport),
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
      .account.deleteAccount({ confirmEmail: a.email })
      .catch(() => {});

  const hasClubs = () => features.includes(Feature.CLUBS);
  const needClubs = (ctx: TestContext) => {
    if (!hasClubs() || !env.token2 || !env.club) ctx.skip();
  };

  const needTwo = (ctx: TestContext, feature?: Feature) => {
    if (!hasClubs() || !env.token2 || (feature !== undefined && !features.includes(feature))) ctx.skip();
  };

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

    for (const id of clubsMade) {
      for (const token of [env.token, env.token2]) {
        await as(token)
          .club.deleteClub({ clubId: id })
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

    it('refuses to delete a club owner and ends the session after a delete', async (ctx) => {
      const a = await fresh(ctx);
      await fails(as(a.token).account.deleteAccount({ confirmEmail: 'wrong@example.invalid' }), Code.InvalidArgument);

      if (hasClubs()) {
        const id = (await as(a.token).club.createClub({ name: `${prefix}-own` })).club?.id ?? '';
        const e = await fails(as(a.token).account.deleteAccount({ confirmEmail: a.email }), Code.FailedPrecondition);
        expect(e.findDetails(ErrorInfoSchema)[0]?.reason).toBe(CLUB_OWNER);
        const left = await fails(as(a.token).club.leaveClub({ clubId: id }), Code.FailedPrecondition);
        expect(left.findDetails(ErrorInfoSchema)[0]?.reason).toBe(CLUB_OWNER);
        await as(a.token).club.deleteClub({ clubId: id });
      }

      await as(a.token).sync.putItem({
        collection: Collection.FLIGHTS,
        id: newId(),
        data: json({}),
        precondition: { kind: { case: 'create', value: true } }
      });
      await as(a.token).account.deleteAccount({ confirmEmail: a.email });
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

      const a = await fresh(ctx);
      try {
        const id = (await as(a.token).club.createClub({ name: `${prefix}-name` })).club?.id ?? '';
        const names = (await as(a.token).club.listMembers({ clubId: id })).members.map((m) => m.pilot?.name);
        const local = a.email.split('@')[0];
        for (const name of [...names, a.name]) {
          expect(name).not.toContain(local);
          expect(name).not.toContain('@');
        }

        await as(a.token).club.deleteClub({ clubId: id });
      } finally {
        await drop(a);
      }
    });

    describe('membership', () => {
      /** A new club of the first account, with the second account joined as a member. */
      async function club() {
        const made = (await as().club.createClub({ name: `${prefix}-club` })).club;
        const id = made?.id ?? '';
        clubsMade.push(id);
        const invite = (await as().club.createInvite({ clubId: id })).invite;
        await as(env.token2).club.joinClub({ token: invite?.token ?? '' });
        const members = (await as().club.listMembers({ clubId: id })).members;
        const owner = members.find((m) => m.role === Role.OWNER)?.pilot?.id ?? '';
        const other = members.find((m) => m.role !== Role.OWNER)?.pilot?.id ?? '';
        return { id, owner, other, made, invite };
      }

      it('creates a club and joins with an invite', async (ctx) => {
        needTwo(ctx);

        const { id, made, invite } = await club();
        expect(made?.role).toBe(Role.OWNER);
        expect((await as(env.token2).club.listClubs({})).clubs.find((c) => c.id === id)?.role).toBe(Role.MEMBER);
        const seen = await as(env.token2).club.getInvite({ token: invite?.token ?? '' });
        expect(seen.clubName).toBe(`${prefix}-club`);
        // A member gets the club id, so the app opens the club instead of the join form.
        expect(seen.clubId).toBe(id);
        const listed = (await as().club.listInvites({ clubId: id })).invites.find((i) => i.id === invite?.id);
        expect(invite?.id).toBeTruthy();
        expect(listed?.token).toBe('');
        await fails(as(env.token2).club.createInvite({ clubId: id }), Code.PermissionDenied);

        await as().club.revokeInvite({ clubId: id, id: invite?.id ?? '' });
        await fails(as(env.token2).club.getInvite({ token: invite?.token ?? '' }), Code.NotFound);
        expect((await as().club.listInvites({ clubId: id })).invites.map((i) => i.id)).not.toContain(invite?.id);
        await fails(as().club.revokeInvite({ clubId: id, id: invite?.id ?? '' }), Code.NotFound);
      });

      it('caps the expiry of an invite and rejects a past one', async (ctx) => {
        needTwo(ctx);

        const { id } = await club();
        const day = 86_400_000;
        const made = await as().club.createInvite({
          clubId: id,
          expireTime: timestampFromDate(new Date(Date.now() + 60 * day))
        });
        const ms = timestampDate(made.invite?.expireTime ?? timestampFromDate(new Date(0))).getTime() - Date.now();
        expect(ms).toBeLessThanOrEqual(30 * day + 60_000);
        expect(ms).toBeGreaterThan(29 * day);

        await fails(
          as().club.createInvite({ clubId: id, expireTime: timestampFromDate(new Date(Date.now() - day)) }),
          Code.InvalidArgument
        );
      });

      it('lets admins change roles but never the owner', async (ctx) => {
        needTwo(ctx);

        const { id, owner, other } = await club();
        await fails(
          as(env.token2).club.setRole({ clubId: id, userId: other, role: Role.ADMIN }),
          Code.PermissionDenied
        );
        await fails(as().club.setRole({ clubId: id, userId: other, role: Role.OWNER }), Code.InvalidArgument);

        await as().club.setRole({ clubId: id, userId: other, role: Role.ADMIN });
        const role = async () =>
          (await as().club.listMembers({ clubId: id })).members.find((m) => m.pilot?.id === other)?.role;
        expect(await role()).toBe(Role.ADMIN);
        await fails(
          as(env.token2).club.setRole({ clubId: id, userId: owner, role: Role.MEMBER }),
          Code.PermissionDenied
        );
        await fails(as(env.token2).club.removeMember({ clubId: id, userId: owner }), Code.PermissionDenied);

        await as().club.setRole({ clubId: id, userId: other, role: Role.MEMBER });
        expect(await role()).toBe(Role.MEMBER);
      });

      it('removes a member and lets a member leave', async (ctx) => {
        needTwo(ctx);

        const { id, other } = await club();
        await as().club.removeMember({ clubId: id, userId: other });
        await fails(as(env.token2).club.listMembers({ clubId: id }), Code.NotFound);
        expect((await as(env.token2).club.listClubs({})).clubs.map((c) => c.id)).not.toContain(id);

        const invite = (await as().club.createInvite({ clubId: id })).invite;
        await as(env.token2).club.joinClub({ token: invite?.token ?? '' });
        await as(env.token2).club.leaveClub({ clubId: id });
        await fails(as(env.token2).club.listMembers({ clubId: id }), Code.NotFound);
      });

      it('keeps the owner in the club until the club is transferred', async (ctx) => {
        needTwo(ctx);

        const { id, owner, other } = await club();
        await fails(as().club.leaveClub({ clubId: id }), Code.FailedPrecondition);
        await fails(as(env.token2).club.transferOwnership({ clubId: id, userId: owner }), Code.PermissionDenied);

        await as().club.transferOwnership({ clubId: id, userId: other });
        const roles = (await as().club.listMembers({ clubId: id })).members.map((m) => [m.pilot?.id, m.role]);
        expect(roles).toEqual(
          expect.arrayContaining([
            [other, Role.OWNER],
            [owner, Role.ADMIN]
          ])
        );
        await fails(as().club.deleteClub({ clubId: id }), Code.PermissionDenied);

        await as(env.token2).club.deleteClub({ clubId: id });
        await fails(as().club.listMembers({ clubId: id }), Code.NotFound);
      });

      it('takes the flights of a removed member out of the feed', async (ctx) => {
        needTwo(ctx);

        const { id, other } = await club();
        const flight = newId();
        await put(flight, { clubs: [id], club: { tag: flight } }, {}, undefined, env.token2);
        const key = (await feed(id)).items.find((f) => summaryOf(f).tag === flight)?.key;
        expect(key).toBeDefined();

        const mid = (await feed(id)).cursor;
        await as().club.removeMember({ clubId: id, userId: other });
        expect((await feed(id, mid)).items.find((f) => f.key === key)?.deleted).toBe(true);
      });

      it('files an application when the club asks questions', async (ctx) => {
        needTwo(ctx, Feature.CLUB_APPLICATIONS);

        const questions = ['Your license?'];
        const id = (await as().club.createClub({ name: `${prefix}-form`, questions })).club?.id ?? '';
        clubsMade.push(id);
        const token = (await as().club.createInvite({ clubId: id })).invite?.token ?? '';
        const before = await as(env.token2).club.getInvite({ token });
        expect(before.questions).toEqual(questions);
        expect(before.clubId).toBe('');
        await fails(as(env.token2).club.joinClub({ token, answers: [] }), Code.InvalidArgument);

        const apply = async () => {
          const r = await as(env.token2).club.joinClub({ token, answers: ['A'] });
          expect(r.result.case).toBe('applicationId');
          return r.result.value as string;
        };

        const first = await apply();
        await fails(as(env.token2).club.listMembers({ clubId: id }), Code.NotFound);
        const apps = (await as().club.listApplications({ clubId: id })).applications;
        expect(apps.find((a) => a.id === first)).toMatchObject({ questions, answers: ['A'] });

        await as().club.rejectApplication({ clubId: id, applicationId: first });
        expect((await as().club.listApplications({ clubId: id })).applications).toEqual([]);
        await fails(as(env.token2).club.listMembers({ clubId: id }), Code.NotFound);

        await as().club.acceptApplication({ clubId: id, applicationId: await apply() });
        expect((await as(env.token2).club.listClubs({})).clubs.find((c) => c.id === id)?.role).toBe(Role.MEMBER);
        await fails(as(env.token2).club.listApplications({ clubId: id }), Code.PermissionDenied);
        await fails(as().club.acceptApplication({ clubId: id, applicationId: first }), Code.NotFound);
      });

      it('keeps a tag list per club that admins write', async (ctx) => {
        needTwo(ctx, Feature.CLUB_TAGS);

        const { id } = await club();
        const names = async (token = env.token) =>
          (await as(token).club.listClubTags({ clubId: id })).tags.map((t) => t.name);

        await as().club.putClubTag({ clubId: id, name: 'trip' });
        await as().club.putClubTag({ clubId: id, name: 'cup' });
        expect((await names(env.token2)).sort()).toEqual(['cup', 'trip']);
        await fails(as(env.token2).club.putClubTag({ clubId: id, name: 'x' }), Code.PermissionDenied);
        await fails(as(env.token2).club.deleteClubTag({ clubId: id, name: 'cup' }), Code.PermissionDenied);

        await as().club.putClubTag({ clubId: id, name: 'tour', previousName: 'trip' });
        await fails(as().club.putClubTag({ clubId: id, name: 'cup', previousName: 'tour' }), Code.AlreadyExists);
        await fails(as().club.putClubTag({ clubId: id, name: 'y', previousName: 'nope' }), Code.NotFound);
        await as().club.deleteClubTag({ clubId: id, name: 'cup' });
        await fails(as().club.deleteClubTag({ clubId: id, name: 'cup' }), Code.NotFound);
        expect(await names()).toEqual(['tour']);

        const flight = newId();
        await put(flight, { clubs: [id], club: { tag: flight }, tags: ['tour'] }, {}, undefined, env.token2);
        expect((await feed(id)).items.find((f) => summaryOf(f).tag === flight)?.tags).toEqual(['tour']);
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

        const key = (await feed(id)).items[0]?.key ?? '';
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
        const notes = async (clubId: string, token = env.token) => {
          const r = await as(token).social.listNotifications({ pageSize: limits.maxPage });
          return { items: r.notifications.filter((x) => x.clubId === clubId), unread: r.unreadCount };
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

        it('lists the top comments on the first page only', async (ctx) => {
          needTwo(ctx, Feature.SOCIAL);
          const third = await fresh(ctx);

          try {
            const { id, invite } = await club();
            await as(third.token).club.joinClub({ token: invite?.token ?? '' });
            const key = await share(id);
            const add = async (text: string) =>
              (await as(env.token2).social.addComment({ clubId: id, key, text })).comment?.id ?? '';
            const kudos = (commentId: string, ...tokens: string[]) =>
              Promise.all(tokens.map((t) => as(t).social.addCommentKudos({ clubId: id, commentId })));

            const [a, b, c, d, e] = [await add('a'), await add('b'), await add('c'), await add('d'), await add('e')];
            await kudos(a, env.token, third.token);
            await kudos(b, env.token, third.token);
            await kudos(c, env.token);
            await kudos(d, env.token, third.token);
            await kudos(e, env.token, third.token);
            await as().social.removeCommentKudos({ clubId: id, commentId: e });

            // Ties at 2 kudos go newest first. c has too few, e lost one.
            const first = await as().social.listComments({ clubId: id, key, pageSize: 2 });
            expect(first.topComments.map((x) => x.id)).toEqual([d, b, a]);
            expect(first.topComments[0]).toMatchObject({ kudosCount: 2, kudosGiven: true });
            expect(first.comments.map((x) => x.id)).toEqual([e, d]);

            const next = await as().social.listComments({
              clubId: id,
              key,
              pageSize: 2,
              pageToken: first.nextPageToken
            });
            expect(next.topComments).toEqual([]);
          } finally {
            await drop(third);
          }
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

          const solo = (await as().club.createClub({ name: `${prefix}-solo` })).club?.id ?? '';
          clubsMade.push(solo);
          const own = newId();
          await put(own, { clubs: [solo], club: { tag: own } }, {});
          const key = (await feed(solo)).items.find((f) => summaryOf(f).tag === own)?.key ?? '';

          await fails(as(env.token2).social.addKudos({ clubId: solo, key }), Code.NotFound);
          await fails(as(env.token2).social.listComments({ clubId: solo, key }), Code.NotFound);
          await fails(as(env.token2).social.addComment({ clubId: solo, key, text: 'hi' }), Code.NotFound);
        });

        it('notifies the other members, never the actor', async (ctx) => {
          needTwo(ctx, Feature.NOTIFICATIONS);

          const { id, other } = await club();
          const key = await share(id);
          const shared = await eventually(async () => {
            const n = (await notes(id)).items.find((x) => x.kind === NotificationKind.FLIGHT_SHARED);
            expect(n).toBeDefined();
            return n!;
          }, 30_000);
          expect(shared).toMatchObject({ key, actor: { id: other }, read: false, hasTrack: false });

          expect((await notes(id, env.token2)).items).toEqual([]);

          await as().social.addComment({ clubId: id, key, text: 'nice' });
          await as().social.addKudos({ clubId: id, key });
          const got = await eventually(async () => {
            const kinds = (await notes(id, env.token2)).items.map((x) => x.kind);
            expect(kinds).toContain(NotificationKind.COMMENT);
            expect(kinds).toContain(NotificationKind.KUDOS);
            return kinds;
          }, 30_000);
          expect(got.filter((k) => k === NotificationKind.COMMENT)).toHaveLength(1);
          expect((await notes(id)).items.map((x) => x.kind)).toEqual([NotificationKind.FLIGHT_SHARED]);

          const before = await notes(id, env.token2);
          await as(env.token2).social.markNotificationsRead({ notificationId: before.items[0].id });
          const after = await notes(id, env.token2);
          expect(after.unread).toBeLessThanOrEqual(before.unread - before.items.length);
          expect(after.items.every((x) => x.read)).toBe(true);
        });

        it('flags a notice whose flight has a track', async (ctx) => {
          needTwo(ctx, Feature.NOTIFICATIONS);

          const { id } = await club();
          const key = await share(id, { hasTrack: true });
          await eventually(async () => {
            expect((await notes(id)).items.find((x) => x.key === key)).toMatchObject({ hasTrack: true });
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
            const k = (await notes(id, env.token2)).items.map((x) => x.kind);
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
            const n = (await notes(id)).items.find((x) => x.kind === NotificationKind.KUDOS);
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

      describe('league', () => {
        const SLOW = 120_000;
        // A short, sparse track the solver finishes fast.
        const track = (lat: number) =>
          straight(
            { t: Date.UTC(2026, 6, 15, 10), lat, lon: 11.1, alt: 1500 },
            { headingDeg: 90, speed: 10, climb: 0, duration: 1800, dt: 60 }
          );

        /** Shares a flight with a track with the club. Returns its club key and its fixes. */
        async function shareTrack(clubId: string, token: string, o: { lat?: number; date?: string } = {}) {
          const flight = newId();
          const fixes = track(o.lat ?? 47.5);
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
          await put(flight, data, {}, undefined, token);
          await as(token).sync.putFixes({
            flightId: flight,
            fixes: fixes.map((f) => ({ time: f.t, lat: f.lat, lon: f.lon, alt: f.alt }))
          });
          const key = (await feed(clubId, '', token)).items.find((f) => summaryOf(f).tag === flight)?.key ?? '';
          return { key, fixes };
        }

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
              expect(r.entries).toHaveLength(1);
              return r;
            });
            expect(board.entries[0]).toMatchObject({ rank: 1, keys: [key], pilot: { id: other } });
            expect(board.entries[0].points).toBeCloseTo(points, 1);
            expect(board.analysisVersion).not.toBe('');

            const other2025 = await as().league.getLeaderboard({ clubId: id, league: 'XContest', season: 2025 });
            expect(other2025.entries).toEqual([]);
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

            const days = await eventually(async () => {
              const r = await as().feed.listFlyDays({ clubId: id });
              expect(r.flyDays.flatMap((d) => d.keys)).toHaveLength(3);
              return r.flyDays;
            });
            expect(days.map((d) => [d.date, [...d.keys].sort()])).toEqual([
              ['2026-07-16', [c.key]],
              ['2026-07-15', [a.key, b.key].sort()]
            ]);
            expect(days[1].site).toBe('Contract Hill');
            // Two pilots flew the first day, one the second.
            expect(days.map((d) => d.pilotCount)).toEqual([1, 2]);
          },
          SLOW
        );

        it(
          'lists the badges a member reached',
          async (ctx) => {
            needTwo(ctx, Feature.BADGES);

            const { id, other } = await club();
            const { key } = await shareTrack(id, env.token2!);

            const badges = await eventually(async () => {
              const r = await as().league.listPilotBadges({ clubId: id, userId: other });
              expect(r.badges.find((x) => x.id === 'sites')).toBeDefined();
              return r;
            });
            expect(badges.badges.find((x) => x.id === 'sites')).toMatchObject({ tier: 'bronze', value: 1, key });
            expect(badges.analysisVersion).not.toBe('');
            await fails(as().league.listPilotBadges({ clubId: id, userId: `${prefix}-nobody` }), Code.NotFound);
          },
          SLOW
        );
      });
    });
  });
}
