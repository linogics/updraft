import { timestampDate, timestampFromDate } from '@bufbuild/protobuf/wkt';
import { Code, ConnectError, createClient, type Interceptor } from '@connectrpc/connect';
import { createConnectTransport } from '@connectrpc/connect-web';

import { AccountService } from '../gen/updraft/v1alpha1/account_pb';
import { AuthService } from '../gen/updraft/v1alpha1/auth_pb';
import { ClubService, Role } from '../gen/updraft/v1alpha1/club_pb';
import { FeedService } from '../gen/updraft/v1alpha1/feed_pb';
import { LeagueService } from '../gen/updraft/v1alpha1/league_pb';
import { type Feature, MetaService } from '../gen/updraft/v1alpha1/meta_pb';
import { type Comment, NotificationChannel, NotificationKind, SocialService } from '../gen/updraft/v1alpha1/social_pb';
import { Collection as Col, type Item as ItemPb, ItemSchema, SyncService } from '../gen/updraft/v1alpha1/sync_pb';
import type { SyncCollection } from '../types';
import { solveProof } from '../proof';
import { ErrorInfoSchema, QuotaFailureSchema, retryDelayMs, RetryInfoSchema } from './retry';

export type Collection = SyncCollection;
/** The synced collections and the one item of account prefs. */
export type ItemCollection = Collection | 'prefs';
type Fields = Record<string, unknown>;
export interface Item {
  id: string;
  version: string;
  deleted: boolean;
  data?: Fields;
  times?: Record<string, number>;
}
export interface ItemWrite {
  data: Fields;
  times: Record<string, number>;
}
export interface ItemPage {
  items: Item[];
  cursor: string | null;
}
export interface Session {
  token: string;
  user: { id: string; name: string };
}
export type ClubRole = 'member' | 'admin' | 'owner';
export interface Club {
  id: string;
  name: string;
  description: string;
  /** The role of the signed in pilot. */
  role: ClubRole;
  /** Empty means an invite joins at once. */
  questions: string[];
}
export interface ClubInput {
  name: string;
  description: string;
  questions: string[];
}
export interface ClubMember {
  id: string;
  name: string;
  role: ClubRole;
}
export interface Invite {
  id: string;
  /** Empty in a list, the server keeps only the CreateInvite answer secret. */
  token: string;
  expires: Date | null;
}
export interface InviteInfo {
  name: string;
  description: string;
  questions: string[];
  /** Set when the pilot is already a member, empty otherwise. */
  clubId: string;
}
export type JoinResult = { kind: 'joined'; club: Club } | { kind: 'applied'; id: string };
export interface ClubApplication {
  id: string;
  pilot: { id: string; name: string };
  questions: string[];
  answers: string[];
}
export interface ClubFlight {
  key: string;
  owner: string;
  mine: boolean;
  version: string;
  deleted: boolean;
  hasTrack: boolean;
  /** The owner lets members download the original file. */
  allowOriginal: boolean;
  tags: string[];
  /** 0 without FEATURE_SOCIAL. */
  kudosCount: number;
  commentCount: number;
  kudosGiven: boolean;
  summary?: Fields | null;
}
export interface ClubFlightPage {
  items: ClubFlight[];
  cursor: string | null;
}
interface LeaderboardRow {
  rank: number;
  pilot: { id: string; name: string };
  points: number;
  distanceKm: number;
  /** Keys of the flights that count, best first. */
  keys: string[];
}
export interface Leaderboard {
  entries: LeaderboardRow[];
  analysisVersion: string;
}
export interface ServerBadge {
  id: string;
  tier: string;
  value: number;
  /** The club flight that set it. */
  key: string;
}
export interface PilotBadges {
  badges: ServerBadge[];
  analysisVersion: string;
}
export interface FlyDay {
  date: string;
  site: string;
  keys: string[];
  pilotCount: number;
}
export interface FlyDayPage {
  days: FlyDay[];
  /** Empty on the last page. */
  next: string;
}
export interface Usage {
  storageBytes: number;
  storageLimitBytes: number;
  flights: number;
  flightsLimit: number;
}
export type NotificationKindName = 'flight_shared' | 'comment' | 'application' | 'mention' | 'kudos';
export type ChannelName = 'push' | 'email';
export interface ClubComment {
  id: string;
  /** Null for a former member. */
  author: { id: string; name: string } | null;
  text: string;
  created: Date;
  /** Null when never edited. */
  updated: Date | null;
  mentionIds: string[];
  kudos: number;
  /** The caller gave a kudos. */
  given: boolean;
}
export interface SocialNotification {
  id: string;
  kind: NotificationKindName;
  clubId: string;
  key: string;
  /** The comment of a kudos on a comment, else empty. */
  commentId: string;
  actor: string;
  time: Date;
  read: boolean;
  /** The flight of `key` has a track. */
  hasTrack: boolean;
}
export interface CommentPage {
  items: ClubComment[];
  /** Empty on the last page. */
  next: string;
  /** The comments with the most kudos, on the first page only. */
  top: ClubComment[];
}
export interface NotificationPage {
  items: SocialNotification[];
  /** Empty on the last page. */
  next: string;
  unread: number;
}
export interface NotificationSettingEntry {
  kind: NotificationKindName;
  channel: ChannelName;
  enabled: boolean;
}
export interface SettingsData {
  channels: ChannelName[];
  settings: NotificationSettingEntry[];
}
export interface Capabilities {
  auth: {
    password: boolean;
    signup: boolean;
    oauth: { id: string; label: string }[];
    /** Sign up needs a solved puzzle. */
    proofOfWork: boolean;
    /** The page for a forgotten password. Empty when the server has none. */
    passwordResetUrl: string;
  };
  features: Feature[];
  /** Empty when the server offers no Web Push. */
  webPushPublicKey: string;
  limits: { maxPage: number; maxItemBytes: number; maxTrackBytes: number };
}
export interface SignInDiscovery {
  /** True when the address may sign in with a password. */
  password: boolean;
  /** The provider of the organization of the address. */
  provider?: { id: string; label: string };
}
/** A GPS fix as the app stores it, `t` in ms. */
export interface TrackFix {
  t: number;
  lat: number;
  lon: number;
  alt: number;
}

const MAX_TRIES = 4;
const MAX_WAIT_MS = 30_000;

export const NOT_SYNC = 'This server does not speak the updraft sync API.';

const COLLECTIONS: Record<ItemCollection, Col> = {
  prefs: Col.PREFS,
  flights: Col.FLIGHTS,
  'camera-paths': Col.CAMERA_PATHS,
  routes: Col.ROUTES,
  gliders: Col.GLIDERS
};

const COLLECTION_OF = Object.fromEntries(Object.entries(COLLECTIONS).map(([k, v]) => [v, k])) as Partial<
  Record<Col, ItemCollection>
>;

/** A change event of WatchChanges. It names the feed that changed and its newest cursor. */
export type WatchEvent =
  { collection: ItemCollection; cursor: string } | { clubId: string; cursor: string } | { notifications: true };

/** An answer the caller can act on, such as INVALID_ARGUMENT with the reason CURSOR_EXPIRED. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: Code,
    /** The google.rpc.ErrorInfo reason, when the server sent one. */
    readonly reason?: string
  ) {
    super(message);
  }
}

/** The account is over a limit of the server. Retrying does not help, the pilot has to free space. */
export class QuotaError extends ApiError {
  constructor() {
    // Plain text, callers show the translated message. This file runs in plain Node too.
    super('Server storage limit reached.', Code.ResourceExhausted);
  }
}

export interface ApiOptions {
  /** Server address, any path prefix stays. */
  url: string;
  /** The bearer token, null when signed out. */
  token?: () => string | null;
  /** Called on UNAUTHENTICATED of a signed in request. */
  onUnauthorized?: () => void;
  fetch?: typeof fetch;
  /** Replaced in tests, so a retry delay does not slow them down. */
  sleep?: (ms: number) => Promise<void>;
}

/** A write that lost the race hands back the current item, so the caller can merge. */
export type WriteResult = { ok: true; item: Item } | { ok: false; item: Item };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const decoder = new TextDecoder();
const encoder = new TextEncoder();

function jsonObject(bytes: Uint8Array): Fields | null {
  try {
    const v: unknown = JSON.parse(decoder.decode(bytes));
    return isObject(v) ? v : null;
  } catch {
    return null;
  }
}

/** The server is not trusted to match the spec, so an item is checked before anything uses it. */
function toItem(raw: ItemPb): Item | null {
  if (!raw.id || !raw.version) return null;
  if (raw.deleted) return { id: raw.id, version: raw.version, deleted: true };

  const data = jsonObject(raw.data);
  if (!data) return null;

  const times: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw.times)) if (Number.isFinite(v)) times[k] = v;
  return { id: raw.id, version: raw.version, deleted: false, data, times };
}

/** The current item that FAILED_PRECONDITION and ALREADY_EXISTS carry. */
function conflictItem(e: unknown): Item | null {
  if (!(e instanceof ConnectError) || (e.code !== Code.FailedPrecondition && e.code !== Code.AlreadyExists)) {
    return null;
  }

  const [raw] = e.findDetails(ItemSchema);
  return (raw && toItem(raw)) || null;
}

const ROLES: Partial<Record<Role, ClubRole>> = {
  [Role.MEMBER]: 'member',
  [Role.ADMIN]: 'admin',
  [Role.OWNER]: 'owner'
};
const KIND_OF: Partial<Record<NotificationKind, NotificationKindName>> = {
  [NotificationKind.FLIGHT_SHARED]: 'flight_shared',
  [NotificationKind.COMMENT]: 'comment',
  [NotificationKind.APPLICATION]: 'application',
  [NotificationKind.MENTION]: 'mention',
  [NotificationKind.KUDOS]: 'kudos'
};
const KIND_PB = Object.fromEntries(Object.entries(KIND_OF).map(([k, v]) => [v, Number(k)])) as Record<
  NotificationKindName,
  NotificationKind
>;
const CHANNEL_OF: Partial<Record<NotificationChannel, ChannelName>> = {
  [NotificationChannel.PUSH]: 'push',
  [NotificationChannel.EMAIL]: 'email'
};
const CHANNEL_PB: Record<ChannelName, NotificationChannel> = {
  push: NotificationChannel.PUSH,
  email: NotificationChannel.EMAIL
};

function toComment(c: Comment | undefined): ClubComment {
  if (!c?.id) throw new Error('The server sent an invalid comment.');
  return {
    id: c.id,
    author: c.author?.id ? { id: c.author.id, name: c.author.name } : null,
    text: c.text,
    created: c.createTime ? timestampDate(c.createTime) : new Date(0),
    updated: c.updateTime ? timestampDate(c.updateTime) : null,
    mentionIds: c.mentionIds,
    kudos: c.kudosCount,
    given: c.kudosGiven
  };
}

const toEntries = (list: { kind: NotificationKind; channel: NotificationChannel; enabled: boolean }[]) =>
  list.flatMap((x) => {
    const [kind, channel] = [KIND_OF[x.kind], CHANNEL_OF[x.channel]];
    return kind && channel ? [{ kind, channel, enabled: x.enabled }] : [];
  });

const ROLE_PB = { member: Role.MEMBER, admin: Role.ADMIN, owner: Role.OWNER } as const;

const toClub = (c: { id: string; name: string; description: string; role: Role; questions: string[] }): Club => ({
  id: c.id,
  name: c.name,
  description: c.description,
  role: ROLES[c.role] ?? 'member',
  questions: c.questions
});

function toClubRequired(c: Parameters<typeof toClub>[0] | undefined): Club {
  if (!c?.id) throw new Error('The server sent an invalid club.');
  return toClub(c);
}

const toFixes = (fixes: { time: number; lat: number; lon: number; alt: number }[]): TrackFix[] =>
  fixes.map((f) => ({ t: f.time, lat: f.lat, lon: f.lon, alt: f.alt }));

function session(s: { token: string; user?: { id: string; name: string } } | undefined): Session {
  if (!s?.token || !s.user?.id) throw new Error('The server sent an invalid sign in answer.');
  return { token: s.token, user: { id: s.user.id, name: s.user.name } };
}

/** A link the server sent, only if it is a web address. */
function webUrl(raw = ''): string {
  return URL.canParse(raw) && /^https?:$/.test(new URL(raw).protocol) ? raw : '';
}

/** Typed calls of the Connect sync spec. Turns Connect errors into `ApiError`. */
export class SyncApi {
  private readonly meta;
  private readonly auth;
  private readonly sync;
  private readonly club;
  private readonly feed;
  private readonly league;
  private readonly social;
  private readonly account;

  constructor(private readonly opts: ApiOptions) {
    const bearer: Interceptor = (next) => (req) => {
      const token = opts.token?.();
      if (token) req.header.set('authorization', `Bearer ${token}`);
      return next(req);
    };

    const transport = createConnectTransport({
      baseUrl: opts.url,
      useBinaryFormat: true,
      interceptors: [bearer],
      fetch: opts.fetch ?? ((input, init) => fetch(input, init))
    });
    this.meta = createClient(MetaService, transport);
    this.auth = createClient(AuthService, transport);
    this.sync = createClient(SyncService, transport);
    this.club = createClient(ClubService, transport);
    this.feed = createClient(FeedService, transport);
    this.league = createClient(LeagueService, transport);
    this.social = createClient(SocialService, transport);
    this.account = createClient(AccountService, transport);
  }

  /** Where the OAuth popup starts. */
  redirectUrl(provider: string, appState: string): string {
    const q = new URLSearchParams({ origin: location.origin, app_state: appState });
    return `${this.opts.url}/auth/redirect/${encodeURIComponent(provider)}?${q}`;
  }

  async capabilities(): Promise<Capabilities> {
    let res;
    try {
      res = await this.run(() => this.meta.getCapabilities({}));
    } catch (e) {
      // A server of another kind answers 404 or a page that is not Connect.
      if (e instanceof ApiError && [Code.Unimplemented, Code.Unknown, Code.NotFound, Code.Internal].includes(e.code)) {
        throw new Error(NOT_SYNC, { cause: e });
      }

      throw e;
    }

    const num = (v: bigint | number | undefined, d: number) => (v && Number(v) > 0 ? Number(v) : d);
    return {
      auth: {
        password: res.auth?.password === true,
        signup: res.auth?.signup === true,
        oauth: (res.auth?.oauth ?? []).map((p) => ({ id: p.id, label: p.label })),
        proofOfWork: res.auth?.proofOfWork === true,
        passwordResetUrl: webUrl(res.auth?.passwordResetUrl)
      },
      features: res.features,
      webPushPublicKey: res.webPushPublicKey,
      limits: {
        maxPage: num(res.limits?.maxPage, 100),
        maxItemBytes: num(res.limits?.maxItemBytes, 1_000_000),
        maxTrackBytes: num(res.limits?.maxTrackBytes, 5_000_000)
      }
    };
  }

  signInWithPassword(identity: string, password: string): Promise<Session> {
    return this.run(async () => session((await this.auth.signIn({ email: identity, password })).session));
  }

  /** Null when the pilot has to confirm the email address first. */
  signUp(email: string, password: string, proofOfWork = false): Promise<Session | null> {
    return this.run(async () => {
      const c = proofOfWork ? await this.auth.getSignUpChallenge({}) : null;
      const proof = c ? await solveProof(c.challenge, c.difficulty) : undefined;
      const res = await this.auth.signUp({ email, password, proof });
      return res.session ? session(res.session) : null;
    });
  }

  /** FEATURE_SSO_DISCOVERY. How the owner of `email` signs in. */
  discoverSignIn(email: string): Promise<SignInDiscovery> {
    return this.run(async () => {
      const res = await this.auth.discoverSignIn({ email });
      return res.provider
        ? { password: res.password, provider: { id: res.provider.id, label: res.provider.label } }
        : { password: res.password };
    });
  }

  /** Hands over each streamed page as it arrives, so the caller can save the cursor page by page. */
  listChanges(
    collection: Collection,
    since: string | null,
    limit: number,
    onPage: (page: ItemPage) => void | Promise<void>
  ): Promise<void> {
    return this.run(async () => {
      let cursor = since;
      const req = { collection: COLLECTIONS[collection], cursor: since ?? '', pageSize: limit };
      for await (const page of this.sync.listChanges(req)) {
        const items = page.items.flatMap((raw) => toItem(raw) ?? []);
        cursor = page.cursor || cursor;
        await onPage({ items, cursor });
      }
    });
  }

  /** Hands over each change event until the server ends the stream or `signal` aborts. */
  watchChanges(signal: AbortSignal, onEvent: (e: WatchEvent) => void | Promise<void>): Promise<void> {
    return this.run(async () => {
      for await (const r of this.sync.watchChanges({}, { signal })) {
        const collection = r.feed.case === 'collection' ? COLLECTION_OF[r.feed.value] : undefined;
        if (collection) await onEvent({ collection, cursor: r.cursor });
        else if (r.feed.case === 'clubId') await onEvent({ clubId: r.feed.value, cursor: r.cursor });
        else if (r.feed.case === 'notifications') await onEvent({ notifications: true });
      }
    });
  }

  /** One item, null when the server has none. */
  getItem(collection: ItemCollection, id: string): Promise<Item | null> {
    return this.run(async () => {
      try {
        const { item } = await this.sync.getItem({ collection: COLLECTIONS[collection], id });
        return (item && toItem(item)) || null;
      } catch (e) {
        if (e instanceof ConnectError && e.code === Code.NotFound) return null;
        throw e;
      }
    });
  }

  putItem(collection: ItemCollection, id: string, write: ItemWrite, version: string | null): Promise<WriteResult> {
    return this.run(async () => {
      try {
        const res = await this.sync.putItem({
          collection: COLLECTIONS[collection],
          id,
          data: encoder.encode(JSON.stringify(write.data)),
          times: write.times,
          precondition: {
            kind: version === null ? { case: 'create', value: true } : { case: 'version', value: version }
          }
        });
        return { ok: true, item: { id, version: res.version, deleted: false, data: write.data, times: write.times } };
      } catch (e) {
        const item = conflictItem(e);
        if (item) return { ok: false, item };
        throw e;
      }
    });
  }

  /** `gone` means the item never existed, so there is nothing left to delete. */
  deleteItem(collection: Collection, id: string, version: string): Promise<WriteResult | 'gone'> {
    return this.run(async () => {
      try {
        const res = await this.sync.deleteItem({ collection: COLLECTIONS[collection], id, version });
        return { ok: true, item: { id, version: res.version, deleted: true } };
      } catch (e) {
        const item = conflictItem(e);
        if (item) return { ok: false, item };
        if (e instanceof ConnectError && e.code === Code.NotFound) return 'gone';
        throw e;
      }
    });
  }

  /** `exists` means the file is already there, `gone` that the flight is not. Both count as done. */
  putTrack(id: string, bytes: ArrayBuffer | Uint8Array, type: string): Promise<'ok' | 'exists' | 'gone'> {
    return this.once(() =>
      this.sync.putOriginal({ flightId: id, content: new Uint8Array(bytes), contentType: type, name: id })
    );
  }

  putFixes(id: string, fixes: TrackFix[]): Promise<'ok' | 'exists' | 'gone'> {
    const sent = fixes.map((f) => ({ time: f.t, lat: f.lat, lon: f.lon, alt: f.alt }));
    return this.once(() => this.sync.putFixes({ flightId: id, fixes: sent }));
  }

  getFixes(id: string): Promise<TrackFix[]> {
    return this.run(async () => toFixes((await this.sync.getFixes({ flightId: id })).fixes));
  }

  listClubs(): Promise<Club[]> {
    return this.run(async () => (await this.club.listClubs({})).clubs.map(toClub));
  }

  createClub(input: ClubInput): Promise<Club> {
    return this.run(async () => toClubRequired((await this.club.createClub(input)).club));
  }

  updateClub(clubId: string, input: ClubInput): Promise<Club> {
    return this.run(async () => toClubRequired((await this.club.updateClub({ clubId, ...input })).club));
  }

  deleteClub(clubId: string): Promise<void> {
    return this.run(async () => void (await this.club.deleteClub({ clubId })));
  }

  /** `days` is the lifetime, the server default (7 days) when omitted. */
  createInvite(clubId: string, days?: number): Promise<Invite> {
    return this.run(async () => {
      const expireTime = days ? timestampFromDate(new Date(Date.now() + days * 86_400_000)) : undefined;
      const { invite } = await this.club.createInvite({ clubId, expireTime });
      if (!invite?.token) throw new Error('The server sent an invalid invite.');
      return {
        id: invite.id,
        token: invite.token,
        expires: invite.expireTime ? timestampDate(invite.expireTime) : null
      };
    });
  }

  /** The open invites, without their tokens. */
  listInvites(clubId: string): Promise<Invite[]> {
    return this.run(async () =>
      (await this.club.listInvites({ clubId })).invites.map((i) => ({
        id: i.id,
        token: '',
        expires: i.expireTime ? timestampDate(i.expireTime) : null
      }))
    );
  }

  revokeInvite(clubId: string, id: string): Promise<void> {
    return this.run(async () => void (await this.club.revokeInvite({ clubId, id })));
  }

  /** Works before joining. NOT_FOUND for an unknown, revoked or expired token. */
  getInvite(token: string): Promise<InviteInfo> {
    return this.run(async () => {
      const i = await this.club.getInvite({ token });
      return { name: i.clubName, description: i.clubDescription, questions: i.questions, clubId: i.clubId };
    });
  }

  /** `applied` means an admin has to accept first. */
  joinClub(token: string, answers: string[]): Promise<JoinResult> {
    return this.run(async () => {
      const { result } = await this.club.joinClub({ token, answers });
      if (result.case === 'club') return { kind: 'joined', club: toClubRequired(result.value) };
      if (result.case === 'applicationId') return { kind: 'applied', id: result.value };
      throw new Error('The server sent an invalid join answer.');
    });
  }

  listApplications(clubId: string): Promise<ClubApplication[]> {
    return this.run(async () =>
      (await this.club.listApplications({ clubId })).applications.map((a) => ({
        id: a.id,
        pilot: { id: a.pilot?.id ?? '', name: a.pilot?.name ?? '' },
        questions: a.questions,
        answers: a.answers
      }))
    );
  }

  acceptApplication(clubId: string, applicationId: string): Promise<void> {
    return this.run(async () => void (await this.club.acceptApplication({ clubId, applicationId })));
  }

  rejectApplication(clubId: string, applicationId: string): Promise<void> {
    return this.run(async () => void (await this.club.rejectApplication({ clubId, applicationId })));
  }

  listMembers(clubId: string): Promise<ClubMember[]> {
    return this.run(async () =>
      (await this.club.listMembers({ clubId })).members.map((x) => ({
        id: x.pilot?.id ?? '',
        name: x.pilot?.name ?? '',
        role: ROLES[x.role] ?? 'member'
      }))
    );
  }

  setRole(clubId: string, userId: string, role: 'member' | 'admin'): Promise<void> {
    return this.run(async () => void (await this.club.setRole({ clubId, userId, role: ROLE_PB[role] })));
  }

  removeMember(clubId: string, userId: string): Promise<void> {
    return this.run(async () => void (await this.club.removeMember({ clubId, userId })));
  }

  /** The owner gets FAILED_PRECONDITION and must transfer the club first. */
  leaveClub(clubId: string): Promise<void> {
    return this.run(async () => void (await this.club.leaveClub({ clubId })));
  }

  transferOwnership(clubId: string, userId: string): Promise<void> {
    return this.run(async () => void (await this.club.transferOwnership({ clubId, userId })));
  }

  listClubTags(clubId: string): Promise<string[]> {
    return this.run(async () => (await this.club.listClubTags({ clubId })).tags.map((t) => t.name));
  }

  /** Adds a tag, or renames `previousName`. */
  putClubTag(clubId: string, name: string, previousName = ''): Promise<void> {
    return this.run(async () => void (await this.club.putClubTag({ clubId, name, previousName })));
  }

  deleteClubTag(clubId: string, name: string): Promise<void> {
    return this.run(async () => void (await this.club.deleteClubTag({ clubId, name })));
  }

  /** FEATURE_LEAGUE. A league id that is not built in answers INVALID_ARGUMENT. */
  getLeaderboard(clubId: string, league: string, season: number): Promise<Leaderboard> {
    return this.run(async () => {
      const res = await this.league.getLeaderboard({ clubId, league, season });
      return {
        analysisVersion: res.analysisVersion,
        entries: res.entries.map((e) => ({
          rank: e.rank,
          pilot: { id: e.pilot?.id ?? '', name: e.pilot?.name ?? '' },
          points: e.points,
          distanceKm: e.distanceKm,
          keys: e.keys
        }))
      };
    });
  }

  /** FEATURE_BADGES. */
  listPilotBadges(clubId: string, userId: string): Promise<PilotBadges> {
    return this.run(async () => {
      const res = await this.league.listPilotBadges({ clubId, userId });
      return {
        analysisVersion: res.analysisVersion,
        badges: res.badges.map(({ id, tier, value, key }) => ({ id, tier, value, key }))
      };
    });
  }

  /** FEATURE_SOCIAL. */
  addKudos(clubId: string, key: string): Promise<void> {
    return this.run(async () => void (await this.social.addKudos({ clubId, key })));
  }

  removeKudos(clubId: string, key: string): Promise<void> {
    return this.run(async () => void (await this.social.removeKudos({ clubId, key })));
  }

  /** Newest first, pass `next` of a page to get older comments. */
  listComments(clubId: string, key: string, pageToken = '', pageSize = 20): Promise<CommentPage> {
    return this.run(async () => {
      const res = await this.social.listComments({ clubId, key, pageToken, pageSize });
      return { items: res.comments.map(toComment), next: res.nextPageToken, top: res.topComments.map(toComment) };
    });
  }

  /** An own comment answers FAILED_PRECONDITION. */
  addCommentKudos(clubId: string, commentId: string): Promise<void> {
    return this.run(async () => void (await this.social.addCommentKudos({ clubId, commentId })));
  }

  removeCommentKudos(clubId: string, commentId: string): Promise<void> {
    return this.run(async () => void (await this.social.removeCommentKudos({ clubId, commentId })));
  }

  addComment(clubId: string, key: string, text: string, mentionIds: string[]): Promise<ClubComment> {
    return this.run(async () => toComment((await this.social.addComment({ clubId, key, text, mentionIds })).comment));
  }

  editComment(clubId: string, commentId: string, text: string, mentionIds: string[]): Promise<ClubComment> {
    return this.run(async () =>
      toComment((await this.social.editComment({ clubId, commentId, text, mentionIds })).comment)
    );
  }

  deleteComment(clubId: string, commentId: string): Promise<void> {
    return this.run(async () => void (await this.social.deleteComment({ clubId, commentId })));
  }

  /** FEATURE_NOTIFICATIONS. Newest first, pass `next` of a page to get the following one. */
  listNotifications(pageToken = '', pageSize = 20): Promise<NotificationPage> {
    return this.run(async () => {
      const res = await this.social.listNotifications({ pageToken, pageSize });
      return {
        items: res.notifications.flatMap((n) => {
          const kind = KIND_OF[n.kind];
          return kind
            ? [
                {
                  id: n.id,
                  kind,
                  clubId: n.clubId,
                  key: n.key,
                  commentId: n.commentId,
                  actor: n.actor?.name ?? '',
                  time: n.createTime ? timestampDate(n.createTime) : new Date(0),
                  read: n.read,
                  hasTrack: n.hasTrack
                }
              ]
            : [];
        }),
        next: res.nextPageToken,
        unread: res.unreadCount
      };
    });
  }

  markNotificationsRead(notificationId: string): Promise<void> {
    return this.run(async () => void (await this.social.markNotificationsRead({ notificationId })));
  }

  registerPush(endpoint: string, p256dh: string, auth: string): Promise<void> {
    return this.run(async () => void (await this.social.registerPush({ endpoint, p256dh, auth })));
  }

  unregisterPush(endpoint: string): Promise<void> {
    return this.run(async () => void (await this.social.unregisterPush({ endpoint })));
  }

  getNotificationSettings(): Promise<SettingsData> {
    return this.run(async () => {
      const res = await this.social.getNotificationSettings({});
      return {
        channels: res.channels.flatMap((c) => CHANNEL_OF[c] ?? []),
        settings: toEntries(res.settings)
      };
    });
  }

  /** Returns the stored entries of the kinds and channels that were sent. */
  updateNotificationSettings(settings: NotificationSettingEntry[]): Promise<NotificationSettingEntry[]> {
    return this.run(async () => {
      const res = await this.social.updateNotificationSettings({
        settings: settings.map((s) => ({ kind: KIND_PB[s.kind], channel: CHANNEL_PB[s.channel], enabled: s.enabled }))
      });
      return toEntries(res.settings);
    });
  }

  /** FEATURE_FLY_DAYS. Newest day first, pass `next` of a page to get the following one. */
  listFlyDays(clubId: string, pageToken = '', pageSize = 20): Promise<FlyDayPage> {
    return this.run(async () => {
      const res = await this.feed.listFlyDays({ clubId, pageToken, pageSize });
      return {
        days: res.flyDays.map(({ date, site, keys, pilotCount }) => ({ date, site, keys, pilotCount })),
        next: res.nextPageToken
      };
    });
  }

  listClubFlights(
    clubId: string,
    since: string | null,
    limit: number,
    onPage: (page: ClubFlightPage) => void | Promise<void>
  ): Promise<void> {
    return this.run(async () => {
      let cursor = since;
      for await (const page of this.feed.listClubFlights({ clubId, cursor: since ?? '', pageSize: limit })) {
        const items = page.flights.map((f) => ({
          key: f.key,
          owner: f.ownerId,
          mine: f.mine,
          version: f.version,
          deleted: f.deleted,
          hasTrack: f.hasTrack,
          allowOriginal: f.allowOriginal,
          tags: f.tags,
          kudosCount: f.kudosCount,
          commentCount: f.commentCount,
          kudosGiven: f.kudosGiven,
          ...(f.deleted ? {} : { summary: jsonObject(f.summary) })
        }));
        cursor = page.cursor || cursor;
        await onPage({ items, cursor });
      }
    });
  }

  /** The whole account as the JSON of an app backup. */
  exportAccount(): Promise<Blob> {
    return this.run(async () => {
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      for await (const part of this.account.exportAccount({})) chunks.push(part.chunk as Uint8Array<ArrayBuffer>);
      return new Blob(chunks, { type: 'application/json' });
    });
  }

  deleteAccount(confirmEmail: string): Promise<void> {
    return this.run(async () => void (await this.account.deleteAccount({ confirmEmail })));
  }

  getUsage(): Promise<Usage> {
    return this.run(async () => {
      const u = await this.account.getUsage({});
      return {
        storageBytes: Number(u.storageBytes),
        storageLimitBytes: Number(u.storageLimitBytes),
        flights: Number(u.flights),
        flightsLimit: Number(u.flightsLimit)
      };
    });
  }

  /** The file the owner imported. PERMISSION_DENIED when the owner does not allow it. */
  getClubOriginal(clubId: string, key: string): Promise<{ blob: Blob; name: string }> {
    return this.run(async () => {
      const r = await this.feed.getClubOriginal({ clubId, key });
      return { blob: new Blob([r.content as Uint8Array<ArrayBuffer>], { type: r.contentType }), name: r.name };
    });
  }

  getClubFixes(clubId: string, key: string): Promise<TrackFix[]> {
    return this.run(async () => toFixes((await this.feed.getClubFixes({ clubId, key })).fixes));
  }

  private async once(call: () => Promise<unknown>): Promise<'ok' | 'exists' | 'gone'> {
    try {
      await this.run(call);
      return 'ok';
    } catch (e) {
      if (e instanceof ApiError && e.code === Code.AlreadyExists) return 'exists';
      if (e instanceof ApiError && e.code === Code.NotFound) return 'gone';
      throw e;
    }
  }

  /**
   * An unreachable server fails `fetch` with a TypeError, which callers use to tell offline from refused.
   * RESOURCE_EXHAUSTED with a RetryInfo is a rate limit, so it waits and tries again. Without one it is an account limit.
   */
  private async run<T>(call: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await call();
      } catch (e) {
        if (!(e instanceof ConnectError)) throw e;
        if (e.cause instanceof TypeError) throw e.cause;

        if (e.code === Code.ResourceExhausted && e.findDetails(QuotaFailureSchema).length) throw new QuotaError();

        const delay = e.code === Code.ResourceExhausted ? retryDelayMs(e.findDetails(RetryInfoSchema)) : null;
        if (delay !== null && attempt < MAX_TRIES) {
          await (this.opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(Math.min(delay, MAX_WAIT_MS));
          continue;
        }

        if (e.code === Code.Unauthenticated && this.opts.token?.()) {
          this.opts.onUnauthorized?.();
          throw new ApiError('Signed out, sign in again.', e.code);
        }

        const reason = e.findDetails(ErrorInfoSchema)[0]?.reason;
        throw new ApiError(e.rawMessage || `The server answered ${Code[e.code]}.`, e.code, reason);
      }
    }
  }
}
