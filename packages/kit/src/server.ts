// The core of the Connect sync server. Tests run it in memory, and a Node entry point can serve it for self-hosting.
// It keeps all state in a `Store`, the default one lives in memory. Only password sign in of one fixed account and a
// sign up that gives a fixed token are there. OAuth, CORS and most optional features are left out on purpose, so
// their RPCs answer UNIMPLEMENTED. Club applications, club tags and the league are opt-in, so the contract suite
// covers them.
import { create } from '@bufbuild/protobuf';
import { timestampDate, timestampFromDate } from '@bufbuild/protobuf/wkt';
import { Code, ConnectError, type ConnectRouter, createConnectRouter, type HandlerContext } from '@connectrpc/connect';
import { createFetchHandler } from '@connectrpc/connect/protocol';
import type { ScoredFlight } from '@linogics/updraft-analysis/club/league';
import { BUILTIN_LEAGUES } from '@linogics/updraft-analysis/xc/builtinLeagues';

import {
  addUser,
  dropSessions,
  EMAIL_PATTERN,
  emailKey,
  hashPassword,
  MIN_PASSWORD,
  newToken,
  type UserRow,
  verifyPassword
} from './accounts.ts';
import { CURSOR_EXPIRED, ErrorInfoSchema, QuotaFailureSchema } from './details.ts';
import { AccountService } from './gen/updraft/v1alpha1/account_pb.js';
import { AuthService } from './gen/updraft/v1alpha1/auth_pb.js';
import { ClubService, Role } from './gen/updraft/v1alpha1/club_pb.js';
import { FeedService } from './gen/updraft/v1alpha1/feed_pb.js';
import { LeagueService } from './gen/updraft/v1alpha1/league_pb.js';
import { Feature, MetaService } from './gen/updraft/v1alpha1/meta_pb.js';
import { Collection, type Fix, type Item, ItemSchema, SyncService } from './gen/updraft/v1alpha1/sync_pb.js';
import { memoryStore, type Store, type StoreMap } from './store.ts';

export interface MemoryServerOptions {
  /** Maps a bearer token to an account id. */
  tokens: Record<string, string>;
  /** Clubs by id, each with the account ids that are members. The first member owns the club. */
  clubs?: Record<string, { name: string; members: string[] }>;
  /** Turns on password sign in for one account. The token must be one of `tokens`. */
  password?: { identity: string; password: string; token: string; name?: string };
  /** Turns on sign up. With `accounts` it is `true`, else every valid sign up gets this token, one of `tokens`. */
  signup?: { token: string } | true;
  /** Real accounts in the store: scrypt passwords and random session tokens. `tokens` and `password` still work beside it. */
  accounts?: boolean;
  /** Numbers the versions and cursors from the clock, so none repeats after a restore from a backup. */
  clock?: boolean;
  /** Turns on FEATURE_CLUB_APPLICATIONS and FEATURE_CLUB_TAGS. */
  clubExtras?: boolean;
  /** Turns on FEATURE_USAGE and the account limits. 0 or missing means no limit. */
  limits?: { storageBytes?: number; flights?: number };
  /** Turns on FEATURE_LEAGUE, FEATURE_FLY_DAYS and FEATURE_BADGES. Scores are computed when asked for. */
  league?: boolean;
  /** Where the state lives. Defaults to a fresh in-memory store. */
  store?: Store;
}

interface Stored {
  id: string;
  version: string;
  deleted: boolean;
  data: Uint8Array;
  times: Record<string, number>;
}

interface Original {
  content: Uint8Array;
  contentType: string;
  name: string;
}

interface ClubEntry {
  key: string;
  owner: string;
  flight: string;
  seq: number;
  deleted: boolean;
  summary: Uint8Array;
  hasTrack: boolean;
  allowOriginal: boolean;
  tags: string[];
}

interface Application {
  id: string;
  account: string;
  answers: string[];
  created: Date;
}

interface MemoryClub {
  id: string;
  name: string;
  description: string;
  questions: string[];
  members: Map<string, Role>;
  invites: Map<string, { token: string; expire: Date }>;
  entries: ClubEntry[];
  seq: number;
  applications: Application[];
  tags: string[];
}

const LIMITS = { maxPage: 100, maxItemBytes: 1_000_000, maxTrackBytes: 5_000_000 };
const INVITE_MS = 7 * 24 * 3600 * 1000;
const INVITE_MAX_MS = 30 * 24 * 3600 * 1000;
const decoder = new TextDecoder();
const EXPORT_CHUNK = 64 * 1024;
const FIX_BYTES = 32;

const fail = (code: Code, message: string) => new ConnectError(message, code);
const toPb = (s: Stored): Item => create(ItemSchema, s);
const conflict = (code: Code, s: Stored) =>
  new ConnectError('Version conflict', code, undefined, [{ desc: ItemSchema, value: toPb(s) }]);

const expired = () =>
  new ConnectError('Unknown cursor', Code.InvalidArgument, undefined, [
    { desc: ErrorInfoSchema, value: create(ErrorInfoSchema, { reason: CURSOR_EXPIRED, domain: 'updraft' }) }
  ]);

function isCounter(cursor: string, max: number) {
  return cursor === '' || (/^[0-9]+$/.test(cursor) && Number(cursor) <= max);
}

/** The routes of the core services. Register them on a router, or use `createMemoryServer` for a fetch handler. */
export function memoryRoutes(options: MemoryServerOptions): (router: ConnectRouter) => void {
  const store = options.store ?? memoryStore();
  const clubs = store.map<MemoryClub>('clubs');
  for (const [id, c] of Object.entries(options.clubs ?? {})) {
    const members = new Map(c.members.map((m, i) => [m, i === 0 ? Role.OWNER : Role.MEMBER]));
    clubs.set(id, {
      id,
      name: c.name,
      description: '',
      questions: [],
      members,
      invites: new Map(),
      entries: [],
      seq: 0,
      applications: [],
      tags: []
    });
  }

  const extras = options.clubExtras === true;

  // One counter for each account orders its writes. Its value is the cursor and the version.
  const counters = store.map<number>('counters');
  const items = store.map<Stored & { seq: number }>('items');
  const originals = store.map<Original>('originals');
  const fixes = store.map<Fix[]>('fixes');
  // Only a name the pilot set. The email is kept apart and never shown.
  const names = store.map<string>('names');
  const accountEmails = store.map<string>('accountEmails');
  const revoked = store.map<true>('revoked');
  const emails = store.map<true>('emails');
  // The last number given for club, invite, key and application ids.
  const ids = store.map<number>('ids');

  const users = store.map<UserRow>('users');
  const sessions = store.map<string>('sessions');
  // Spec rule for a number that must never repeat: max(last + 1, now in microseconds).
  // Checked against a missing user, so a wrong email costs one scrypt like a wrong password.
  const dummyHash = options.accounts ? hashPassword('') : '';
  const after = (last: number) => Math.max(last + 1, options.clock ? Date.now() * 1000 : 0);

  const nextId = (kind: string) => {
    const n = after(ids.get(kind) ?? 0);
    ids.set(kind, n);
    return n;
  };

  const next = (account: string) => {
    const n = after(counters.get(account) ?? 0);
    counters.set(account, n);
    return n;
  };

  const itemKey = (account: string, collection: Collection, id: string) => `${account}/${collection}/${id}`;
  const fileKey = (account: string, flight: string) => `${account}/${flight}`;
  const nameOf = (account: string) => names.get(account) ?? '';
  const user = (account: string) => ({ id: account, name: nameOf(account) });

  function who(ctx: HandlerContext): string {
    const token = /^Bearer (.+)$/.exec(ctx.requestHeader.get('authorization') ?? '')?.[1];
    const account = token && (sessions.get(token) ?? (revoked.has(token) ? undefined : options.tokens[token]));
    if (!account) throw fail(Code.Unauthenticated, 'Sign in first');
    return account;
  }

  const roleOf = (c: MemoryClub, account: string) => c.members.get(account) ?? Role.UNSPECIFIED;

  function club(account: string, id: string): MemoryClub {
    const c = clubs.get(id);
    if (!c || !c.members.get(account)) throw fail(Code.NotFound, 'Not found');
    return c;
  }

  const extra = () => {
    if (!extras) throw fail(Code.Unimplemented, 'Not offered');
  };

  const leagueOn = () => {
    if (!options.league) throw fail(Code.Unimplemented, 'Not offered');
  };

  // Loaded on first use. The solver changes built-in prototypes, which breaks fake IndexedDB in tests without a league.
  const analysis = () => import('@linogics/updraft-analysis');

  // By club, entry key, entry version, track length and league, so a new track or share scores again.
  const scored = new Map<string, ScoredFlight>();

  /** The shared flights of a club that have a track, scored with `league`. */
  /** The club entries with a track, as flights of the analysis package. */
  function* entryFlights(c: MemoryClub) {
    for (const e of c.entries) {
      const track = fixes.get(fileKey(e.owner, e.flight));
      const item = items.get(itemKey(e.owner, Collection.FLIGHTS, e.flight));
      if (e.deleted || !e.hasTrack || !track?.length || !item) continue;

      const d = item.deleted ? {} : (JSON.parse(decoder.decode(item.data)) as Record<string, unknown>);
      const text = (v: unknown) => (typeof v === 'string' ? v : null);
      const flight = {
        id: e.flight,
        sourceName: text(d.sourceName) ?? '',
        pilot: text(d.pilot) ?? '',
        glider: text(d.glider),
        site: text(d.site),
        date: text(d.date) ?? '',
        fixes: track.map((f) => ({ t: f.time, lat: f.lat, lon: f.lon, alt: f.alt }))
      };
      yield { e, flight, cacheKey: `${c.id}/${e.key}/${e.seq}/${track.length}` };
    }
  }

  async function scoredFlights(c: MemoryClub, league: string): Promise<ScoredFlight[]> {
    const out: ScoredFlight[] = [];
    for (const { e, flight, cacheKey: base } of entryFlights(c)) {
      const cacheKey = `${base}/${league}`;
      let found = scored.get(cacheKey);
      if (!found) {
        try {
          const { scoreSharedFlight } = await analysis();
          found = { key: e.key, owner: e.owner, ...(await scoreSharedFlight(flight, league)) };
        } catch (err) {
          // A flight that cannot be scored is left out, it must not break the league of the whole club.
          console.warn(`Could not score ${e.key}`, err);
          continue;
        }

        scored.set(cacheKey, found);
      }

      out.push(found);
    }

    return out;
  }

  const admin = (account: string, id: string) => {
    const c = club(account, id);
    if (roleOf(c, account) === Role.MEMBER) throw fail(Code.PermissionDenied, 'Admins only');
    return c;
  };

  const clubPb = (c: MemoryClub, account: string) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    role: roleOf(c, account),
    questions: c.questions
  });

  function openSession(id: string, name: string) {
    const token = newToken();
    sessions.set(token, id);
    return { session: { token, user: { id, name } } };
  }

  const sessionOf = (account: string, name: string) => ({
    session: {
      token: Object.keys(options.tokens).find((t) => options.tokens[t] === account) ?? '',
      user: { id: account, name }
    }
  });

  // Unshares the flights of a pilot in a club, for a removal, a leave and an account delete.
  function dropEntries(c: MemoryClub, owner: string) {
    for (const e of c.entries) {
      if (e.owner !== owner || e.deleted) continue;
      e.deleted = true;
      e.seq = c.seq = after(c.seq);
    }
  }

  function syncEntries(account: string, id: string, item: Stored) {
    const data = (item.deleted ? {} : JSON.parse(decoder.decode(item.data))) as {
      clubs?: string[];
      club?: object;
      hasTrack?: boolean;
      allowOriginal?: boolean;
      tags?: string[];
    };
    const shared = data.clubs ?? [];

    for (const c of clubs.values()) {
      const wanted = c.members.has(account) && shared.includes(c.id);
      let entry = c.entries.find((e) => e.owner === account && e.flight === id);
      if (!entry && !wanted) continue;

      entry ??=
        c.entries[
          c.entries.push({
            key: `k${nextId('key')}`,
            owner: account,
            flight: id,
            seq: 0,
            deleted: true,
            summary: new Uint8Array(),
            hasTrack: false,
            allowOriginal: false,
            tags: []
          }) - 1
        ];
      entry.seq = c.seq = after(c.seq);
      entry.deleted = !wanted;
      entry.summary = wanted && data.club ? new TextEncoder().encode(JSON.stringify(data.club)) : new Uint8Array();
      entry.hasTrack = wanted && data.hasTrack === true;
      entry.allowOriginal = wanted && data.allowOriginal === true;
      entry.tags = wanted && extras && Array.isArray(data.tags) ? data.tags.filter((t) => typeof t === 'string') : [];
      clubs.set(c.id, c);
    }
  }

  function usageOf(account: string) {
    let storageBytes = 0;
    let flights = 0;
    for (const [k, v] of items) {
      if (!k.startsWith(`${account}/`)) continue;
      storageBytes += v.data.length;
      if (k.startsWith(`${account}/${Collection.FLIGHTS}/`) && !v.deleted) flights++;
    }

    for (const [k, v] of originals) if (k.startsWith(`${account}/`)) storageBytes += v.content.length;
    for (const [k, v] of fixes) if (k.startsWith(`${account}/`)) storageBytes += v.length * FIX_BYTES;
    return { storageBytes, flights };
  }

  // Writes that would pass a limit answer RESOURCE_EXHAUSTED. Reads and deletes still work.
  function quota(account: string, addBytes: number, newFlight = false) {
    const { storageBytes, flights } = options.limits ?? {};
    const used = usageOf(account);
    const over = (subject: string, limit: number | undefined, value: number) => {
      if (!limit || value <= limit) return;
      throw new ConnectError('Account limit reached', Code.ResourceExhausted, undefined, [
        {
          desc: QuotaFailureSchema,
          value: create(QuotaFailureSchema, { violations: [{ subject, description: `Over the limit of ${limit}` }] })
        }
      ]);
    };

    over('storage_bytes', storageBytes, used.storageBytes + addBytes);
    over('flights', flights, used.flights + (newFlight ? 1 : 0));
  }

  const itemRef = (collection: Collection, id: string) => {
    if (collection === Collection.PREFS && id !== 'account') {
      throw fail(Code.InvalidArgument, 'The prefs item has the id account');
    }
  };

  // The app backup file of the account, see AccountService.ExportAccount.
  function exportJson(account: string): string {
    const rows = (collection: Collection) =>
      [...items.entries()]
        .filter(([k, v]) => k.startsWith(`${account}/${collection}/`) && !v.deleted)
        .sort((a, b) => a[1].seq - b[1].seq)
        .map(([, v]) => ({ id: v.id, data: JSON.parse(decoder.decode(v.data)) as Record<string, unknown> }));
    const flights: object[] = [];
    const manual: object[] = [];
    for (const { id, data } of rows(Collection.FLIGHTS)) {
      const found = fixes.get(fileKey(account, id));
      if (data.hasTrack !== true || !found) manual.push({ ...data, id, hasTrack: false, manual: true });
      else flights.push({ ...data, id, fixes: found.map((f) => ({ t: f.time, lat: f.lat, lon: f.lon, alt: f.alt })) });
    }

    return JSON.stringify({
      app: 'updraft',
      version: 1,
      exportedAt: new Date().toISOString(),
      flights,
      manual,
      cameraPaths: rows(Collection.CAMERA_PATHS).flatMap((r) =>
        r.data.tracks === undefined ? [] : [{ key: r.id, tracks: r.data.tracks }]
      ),
      routes: rows(Collection.ROUTES).map((r) => ({ ...r.data, id: r.id })),
      prefs: rows(Collection.PREFS).find((r) => r.id === 'account')?.data ?? {}
    });
  }

  function pageSize(requested: number) {
    if (requested < 0 || requested > LIMITS.maxPage) throw fail(Code.InvalidArgument, 'Bad page size');
    return requested || LIMITS.maxPage;
  }

  function* pages<T extends { seq: number }, R>(
    rows: T[],
    cursor: string,
    size: number,
    max: number,
    map: (r: T[], c: string) => R
  ) {
    if (!isCounter(cursor, max)) throw expired();

    const found = rows.filter((r) => r.seq > Number(cursor || 0)).sort((a, b) => a.seq - b.seq);
    for (let i = 0; i < found.length; i += size) {
      const chunk = found.slice(i, i + size);
      yield map(chunk, String(chunk[chunk.length - 1].seq));
    }
  }

  function flightOf(account: string, id: string) {
    const flight = items.get(itemKey(account, Collection.FLIGHTS, id));
    if (!flight || flight.deleted) throw fail(Code.NotFound, 'No such flight');
  }

  function clubEntry(account: string, clubId: string, key: string) {
    const entry = club(account, clubId).entries.find((e) => e.key === key && !e.deleted);
    if (!entry) throw fail(Code.NotFound, 'Not found');
    return entry;
  }

  return (router) => {
    router.service(MetaService, {
      getCapabilities: () => ({
        auth: { password: !!options.password || !!options.accounts, signup: !!options.signup, oauth: [] },
        features: [
          ...(options.clubs ? [Feature.CLUBS] : []),
          ...(extras ? [Feature.CLUB_APPLICATIONS, Feature.CLUB_TAGS] : []),
          ...(options.limits ? [Feature.USAGE] : []),
          ...(options.league ? [Feature.LEAGUE, Feature.FLY_DAYS, Feature.BADGES] : [])
        ],
        limits: { ...LIMITS, maxItemBytes: BigInt(LIMITS.maxItemBytes), maxTrackBytes: BigInt(LIMITS.maxTrackBytes) }
      })
    });

    router.service(AuthService, {
      signIn(req) {
        if (options.accounts) {
          const user = users.get(emailKey(req.email));
          const ok = verifyPassword(req.password, user?.hash ?? dummyHash);
          if (user && ok) return openSession(user.id, nameOf(user.id));
        }

        const p = options.password;
        if (!p || req.email !== p.identity || req.password !== p.password) {
          throw fail(Code.Unauthenticated, 'Wrong email or password');
        }

        const account = options.tokens[p.token];
        if (p.name) names.set(account, p.name);
        accountEmails.set(account, p.identity);
        revoked.delete(p.token);
        return sessionOf(account, nameOf(account));
      },
      signUp(req) {
        if (!options.signup) throw fail(Code.PermissionDenied, 'Sign up is off');

        if (!EMAIL_PATTERN.test(req.email) || req.password.length < MIN_PASSWORD) {
          throw fail(Code.InvalidArgument, 'Invalid email or password');
        }

        if (options.accounts) {
          if (users.has(emailKey(req.email))) throw fail(Code.AlreadyExists, 'This email is taken');
          return openSession(addUser(store, req.email, req.password), '');
        }

        if (emails.has(req.email) || req.email === options.password?.identity) {
          throw fail(Code.AlreadyExists, 'This email is taken');
        }

        emails.set(req.email, true);
        if (options.signup === true) throw fail(Code.PermissionDenied, 'Sign up is off');
        const account = options.tokens[options.signup.token];
        names.delete(account);
        accountEmails.set(account, req.email);
        revoked.delete(options.signup.token);
        return sessionOf(account, '');
      },
      signOut(_req, ctx) {
        who(ctx);
        const token = /^Bearer (.+)$/.exec(ctx.requestHeader.get('authorization') ?? '')?.[1] ?? '';
        if (!sessions.delete(token)) revoked.set(token, true);
        return {};
      }
    });

    router.service(SyncService, {
      // eslint-disable-next-line @typescript-eslint/require-await -- a stream implementation is an async generator
      async *listChanges(req, ctx) {
        const account = who(ctx);
        const size = pageSize(req.pageSize);
        const rows = [...items.entries()]
          .filter(([k]) => k.startsWith(`${account}/${req.collection}/`))
          .map(([, v]) => v);
        yield* pages(rows, req.cursor, size, counters.get(account) ?? 0, (chunk, cursor) => ({
          items: chunk.map(toPb),
          cursor
        }));
      },
      getItem(req, ctx) {
        const account = who(ctx);
        itemRef(req.collection, req.id);
        const cur = items.get(itemKey(account, req.collection, req.id));
        if (!cur) throw fail(Code.NotFound, 'Not found');
        return { item: toPb(cur) };
      },
      putItem(req, ctx) {
        const account = who(ctx);
        if (
          req.collection === Collection.UNSPECIFIED ||
          !Collection[req.collection] ||
          req.id.length < 1 ||
          req.id.length > 200
        ) {
          throw fail(Code.InvalidArgument, 'Bad collection or id');
        }

        itemRef(req.collection, req.id);

        if (req.data.length > LIMITS.maxItemBytes) throw fail(Code.InvalidArgument, 'Too large');

        let body: unknown;
        try {
          body = JSON.parse(decoder.decode(req.data));
        } catch {
          throw fail(Code.InvalidArgument, 'Invalid JSON');
        }

        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          throw fail(Code.InvalidArgument, 'Expected an object');
        }

        const key = itemKey(account, req.collection, req.id);
        const cur = items.get(key);
        const cond = req.precondition?.kind;
        if (cond?.case === 'create' && cur) throw conflict(Code.AlreadyExists, cur);

        if (cond?.case === 'version') {
          if (!cur) throw fail(Code.NotFound, 'Not found');
          if (cur.version !== cond.value) throw conflict(Code.FailedPrecondition, cur);
        }

        if (!cond || (cond.case === 'create' && !cond.value)) throw fail(Code.InvalidArgument, 'Send a precondition');

        quota(
          account,
          req.data.length - (cur?.data.length ?? 0),
          req.collection === Collection.FLIGHTS && (!cur || cur.deleted)
        );
        const seq = next(account);
        const stored = { id: req.id, version: String(seq), deleted: false, data: req.data, times: req.times, seq };
        items.set(key, stored);
        if (req.collection === Collection.FLIGHTS) syncEntries(account, req.id, stored);
        return { version: stored.version };
      },
      deleteItem(req, ctx) {
        const account = who(ctx);
        itemRef(req.collection, req.id);
        const key = itemKey(account, req.collection, req.id);
        const cur = items.get(key);
        if (!cur) throw fail(Code.NotFound, 'Not found');
        if (cur.version !== req.version) throw conflict(Code.FailedPrecondition, cur);

        const seq = next(account);
        const tomb = { id: req.id, version: String(seq), deleted: true, data: new Uint8Array(), times: {}, seq };
        items.set(key, tomb);
        originals.delete(fileKey(account, req.id));
        fixes.delete(fileKey(account, req.id));
        if (req.collection === Collection.FLIGHTS) syncEntries(account, req.id, tomb);
        return { version: tomb.version };
      },
      putOriginal(req, ctx) {
        const account = who(ctx);
        flightOf(account, req.flightId);
        if (originals.has(fileKey(account, req.flightId))) throw fail(Code.AlreadyExists, 'Already there');
        if (req.content.length > LIMITS.maxTrackBytes) throw fail(Code.InvalidArgument, 'Too large');

        quota(account, req.content.length);
        originals.set(fileKey(account, req.flightId), req);
        return {};
      },
      getOriginal(req, ctx) {
        const file = originals.get(fileKey(who(ctx), req.flightId));
        if (!file) throw fail(Code.NotFound, 'No original');
        return file;
      },
      putFixes(req, ctx) {
        const account = who(ctx);
        flightOf(account, req.flightId);
        if (!req.fixes.length) throw fail(Code.InvalidArgument, 'Send at least one fix');
        if (fixes.has(fileKey(account, req.flightId))) throw fail(Code.AlreadyExists, 'Already there');

        quota(account, req.fixes.length * FIX_BYTES);
        fixes.set(fileKey(account, req.flightId), req.fixes);
        return {};
      },
      getFixes(req, ctx) {
        const found = fixes.get(fileKey(who(ctx), req.flightId));
        if (!found) throw fail(Code.NotFound, 'No fixes');
        return { fixes: found };
      }
    });

    router.service(ClubService, {
      listClubs(_req, ctx) {
        const account = who(ctx);
        return { clubs: [...clubs.values()].filter((c) => c.members.has(account)).map((c) => clubPb(c, account)) };
      },
      createClub(req, ctx) {
        const account = who(ctx);
        if (!req.name) throw fail(Code.InvalidArgument, 'A club needs a name');

        const c: MemoryClub = {
          id: `club-new-${nextId('club')}`,
          name: req.name,
          description: req.description,
          // A server without applications stores no questions.
          questions: extras ? req.questions : [],
          members: new Map([[account, Role.OWNER]]),
          invites: new Map(),
          entries: [],
          seq: 0,
          applications: [],
          tags: []
        };
        clubs.set(c.id, c);
        return { club: clubPb(c, account) };
      },
      updateClub(req, ctx) {
        const c = admin(who(ctx), req.clubId);
        if (!req.name) throw fail(Code.InvalidArgument, 'A club needs a name');

        c.name = req.name;
        c.description = req.description;
        if (extras) c.questions = req.questions;
        clubs.set(c.id, c);
        return { club: clubPb(c, who(ctx)) };
      },
      deleteClub(req, ctx) {
        const account = who(ctx);
        const c = club(account, req.clubId);
        if (roleOf(c, account) !== Role.OWNER) throw fail(Code.PermissionDenied, 'Owner only');
        clubs.delete(c.id);
        return {};
      },
      createInvite(req, ctx) {
        const c = admin(who(ctx), req.clubId);
        const now = Date.now();
        const asked = req.expireTime ? timestampDate(req.expireTime).getTime() : now + INVITE_MS;
        if (asked <= now) throw fail(Code.InvalidArgument, 'Expiry is in the past');

        const id = String(nextId('invite'));
        const token = `invite-${id}`;
        const expire = new Date(Math.min(asked, now + INVITE_MAX_MS));
        c.invites.set(id, { token, expire });
        clubs.set(c.id, c);
        return { invite: { id, token, expireTime: timestampFromDate(expire) } };
      },
      listInvites(req, ctx) {
        const c = admin(who(ctx), req.clubId);
        const open = [...c.invites].filter(([, i]) => i.expire.getTime() > Date.now());
        return {
          invites: open.reverse().map(([id, i]) => ({ id, token: '', expireTime: timestampFromDate(i.expire) }))
        };
      },
      revokeInvite(req, ctx) {
        const c = admin(who(ctx), req.clubId);
        if (!c.invites.delete(req.id)) throw fail(Code.NotFound, 'Not found');
        clubs.set(c.id, c);
        return {};
      },
      getInvite(req, ctx) {
        const account = who(ctx);
        const c = findInvite(req.token);
        return {
          clubName: c.name,
          clubDescription: c.description,
          questions: c.questions,
          clubId: c.members.has(account) ? c.id : ''
        };
      },
      joinClub(req, ctx) {
        const account = who(ctx);
        const c = findInvite(req.token);
        if (c.members.has(account) || !c.questions.length) {
          if (!c.members.has(account)) {
            c.members.set(account, Role.MEMBER);
            clubs.set(c.id, c);
          }

          return { result: { case: 'club', value: clubPb(c, account) } };
        }

        if (req.answers.length !== c.questions.length) throw fail(Code.InvalidArgument, 'One answer per question');

        // A second application replaces the first.
        c.applications = c.applications.filter((a) => a.account !== account);
        const id = `application-${nextId('application')}`;
        c.applications.push({ id, account, answers: req.answers, created: new Date() });
        clubs.set(c.id, c);
        return { result: { case: 'applicationId', value: id } };
      },
      listApplications(req, ctx) {
        extra();
        const c = admin(who(ctx), req.clubId);
        return {
          applications: c.applications.map((a) => ({
            id: a.id,
            pilot: user(a.account),
            questions: c.questions,
            answers: a.answers,
            createTime: timestampFromDate(a.created)
          }))
        };
      },
      acceptApplication(req, ctx) {
        extra();
        const c = admin(who(ctx), req.clubId);
        const a = takeApplication(c, req.applicationId);
        if (!c.members.has(a.account)) c.members.set(a.account, Role.MEMBER);
        clubs.set(c.id, c);
        return {};
      },
      rejectApplication(req, ctx) {
        extra();
        takeApplication(admin(who(ctx), req.clubId), req.applicationId);
        return {};
      },
      listMembers(req, ctx) {
        const c = club(who(ctx), req.clubId);
        return { members: [...c.members].map(([account, role]) => ({ pilot: user(account), role })) };
      },
      setRole(req, ctx) {
        const c = admin(who(ctx), req.clubId);
        if (req.role !== Role.MEMBER && req.role !== Role.ADMIN) throw fail(Code.InvalidArgument, 'Bad role');
        if (!c.members.has(req.userId)) throw fail(Code.NotFound, 'Not a member');
        if (c.members.get(req.userId) === Role.OWNER) throw fail(Code.PermissionDenied, 'The owner keeps the role');

        c.members.set(req.userId, req.role);
        clubs.set(c.id, c);
        return {};
      },
      removeMember(req, ctx) {
        const c = admin(who(ctx), req.clubId);
        if (!c.members.has(req.userId)) throw fail(Code.NotFound, 'Not a member');
        if (c.members.get(req.userId) === Role.OWNER) throw fail(Code.PermissionDenied, 'The owner stays');

        c.members.delete(req.userId);
        dropEntries(c, req.userId);
        clubs.set(c.id, c);
        return {};
      },
      leaveClub(req, ctx) {
        const account = who(ctx);
        const c = club(account, req.clubId);
        if (roleOf(c, account) === Role.OWNER) throw fail(Code.FailedPrecondition, 'Transfer the club first');

        c.members.delete(account);
        dropEntries(c, account);
        clubs.set(c.id, c);
        return {};
      },
      transferOwnership(req, ctx) {
        const account = who(ctx);
        const c = club(account, req.clubId);
        if (roleOf(c, account) !== Role.OWNER) throw fail(Code.PermissionDenied, 'Owner only');

        if (!c.members.has(req.userId) || req.userId === account) {
          throw fail(Code.InvalidArgument, 'Pick another member');
        }

        c.members.set(req.userId, Role.OWNER);
        c.members.set(account, Role.ADMIN);
        clubs.set(c.id, c);
        return {};
      },
      listClubTags(req, ctx) {
        extra();
        return { tags: club(who(ctx), req.clubId).tags.map((name) => ({ name })) };
      },
      putClubTag(req, ctx) {
        extra();
        const c = admin(who(ctx), req.clubId);
        if (req.name.length < 1 || req.name.length > 100) throw fail(Code.InvalidArgument, 'A tag is 1 to 100 bytes');

        if (req.previousName && req.previousName !== req.name) {
          const i = c.tags.indexOf(req.previousName);
          if (i < 0) throw fail(Code.NotFound, 'Not found');
          if (c.tags.includes(req.name)) throw fail(Code.AlreadyExists, 'Tag exists');
          c.tags[i] = req.name;
        } else if (!c.tags.includes(req.name)) {
          c.tags.push(req.name);
        }

        clubs.set(c.id, c);
        return {};
      },
      deleteClubTag(req, ctx) {
        extra();
        const c = admin(who(ctx), req.clubId);
        if (!c.tags.includes(req.name)) throw fail(Code.NotFound, 'Not found');
        c.tags = c.tags.filter((t) => t !== req.name);
        clubs.set(c.id, c);
        return {};
      }
    });

    router.service(FeedService, {
      // eslint-disable-next-line @typescript-eslint/require-await -- a stream implementation is an async generator
      async *listClubFlights(req, ctx) {
        const account = who(ctx);
        const c = club(account, req.clubId);
        const size = pageSize(req.pageSize);
        yield* pages(c.entries, req.cursor, size, c.seq, (chunk, cursor) => ({
          flights: chunk.map((e) => ({
            key: e.key,
            ownerId: e.owner,
            mine: e.owner === account,
            version: String(e.seq),
            deleted: e.deleted,
            ...(e.deleted
              ? {}
              : { summary: e.summary, hasTrack: e.hasTrack, allowOriginal: e.allowOriginal, tags: e.tags })
          })),
          cursor
        }));
      },
      getClubFixes(req, ctx) {
        const e = clubEntry(who(ctx), req.clubId, req.key);
        const found = fixes.get(fileKey(e.owner, e.flight));
        if (!found) throw fail(Code.NotFound, 'No fixes');
        return { fixes: found };
      },
      getClubOriginal(req, ctx) {
        const e = clubEntry(who(ctx), req.clubId, req.key);
        if (!e.allowOriginal) throw fail(Code.PermissionDenied, 'The owner did not allow the original');

        const file = originals.get(fileKey(e.owner, e.flight));
        if (!file) throw fail(Code.NotFound, 'No original');
        return file;
      },
      async listFlyDays(req, ctx) {
        leagueOn();
        const c = club(who(ctx), req.clubId);
        const size = pageSize(req.pageSize);
        if (req.pageToken && !/^[0-9]+$/.test(req.pageToken)) throw fail(Code.InvalidArgument, 'Bad page token');

        const start = Number(req.pageToken || 0);

        // Fly days need the takeoff and the date only, never a solve.
        const { flyDays, takeoffOf } = await analysis();
        const days = flyDays(
          [...entryFlights(c)].map(({ e, flight }) => ({ key: e.key, owner: e.owner, ...takeoffOf(flight) }))
        );
        const end = start + size;
        return { flyDays: days.slice(start, end), nextPageToken: end < days.length ? String(end) : '' };
      }
    });

    router.service(LeagueService, {
      async getLeaderboard(req, ctx) {
        leagueOn();
        const c = club(who(ctx), req.clubId);
        if (!BUILTIN_LEAGUES.some((l) => l.id === req.league)) throw fail(Code.InvalidArgument, 'Unknown league');

        const { ANALYSIS_VERSION, leaderboard } = await analysis();
        const rows = leaderboard(await scoredFlights(c, req.league), req.season);
        return {
          entries: rows.map(({ owner, ...r }) => ({ ...r, pilot: user(owner) })),
          analysisVersion: ANALYSIS_VERSION
        };
      },
      async listPilotBadges(req, ctx) {
        leagueOn();
        const c = club(who(ctx), req.clubId);
        if (!c.members.has(req.userId)) throw fail(Code.NotFound, 'Not found');

        const { ANALYSIS_VERSION, BADGE_LEAGUE, pilotBadges } = await analysis();
        const mine = (await scoredFlights(c, BADGE_LEAGUE)).filter((f) => f.owner === req.userId);
        return { badges: pilotBadges(mine), analysisVersion: ANALYSIS_VERSION };
      }
    });

    router.service(AccountService, {
      // eslint-disable-next-line @typescript-eslint/require-await -- a stream implementation is an async generator
      async *exportAccount(_req, ctx) {
        const bytes = new TextEncoder().encode(exportJson(who(ctx)));
        for (let i = 0; i < bytes.length; i += EXPORT_CHUNK) yield { chunk: bytes.slice(i, i + EXPORT_CHUNK) };
      },
      getUsage(_req, ctx) {
        const account = who(ctx);
        if (!options.limits) throw fail(Code.Unimplemented, 'Not offered');
        const used = usageOf(account);
        return {
          storageBytes: BigInt(used.storageBytes),
          storageLimitBytes: BigInt(options.limits.storageBytes ?? 0),
          flights: BigInt(used.flights),
          flightsLimit: BigInt(options.limits.flights ?? 0)
        };
      },
      deleteAccount(req, ctx) {
        const account = who(ctx);
        if (emailKey(req.confirmEmail) !== emailKey(accountEmails.get(account) ?? '')) {
          throw fail(Code.InvalidArgument, 'Wrong email');
        }

        if ([...clubs.values()].some((c) => c.members.get(account) === Role.OWNER)) {
          throw fail(Code.FailedPrecondition, 'Transfer or delete your clubs first');
        }

        for (const c of clubs.values()) {
          if (c.members.delete(account)) {
            dropEntries(c, account);
            clubs.set(c.id, c);
          }
        }

        for (const map of [items, originals, fixes] as StoreMap<unknown>[]) {
          for (const k of map.keys()) if (k.startsWith(`${account}/`)) map.delete(k);
        }

        const email = accountEmails.get(account);
        if (email && users.get(email)?.id === account) users.delete(email);
        dropSessions(store, account);
        revoked.set(Object.keys(options.tokens).find((t) => options.tokens[t] === account) ?? '', true);
        return {};
      }
    });

    function takeApplication(c: MemoryClub, id: string): Application {
      const a = c.applications.find((x) => x.id === id);
      if (!a) throw fail(Code.NotFound, 'Not found');
      c.applications = c.applications.filter((x) => x !== a);
      clubs.set(c.id, c);
      return a;
    }

    function findInvite(token: string): MemoryClub {
      const c = [...clubs.values()].find((x) =>
        [...x.invites.values()].some((i) => i.token === token && i.expire.getTime() > Date.now())
      );
      if (!c) throw fail(Code.NotFound, 'Not found');
      return c;
    }
  };
}

/** The same server as a fetch handler, for a test that wants the real wire format. */
export const createMemoryServer = (options: MemoryServerOptions) => fetchHandler(memoryRoutes(options));

/** Serves any routes as a fetch handler. */
export function fetchHandler(routes: (router: ConnectRouter) => void): (req: Request) => Promise<Response> {
  const router = createConnectRouter({ grpc: false, grpcWeb: false });
  routes(router);

  return (req) => {
    const path = new URL(req.url).pathname;
    const handler = router.handlers.find((h) => path.endsWith(h.requestPath));
    if (!handler) return Promise.resolve(new Response('Not found', { status: 404 }));
    return createFetchHandler(handler)(req);
  };
}
