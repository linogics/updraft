import { timestampDate } from '@bufbuild/protobuf/wkt';
import { Code, ConnectError, createClient, type Interceptor } from '@connectrpc/connect';
import { createConnectTransport } from '@connectrpc/connect-web';
import { type GliderDesign, parseDesign } from '@linogics/updraft-glider/design';

import { AccountService } from '../gen/updraft/v1alpha1/account_pb';
import { AuthService } from '../gen/updraft/v1alpha1/auth_pb';
import { ClubService, Role } from '../gen/updraft/v1alpha1/club_pb';
import { ClubRouteService } from '../gen/updraft/v1alpha1/club_route_pb';
import { ClubTaskService } from '../gen/updraft/v1alpha1/club_task_pb';
import {
  CommunityService,
  type FeedItem as FeedItemPb,
  type FollowTarget as FollowTargetPb,
  HighlightKind,
  type Pilot as PilotPb
} from '../gen/updraft/v1alpha1/community_pb';
import {
  DiscoverService,
  type PublicFlight as PublicFlightPb,
  type Scene,
  Visibility
} from '../gen/updraft/v1alpha1/discover_pb';
import { type ClubFlight as ClubFlightPb, FeedService } from '../gen/updraft/v1alpha1/feed_pb';
import { GliderService } from '../gen/updraft/v1alpha1/glider_pb';
import { LeagueService } from '../gen/updraft/v1alpha1/league_pb';
import {
  type LivePilot as LivePilotPb,
  type LivePoint as LivePointPb,
  LiveService,
  type Tracker as TrackerPb,
  TrackerSource
} from '../gen/updraft/v1alpha1/live_pb';
import { type Feature, MetaService } from '../gen/updraft/v1alpha1/meta_pb';
import {
  PathPlace_Kind,
  type PathTile as PathTilePb,
  PlannerDataService,
  type Zone as ZonePb
} from '../gen/updraft/v1alpha1/planner_pb';
import { type Comment, NotificationChannel, NotificationKind, SocialService } from '../gen/updraft/v1alpha1/social_pb';
import { Collection as Col, type Item as ItemPb, ItemSchema, SyncService } from '../gen/updraft/v1alpha1/sync_pb';
import type { SyncCollection } from '../types';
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
export interface ClubMember {
  id: string;
  name: string;
  role: ClubRole;
}
export interface InviteInfo {
  name: string;
  description: string;
  questions: string[];
  /** Set when the pilot is already a member, empty otherwise. */
  clubId: string;
}
export type JoinResult = { kind: 'joined'; club: Club } | { kind: 'applied'; id: string };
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
export type NotificationKindName =
  'flight_shared' | 'comment' | 'application' | 'mention' | 'kudos' | 'announcement' | 'event' | 'glider_check';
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
  /** The glider and the day (YYYY-MM-DD) of a glider check, else empty. */
  gliderName: string;
  checkDate: string;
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
    oauth: { id: string; label: string }[];
    /** The page for a forgotten password. Empty when the server has none. */
    passwordResetUrl: string;
  };
  features: Feature[];
  /** The web site of the server without a trailing slash, empty when it has none. */
  webUrl: string;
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
/** A box in degrees. */
export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}
/** FEATURE_DISCOVER. Every filter is optional, a flight must match all that are set. */
export interface DiscoverFilter {
  /** The track crosses this box, at most 5 degrees each way. */
  crossed?: BBox;
  takeoff?: BBox;
  landing?: BBox;
  /** Months 1 to 12 of any year. */
  months?: number[];
  yearFrom?: number;
  yearTo?: number;
  gliderClass?: string;
  minKm?: number;
  maxKm?: number;
}
export interface PublicFlight {
  id: string;
  /** The club summary of the flight. Null when it has none. */
  summary: Fields | null;
  /** Epoch ms. */
  takeoffTime: number;
  takeoff: { lat: number; lon: number };
  landing: { lat: number; lon: number };
  distanceKm: number;
  gliderClass: string;
  hasTrack: boolean;
  /** FEATURE_COMMUNITY. Empty when the pilot has no public profile. */
  pilotId: string;
  pilotName: string;
  /** The site name of the summary, empty when absent. */
  site: string;
}
export interface PublicFlightPage {
  flights: PublicFlight[];
  /** Empty on the last page. */
  next: string;
}
export interface MonthStat {
  year: number;
  month: number;
  flights: number;
  totalKm: number;
  maxKm: number;
  over50: number;
  over100: number;
  over200: number;
}
export type SceneVisibility = 'unlisted' | 'public';
export interface PublicScene {
  id: string;
  title: string;
  visibility: SceneVisibility;
  /** The scene as the app wrote it. Null when the server sent something that is not a JSON object. */
  data: Fields | null;
  flightIds: string[];
  /** Epoch ms. */
  createdAt: number;
}
export interface ScenePage {
  scenes: PublicScene[];
  /** Empty on the last page. */
  next: string;
}
/** A GPS fix as the app stores it, `t` in ms. */
export interface TrackFix {
  t: number;
  lat: number;
  lon: number;
  alt: number;
}

/** FEATURE_COMMUNITY. The profile of the signed in pilot. */
export interface Profile {
  enabled: boolean;
  name: string;
  /** Empty until the profile was turned on once. */
  pilotId: string;
  /** FEATURE_COMMUNITY_CLUB_FLIGHTS. Followers in the same club see the club flights in their feed. */
  showClubFlights: boolean;
}
export interface Pilot {
  id: string;
  name: string;
  flights: number;
  followed: boolean;
}
export type FollowTarget = { pilot: string } | { club: string } | { site: string };
export interface Follow {
  target: FollowTarget;
  name: string;
}
export type HighlightName = 'day_longest' | 'personal_best' | 'first_at_site' | 'first_100km';
export type FeedItem = FeedReactions &
  (
    | { flight: PublicFlight; club?: undefined }
    /** FEATURE_COMMUNITY_CLUB_FLIGHTS. A flight shared with a club of the pilot and the caller. */
    | { flight?: undefined; club: { id: string; name: string; flight: ClubFlight } }
  );
interface FeedReactions {
  /** Null for a pilot whose profile is off. */
  pilot: { id: string; name: string } | null;
  highlights: HighlightName[];
  kudos: number;
  comments: number;
  /** The caller gave a kudos. */
  given: boolean;
}
export interface FeedPage {
  items: FeedItem[];
  /** Empty on the last page. */
  next: string;
}

export type TrackerSourceName = 'inreach' | 'spot' | 'ogn';

/** A tracker of the pilot. The password is never returned, only whether the server holds one. */
export interface Tracker {
  id: string;
  source: TrackerSourceName;
  identifier: string;
  label: string;
  clubIds: string[];
  hasPassword: boolean;
  /** Last poll error of the server, empty when fine. */
  error: string;
}

/** One live fix. `speed` is m/s and negative when unknown, `alt` and `vario` are 0 when unknown. */
export interface LiveFix {
  t: number;
  lat: number;
  lon: number;
  alt: number;
  speed: number;
  vario: number;
}

export interface LivePilot {
  trackerId: string;
  label: string;
  source: TrackerSourceName;
  mine: boolean;
  /** Oldest first, so it draws as a line. */
  trail: LiveFix[];
  last: LiveFix | null;
  stale: boolean;
  sos: boolean;
}

/** One hour of a forecast zone. Speeds in m/s, heights in meters, wind direction is where the wind blows from. */
export interface ZoneHour {
  t: number;
  thermal: number;
  ceiling: number;
  wind: number;
  windDir: number;
  cloudLow: number;
  cloudMid: number;
  cloudHigh: number;
  rain: number;
  storm: number;
}

/** A 0.25 degree cell with its hours in time order. */
export interface XcZone {
  id: string;
  lat: number;
  lon: number;
  elevation: number;
  hours: ZoneHour[];
}

/** A stretch of a valley. `points` run down valley, `sunShare` has one value per month. */
export interface ValleySegment {
  id: string;
  points: { lat: number; lon: number }[];
  depth: number;
  width: number;
  sunShare: number[];
  aspect: number;
  rise: number;
}

/** A summit or a takeoff on the path network. `node` is an index into the lists of its tile. */
export interface PathPlace {
  kind: 'summit' | 'takeoff';
  name: string;
  node: number;
}

/** A way between two nodes. `from` and `to` are indexes into the lists of its tile, `line` has the points between. */
export interface PathEdge {
  from: number;
  to: number;
  distance: number;
  ascent: number;
  descent: number;
  /** SAC hiking scale from 1 to 6, 0 when the map does not say it. */
  difficulty: number;
  line: { lat: number; lon: number }[];
}

/** The walking network of a 0.1 degree cell. Tiles join at nodes with the same id. */
export interface PathTile {
  row: number;
  column: number;
  nodes: { id: number; lat: number; lon: number; height: number }[];
  edges: PathEdge[];
  places: PathPlace[];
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
  | { collection: ItemCollection; cursor: string }
  | { clubId: string; cursor: string }
  | { notifications: true }
  | { gliderDesigns: true };

/** A glider design the server stored. `revision` changes with every write. */
export interface DesignRecord {
  design: GliderDesign;
  revision: string;
}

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

/** A route a member shared with the club. */
export interface ClubRoute {
  id: string;
  name: string;
  /** The parsed `data`, not yet checked. Null when it is not a JSON object. */
  data: Fields | null;
  created: Date;
  /** Null when the pilot may not see the member. */
  author: { id: string; name: string } | null;
  mine: boolean;
  canDelete: boolean;
}

export interface ClubRoutePage {
  items: ClubRoute[];
  /** Empty on the last page. */
  next: string;
}

/** A task the admins of the club set for some days. */
export interface ClubTask {
  id: string;
  name: string;
  /** The parsed `data`, not yet checked. Null when it is not a JSON object. */
  data: Fields | null;
  /** YYYY-MM-DD, both inclusive. */
  firstDay: string;
  lastDay: string;
}

export interface ClubTaskPage {
  items: ClubTask[];
  /** Empty on the last page. */
  next: string;
}

export interface ClubTaskEntry {
  rank: number;
  pilot: { id: string; name: string };
  /** The club flight that counts. */
  key: string;
  inGoal: boolean;
  distanceKm: number;
  /** Null short of goal. */
  timeMs: number | null;
}

export interface ClubTaskResults {
  entries: ClubTaskEntry[];
  analysisVersion: string;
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
  [NotificationKind.KUDOS]: 'kudos',
  [NotificationKind.ANNOUNCEMENT]: 'announcement',
  [NotificationKind.EVENT]: 'event',
  [NotificationKind.GLIDER_CHECK]: 'glider_check'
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

const toBBox = (b?: BBox) => b && { ...b };

function toPathTile(t: PathTilePb): PathTile {
  let [id, lat, lon] = [0, 0, 0];
  const nodes = t.nodeId.map((d, i) => {
    id += Number(d);
    lat += t.nodeLat[i];
    lon += t.nodeLon[i];
    return { id, lat: lat / 1e5, lon: lon / 1e5, height: t.nodeHeight[i] };
  });
  let at = 0;
  const edges = t.edgeFrom.map((from, i) => {
    const start = nodes[from];
    let [y, x] = [Math.round(start.lat * 1e5), Math.round(start.lon * 1e5)];
    const line = Array.from({ length: t.edgePoints[i] }, () => {
      y += t.pointLat[at];
      x += t.pointLon[at++];
      return { lat: y / 1e5, lon: x / 1e5 };
    });
    return {
      from,
      to: t.edgeTo[i],
      distance: t.edgeLengthM[i],
      ascent: t.edgeAscentM[i],
      descent: t.edgeDescentM[i],
      difficulty: t.edgeDifficulty[i],
      line
    };
  });
  const places = t.places.flatMap(({ kind, name, node }) =>
    kind === PathPlace_Kind.UNSPECIFIED
      ? []
      : [{ kind: kind === PathPlace_Kind.SUMMIT ? ('summit' as const) : ('takeoff' as const), name, node }]
  );
  return { row: t.row, column: t.column, nodes, edges, places };
}

const toPublicFlight = (f: PublicFlightPb): PublicFlight => ({
  id: f.id,
  summary: f.summary.length ? jsonObject(f.summary) : null,
  takeoffTime: Number(f.takeoffTime),
  takeoff: { lat: f.takeoffLat, lon: f.takeoffLon },
  landing: { lat: f.landingLat, lon: f.landingLon },
  distanceKm: f.distanceKm,
  gliderClass: f.gliderClass,
  hasTrack: f.hasTrack,
  pilotId: f.pilotId,
  pilotName: f.pilotName,
  site: f.site
});

const HIGHLIGHT_OF: Partial<Record<HighlightKind, HighlightName>> = {
  [HighlightKind.DAY_LONGEST]: 'day_longest',
  [HighlightKind.PERSONAL_BEST]: 'personal_best',
  [HighlightKind.FIRST_AT_SITE]: 'first_at_site',
  [HighlightKind.FIRST_100_KM]: 'first_100km'
};
const HIGHLIGHT_PB = Object.fromEntries(Object.entries(HIGHLIGHT_OF).map(([k, v]) => [v, Number(k)])) as Record<
  HighlightName,
  HighlightKind
>;

const toPilot = (p: PilotPb): Pilot => ({ id: p.id, name: p.name, flights: p.flights, followed: p.followed });

const toClubFlight = (f: ClubFlightPb): ClubFlight => ({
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
});

function feedFlight(i: FeedItemPb) {
  if (i.flight) return { flight: toPublicFlight(i.flight) };

  const club = i.clubFlight;
  if (!club?.flight) throw new ApiError('The server sent a feed item without a flight.', Code.Internal);
  return { club: { id: club.clubId, name: club.clubName, flight: toClubFlight(club.flight) } };
}

const toFeedItem = (i: FeedItemPb): FeedItem => ({
  ...feedFlight(i),
  pilot: i.pilot ? { id: i.pilot.id, name: i.pilot.name } : null,
  highlights: i.highlights.flatMap((h) => HIGHLIGHT_OF[h] ?? []),
  kudos: i.kudosCount,
  comments: i.commentCount,
  given: i.kudosGiven
});

const toTargetPb = (t: FollowTarget): { target: FollowTargetPb['target'] } =>
  'pilot' in t
    ? { target: { case: 'pilotId', value: t.pilot } }
    : 'club' in t
      ? { target: { case: 'clubId', value: t.club } }
      : { target: { case: 'site', value: t.site } };

const fromTargetPb = (t: FollowTargetPb | undefined): FollowTarget | null => {
  const k = t?.target;
  if (k?.case === 'pilotId') return { pilot: k.value };
  if (k?.case === 'clubId') return { club: k.value };
  if (k?.case === 'site') return { site: k.value };
  return null;
};

const toScene = (s: Scene | undefined): PublicScene => {
  if (!s) throw new ApiError('The server sent no scene.', Code.Internal);
  return {
    id: s.id,
    title: s.title,
    visibility: s.visibility === Visibility.PUBLIC ? 'public' : 'unlisted',
    data: jsonObject(s.data),
    flightIds: s.flightIds,
    createdAt: Number(s.createdAt)
  };
};

const toFixes = (fixes: { time: number; lat: number; lon: number; alt: number }[]): TrackFix[] =>
  fixes.map((f) => ({ t: f.time, lat: f.lat, lon: f.lon, alt: f.alt }));

const SOURCES: Record<TrackerSourceName, TrackerSource> = {
  inreach: TrackerSource.INREACH,
  spot: TrackerSource.SPOT,
  ogn: TrackerSource.OGN
};

const sourceName = (s: TrackerSource): TrackerSourceName =>
  s === TrackerSource.SPOT ? 'spot' : s === TrackerSource.OGN ? 'ogn' : 'inreach';

const toTracker = (t: TrackerPb | undefined): Tracker => {
  if (!t) throw new ApiError('The server sent no tracker.', Code.Internal);
  return {
    id: t.id,
    source: sourceName(t.source),
    identifier: t.identifier,
    label: t.label,
    clubIds: t.clubIds,
    hasPassword: t.hasPassword,
    error: t.error
  };
};

const toZone = (z: ZonePb): XcZone => ({
  id: z.id,
  lat: z.lat,
  lon: z.lon,
  elevation: z.elevationM,
  hours: z.hours.map((h) => ({
    t: Number(h.timeMs),
    thermal: h.thermalMs,
    ceiling: h.ceilingAglM,
    wind: h.windMs,
    windDir: h.windDir,
    cloudLow: h.cloudLow,
    cloudMid: h.cloudMid,
    cloudHigh: h.cloudHigh,
    rain: h.rainMm,
    storm: h.stormRisk
  }))
});

const toLiveFix = (p: LivePointPb): LiveFix => ({
  t: Number(p.timeMs),
  lat: p.lat,
  lon: p.lon,
  alt: p.alt,
  speed: p.speed,
  vario: p.vario
});

const toLivePilot = (p: LivePilotPb): LivePilot => ({
  trackerId: p.trackerId,
  label: p.label,
  source: sourceName(p.source),
  mine: p.mine,
  // The server sends the newest first.
  trail: p.trail.map(toLiveFix).reverse(),
  last: p.last ? toLiveFix(p.last) : null,
  stale: p.stale,
  sos: p.sos
});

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
  private readonly clubRoutes;
  private readonly clubTasks;
  private readonly feed;
  private readonly league;
  private readonly discover;
  private readonly live;
  private readonly community;
  private readonly planner;
  private readonly glider;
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
    this.clubRoutes = createClient(ClubRouteService, transport);
    this.clubTasks = createClient(ClubTaskService, transport);
    this.feed = createClient(FeedService, transport);
    this.league = createClient(LeagueService, transport);
    this.discover = createClient(DiscoverService, transport);
    this.live = createClient(LiveService, transport);
    this.community = createClient(CommunityService, transport);
    this.planner = createClient(PlannerDataService, transport);
    this.glider = createClient(GliderService, transport);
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
        oauth: (res.auth?.oauth ?? []).map((p) => ({ id: p.id, label: p.label })),
        passwordResetUrl: webUrl(res.auth?.passwordResetUrl)
      },
      features: res.features,
      webUrl: webUrl(res.webUrl).replace(/\/$/, ''),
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
        else if (r.feed.case === 'gliderDesigns') await onEvent({ gliderDesigns: true });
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

  /** FEATURE_CLUB_ROUTES. Newest first. */
  listClubRoutes(clubId: string, pageToken = ''): Promise<ClubRoutePage> {
    return this.run(async () => {
      const res = await this.clubRoutes.listClubRoutes({ clubId, pageToken });
      return {
        items: res.routes
          .filter((r) => r.id)
          .map((r) => ({
            id: r.id,
            name: r.name,
            data: jsonObject(r.data),
            created: r.createTime ? timestampDate(r.createTime) : new Date(0),
            author: r.author?.id ? { id: r.author.id, name: r.author.name } : null,
            mine: r.mine,
            canDelete: r.canDelete
          })),
        next: res.nextPageToken
      };
    });
  }

  /** A repeat with the same id and content changes nothing. Throws `QuotaError` when the club takes no more. */
  shareClubRoute(clubId: string, id: string, name: string, data: object): Promise<void> {
    return this.run(async () => {
      await this.clubRoutes.shareRoute({ clubId, id, name, data: encoder.encode(JSON.stringify(data)) });
    });
  }

  deleteClubRoute(clubId: string, id: string): Promise<void> {
    return this.run(async () => {
      await this.clubRoutes.deleteClubRoute({ clubId, id });
    });
  }

  /** FEATURE_CLUB_TASKS. The latest first day first. */
  listClubTasks(clubId: string, pageToken = ''): Promise<ClubTaskPage> {
    return this.run(async () => {
      const res = await this.clubTasks.listClubTasks({ clubId, pageToken });
      const day = /^\d{4}-\d{2}-\d{2}$/;
      return {
        items: res.tasks
          .filter((t) => t.id && day.test(t.firstDay) && day.test(t.lastDay))
          .map((t) => ({
            id: t.id,
            name: t.name,
            data: jsonObject(t.data),
            firstDay: t.firstDay,
            lastDay: t.lastDay
          })),
        next: res.nextPageToken
      };
    });
  }

  /** A repeat with the same id and content changes nothing. Throws `QuotaError` when the club takes no more. */
  createClubTask(
    clubId: string,
    id: string,
    name: string,
    data: object,
    firstDay: string,
    lastDay: string
  ): Promise<void> {
    return this.run(async () => {
      const bytes = encoder.encode(JSON.stringify(data));
      await this.clubTasks.createClubTask({ clubId, id, name, data: bytes, firstDay, lastDay });
    });
  }

  deleteClubTask(clubId: string, id: string): Promise<void> {
    return this.run(async () => {
      await this.clubTasks.deleteClubTask({ clubId, id });
    });
  }

  /** One entry per pilot, best first. */
  getClubTaskResults(clubId: string, id: string): Promise<ClubTaskResults> {
    return this.run(async () => {
      const res = await this.clubTasks.getClubTaskResults({ clubId, id });
      const seen = new Set<string>();
      const entries: ClubTaskEntry[] = [];
      for (const e of res.entries) {
        const pilot = e.pilot?.id;
        if (!pilot || seen.has(pilot) || !e.key || !Number.isFinite(e.distanceKm) || e.distanceKm < 0) continue;

        seen.add(pilot);
        entries.push({
          rank: e.rank,
          pilot: { id: pilot, name: e.pilot?.name ?? '' },
          key: e.key,
          inGoal: e.inGoal,
          distanceKm: e.distanceKm,
          timeMs: e.inGoal && e.timeMs !== undefined && e.timeMs >= 0n ? Number(e.timeMs) : null
        });
      }

      return { entries, analysisVersion: res.analysisVersion };
    });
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

  listMembers(clubId: string): Promise<ClubMember[]> {
    return this.run(async () =>
      (await this.club.listMembers({ clubId })).members.map((x) => ({
        id: x.pilot?.id ?? '',
        name: x.pilot?.name ?? '',
        role: ROLES[x.role] ?? 'member'
      }))
    );
  }

  /** The owner gets FAILED_PRECONDITION and must transfer the club first. */
  leaveClub(clubId: string): Promise<void> {
    return this.run(async () => void (await this.club.leaveClub({ clubId })));
  }

  listClubTags(clubId: string): Promise<string[]> {
    return this.run(async () => (await this.club.listClubTags({ clubId })).tags.map((t) => t.name));
  }

  /**
   * FEATURE_GLIDER_DESIGN. The designs of these owners that the pilot may see, their own and those of pilots who share
   * a club. An owner without a design, or with one this version cannot read, is left out. At most 100 owners.
   */
  getPilotDesigns(owners: string[]): Promise<Map<string, DesignRecord>> {
    return this.run(async () => {
      const found = new Map<string, DesignRecord>();
      if (!owners.length) return found;
      const res = await this.glider.getPilotDesigns({ owners: owners.slice(0, 100) });

      for (const d of res.designs) {
        const design = d.design && parseDesign(JSON.parse(new TextDecoder().decode(d.design.data)));
        if (design) found.set(d.ownerId, { design, revision: String(d.design!.revision) });
      }

      return found;
    });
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

  /** FEATURE_COMMUNITY. Reactions to a public flight, `flightId` is the id of a public flight. */
  addFlightKudos(flightId: string): Promise<void> {
    return this.run(async () => void (await this.social.addKudos({ flightId })));
  }

  removeFlightKudos(flightId: string): Promise<void> {
    return this.run(async () => void (await this.social.removeKudos({ flightId })));
  }

  /** Newest first, pass `next` of a page to get older comments. */
  listFlightComments(flightId: string, pageToken = '', pageSize = 20): Promise<CommentPage> {
    return this.run(async () => {
      const res = await this.social.listComments({ flightId, pageToken, pageSize });
      return { items: res.comments.map(toComment), next: res.nextPageToken, top: res.topComments.map(toComment) };
    });
  }

  addFlightComment(flightId: string, text: string): Promise<ClubComment> {
    return this.run(async () => toComment((await this.social.addComment({ flightId, text })).comment));
  }

  /** Only the author and the flight owner. A comment id of a public flight needs no club. */
  deleteFlightComment(commentId: string): Promise<void> {
    return this.run(async () => void (await this.social.deleteComment({ commentId })));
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
                  hasTrack: n.hasTrack,
                  gliderName: n.gliderName,
                  checkDate: n.checkDate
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
        const items = page.flights.map(toClubFlight);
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

  deleteAccount(confirmEmail: string, password: string): Promise<void> {
    return this.run(async () => void (await this.account.deleteAccount({ confirmEmail, password })));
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

  /** FEATURE_DISCOVER. Public flights that match the filter, newest first. Needs no session. */
  searchFlights(filter: DiscoverFilter, pageToken = '', pageSize = 50): Promise<PublicFlightPage> {
    return this.run(async () => {
      const { crossed, takeoff, landing, ...rest } = filter;
      const res = await this.discover.searchFlights({
        ...rest,
        crossed: toBBox(crossed),
        takeoff: toBBox(takeoff),
        landing: toBBox(landing),
        pageToken,
        pageSize
      });
      return { flights: res.flights.map(toPublicFlight), next: res.nextPageToken };
    });
  }

  getPublicFixes(id: string): Promise<TrackFix[]> {
    return this.run(async () => toFixes((await this.discover.getPublicFixes({ id })).fixes));
  }

  /** Counts per month. The takeoff box, glider class and years of the filter apply. */
  getDiscoverStats(
    filter: Pick<DiscoverFilter, 'takeoff' | 'gliderClass' | 'yearFrom' | 'yearTo'>
  ): Promise<MonthStat[]> {
    return this.run(async () => {
      const { takeoff, ...rest } = filter;
      const res = await this.discover.getStats({ ...rest, takeoff: toBBox(takeoff) });
      return res.months.map(({ year, month, flights, totalKm, maxKm, over50, over100, over200 }) => ({
        year,
        month,
        flights,
        totalKm,
        maxKm,
        over50,
        over100,
        over200
      }));
    });
  }

  /** Needs a session. The scene is a copy, later edits do not change it. */
  publishScene(scene: {
    title: string;
    visibility: SceneVisibility;
    data: Fields;
    flightIds: string[];
  }): Promise<PublicScene> {
    return this.run(async () =>
      toScene(
        (
          await this.discover.publishScene({
            title: scene.title,
            visibility: scene.visibility === 'public' ? Visibility.PUBLIC : Visibility.UNLISTED,
            data: encoder.encode(JSON.stringify(scene.data)),
            flightIds: scene.flightIds
          })
        ).scene
      )
    );
  }

  /** Needs no session. NOT_FOUND for an unknown, unpublished or hidden scene. */
  getScene(id: string): Promise<PublicScene> {
    return this.run(async () => toScene((await this.discover.getScene({ id })).scene));
  }

  listScenes(pageToken = '', pageSize = 20): Promise<ScenePage> {
    return this.run(async () => {
      const res = await this.discover.listScenes({ pageToken, pageSize });
      return { scenes: res.scenes.map((s) => toScene(s)), next: res.nextPageToken };
    });
  }

  /** Only the owner. Idempotent. */
  unpublishScene(id: string): Promise<void> {
    return this.run(async () => void (await this.discover.unpublishScene({ id })));
  }

  /** Files a report on a public flight or a scene. Needs a session. */
  report(target: { flight: string } | { scene: string }, reason: string): Promise<void> {
    return this.run(
      async () =>
        void (await this.discover.report({
          target:
            'flight' in target ? { case: 'flightId', value: target.flight } : { case: 'sceneId', value: target.scene },
          reason
        }))
    );
  }

  /** FEATURE_COMMUNITY. Needs a session. A pilot who never set a profile gets `enabled` false. */
  getProfile(): Promise<Profile> {
    return this.run(async () => {
      const { enabled, name, pilotId, showClubFlights } = await this.community.getProfile({});
      return { enabled, name, pilotId, showClubFlights };
    });
  }

  /** The name is 1 to 40 characters, else INVALID_ARGUMENT. */
  updateProfile(enabled: boolean, name: string, showClubFlights?: boolean): Promise<Profile> {
    return this.run(async () => {
      const res = await this.community.updateProfile({ enabled, name, showClubFlights });
      return { enabled: res.enabled, name: res.name, pilotId: res.pilotId, showClubFlights: res.showClubFlights };
    });
  }

  /** Needs no session. NOT_FOUND for an unknown pilot or a profile that is off. */
  getPilot(pilotId: string): Promise<Pilot> {
    return this.run(async () => {
      const { pilot } = await this.community.getPilot({ pilotId });
      if (!pilot) throw new ApiError('The server sent no pilot.', Code.Internal);
      return toPilot(pilot);
    });
  }

  follow(target: FollowTarget): Promise<void> {
    return this.run(async () => void (await this.community.follow({ target: toTargetPb(target) })));
  }

  unfollow(target: FollowTarget): Promise<void> {
    return this.run(async () => void (await this.community.unfollow({ target: toTargetPb(target) })));
  }

  listFollows(): Promise<Follow[]> {
    return this.run(async () =>
      (await this.community.listFollows({})).follows.flatMap((f) => {
        const target = fromTargetPb(f.target);
        return target ? [{ target, name: f.name }] : [];
      })
    );
  }

  /** Flights of what the pilot follows, newest takeoff first. Club flights only with `includeClubFlights`. */
  getFeed(pageToken = '', pageSize = 20, includeClubFlights = false): Promise<FeedPage> {
    return this.run(async () => {
      const res = await this.community.getFeed({ pageToken, pageSize, includeClubFlights });
      return { items: res.items.map(toFeedItem), next: res.nextPageToken };
    });
  }

  /** Needs no session. An empty `kinds` means all kinds. */
  listHighlights(kinds: HighlightName[] = [], pageToken = '', pageSize = 20): Promise<FeedPage> {
    return this.run(async () => {
      const res = await this.community.listHighlights({
        kinds: kinds.map((k) => HIGHLIGHT_PB[k]),
        pageToken,
        pageSize
      });
      return { items: res.items.map(toFeedItem), next: res.nextPageToken };
    });
  }

  blockPilot(pilotId: string): Promise<void> {
    return this.run(async () => void (await this.community.blockPilot({ pilotId })));
  }

  unblockPilot(pilotId: string): Promise<void> {
    return this.run(async () => void (await this.community.unblockPilot({ pilotId })));
  }

  listBlocks(): Promise<Pilot[]> {
    return this.run(async () => (await this.community.listBlocks({})).pilots.map(toPilot));
  }

  /** FEATURE_LIVE. Needs a session. */
  listTrackers(): Promise<Tracker[]> {
    return this.run(async () => (await this.live.listTrackers({})).trackers.map(toTracker));
  }

  /** The password is only sent here and never returned. ALREADY_EXISTS for the same source and identifier. */
  addTracker(t: {
    source: TrackerSourceName;
    identifier: string;
    label: string;
    clubIds: string[];
    password?: string;
  }): Promise<Tracker> {
    return this.run(async () =>
      toTracker(
        (
          await this.live.addTracker({
            source: SOURCES[t.source],
            identifier: t.identifier,
            label: t.label,
            clubIds: t.clubIds,
            password: t.password ?? ''
          })
        ).tracker
      )
    );
  }

  updateTracker(id: string, change: { label: string; clubIds: string[] }): Promise<Tracker> {
    return this.run(async () => toTracker((await this.live.updateTracker({ id, ...change })).tracker));
  }

  /** Idempotent. The server deletes the stored positions. */
  removeTracker(id: string): Promise<void> {
    return this.run(async () => void (await this.live.removeTracker({ id })));
  }

  /** Own trackers and trackers shared with the clubs of the pilot. An empty `clubId` returns all. */
  listLive(clubId = ''): Promise<LivePilot[]> {
    return this.run(async () => (await this.live.listLive({ clubId })).pilots.map(toLivePilot));
  }

  /** Fixes of an own tracker since `sinceMs`, oldest first. */
  getTrail(trackerId: string, sinceMs: number): Promise<LiveFix[]> {
    return this.run(async () =>
      (await this.live.getTrail({ trackerId, sinceMs: BigInt(Math.max(0, Math.floor(sinceMs))) })).points.map(toLiveFix)
    );
  }

  /** FEATURE_PLANNER_DATA. Zones with their centers in the box, at most 400, else INVALID_ARGUMENT. No session needed. */
  getXcZones(area: BBox): Promise<{ zones: XcZone[]; modelRun: number }> {
    return this.run(async () => {
      const res = await this.planner.getXcZones({ area: toBBox(area) });
      return { zones: res.zones.map(toZone), modelRun: Number(res.modelRunMs) };
    });
  }

  /** FEATURE_PLANNER_DATA. Valley segments with their midpoints in the box, at most 2000. No session needed. */
  getValleyWinds(area: BBox): Promise<ValleySegment[]> {
    return this.run(async () =>
      (await this.planner.getValleyWinds({ area: toBBox(area) })).segments.map((s) => ({
        id: s.id,
        points: s.lat.map((lat, i) => ({ lat, lon: s.lon[i] })),
        depth: s.depthM,
        width: s.widthM,
        sunShare: s.sunShare,
        aspect: s.slopeAspect,
        rise: s.riseM
      }))
    );
  }

  /** FEATURE_PATH_NETWORK. The tiles the box touches, at most 25. A tile the server never prepared is not in the list. */
  getPathNetwork(area: BBox): Promise<PathTile[]> {
    return this.run(async () => (await this.planner.getPathNetwork({ area: toBBox(area) })).tiles.map(toPathTile));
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
