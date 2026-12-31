import { Code } from '@connectrpc/connect';
import type { Fix, Flight } from '@linogics/updraft-analysis/domain/model';

import { clubFlightOf, loadClubFeed, type ValidClubEntry } from '#lib/club';
import { m } from '#lib/paraglide/messages';
import { flightRepository } from '#lib/storage';
import { saveJson } from '#lib/storage/backup';
import type { IndexedDbFlightRepository } from '#lib/storage/indexeddb';

import { addressError, probeError } from './address';
import { SessionStore, signInWithPopup, type StoredSession } from './api/auth';
import {
  ApiError,
  type Capabilities,
  type Club,
  type DesignRecord,
  type JoinResult,
  type SignInDiscovery,
  SyncApi,
  type Usage
} from './api/http';
import { loadSyncConfig, parseSyncConfig, type SyncConfig, writeOverride } from './config';
import { SyncEngine, type SyncOptions } from './engine.svelte';
import { Feature } from './gen/updraft/v1alpha1/meta_pb';
import { message } from './message';
import { PrefsSync } from './prefs';
import { localPrefs, watchPrefs } from './prefs.svelte';
import { createRemote } from './remote';
import { type AuthMethod, SYNC_COLLECTIONS, type SyncCollection } from './types';
import { watch } from './watch';

/** The studio compares this many club flights at most, a fly day can hold more. */
export const MAX_STUDIO_FLIGHTS = 20;

const SIGNED_OUT = 'Signed out, sign in again.';

export interface ClientDeps {
  repo?: IndexedDbFlightRepository;
  engine?: SyncOptions;
  /** Replaced in tests, for the fetch and the retry wait of the HTTP client. */
  api?: Pick<ConstructorParameters<typeof SyncApi>[0], 'fetch' | 'sleep'>;
}

/** Fixes of a track file come from the network, so each one is checked. */
function parseFixes(raw: unknown[]): Fix[] {
  const fixes = raw.map((f) => {
    const o = f as Record<string, unknown> | null;
    if (!o || ![o.t, o.lat, o.lon, o.alt].every((n) => typeof n === 'number' && Number.isFinite(n))) {
      throw new Error('The track is not valid.');
    }

    return { t: o.t as number, lat: o.lat as number, lon: o.lon as number, alt: o.alt as number };
  });
  if (!fixes.length) throw new Error('The track is not valid.');
  return fixes.sort((a, b) => a.t - b.t);
}

interface Counts {
  flights: number;
  cameraPaths: number;
  routes: number;
  gliders: number;
}

export type LinkChoice = 'local' | 'server' | 'cancel';

/** Data on both sides after a sign in. The pilot picks which copy stays. */
export interface LinkQuestion {
  local: Counts;
  server: Counts;
  /** What "keep this device" puts on the server and removes from it. */
  uploads: number;
  deletes: number;
}

const counts = (n: Record<SyncCollection, { length: number }>): Counts => ({
  flights: n.flights.length,
  cameraPaths: n['camera-paths'].length,
  routes: n.routes.length,
  gliders: n.gliders.length
});

const total = (c: Counts) => c.flights + c.cameraPaths + c.routes + c.gliders;

/** Owns the one server connection and the one engine of the app, and what the sync UI shows. */
export class SyncClient {
  /** False until `init` has looked for a config. */
  ready = $state(false);
  config = $state.raw<SyncConfig | null>(null);
  /** The deploy preset from /config.json, prefills the connect form. */
  preset = $state.raw<SyncConfig | null>(null);
  session = $state.raw<{ user: string } | null>(null);
  /** Null until the server answered. */
  capabilities = $state.raw<Capabilities | null>(null);
  /** The clubs of the signed in pilot. Empty without club support. */
  clubs = $state.raw<Club[]>([]);
  /** Unread notifications of the pilot. */
  unread = $state(0);
  /** Counts up when the notification list changed, so an open list reloads. */
  notificationsRev = $state(0);
  /** Counts the notices about glider designs, the designs store reads again on a change. */
  designsRev = $state(0);
  /** What the account uses on the server. Null without the usage feature or before it was read. */
  usage = $state.raw<Usage | null>(null);
  /** Reactive status of the running engine. */
  engine = $state.raw<SyncEngine | null>(null);
  error = $state<string | null>(null);
  busy = $state(false);
  /** Records the first upload to an account could not put on the server. */
  uploadErrors = $state.raw<string[]>([]);
  /** Set while a sign in waits for the pilot to pick a copy. Answer with `choose`. */
  pending = $state.raw<LinkQuestion | null>(null);
  /** The browser's idea of the connection, kept reactive. */
  private online = $state(typeof navigator === 'undefined' || navigator.onLine !== false);

  private api: SyncApi | null = null;
  private store: SessionStore | null = null;
  private started: Promise<void> | undefined;
  private stopPrefs: (() => void) | null = null;
  private answer: ((choice: LinkChoice) => void) | null = null;
  private listeners: ((count: number) => void)[] = [];
  private clubListeners: ((clubId: string) => void)[] = [];
  private stopWatch: (() => void) | null = null;
  /** Counts the engine starts and stops, so a late answer can tell it is stale. */
  private epoch = 0;
  private readonly repo: IndexedDbFlightRepository;
  private readonly engineOpts: SyncOptions;
  private readonly apiOpts: ClientDeps['api'];

  constructor(deps: ClientDeps = {}) {
    this.repo = deps.repo ?? flightRepository;
    this.engineOpts = deps.engine ?? {};
    this.apiOpts = deps.api;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => (this.online = true));
      window.addEventListener('offline', () => (this.online = false));
    }
  }

  /** Signed in and offline: every write would be refused, so the UI disables them. */
  get readOnly(): boolean {
    return !!this.session && !this.online;
  }

  /** How a pilot can sign in, from the capabilities. Null until the server answered. */
  get methods(): AuthMethod[] | null {
    const auth = this.capabilities?.auth;
    if (!auth) return null;

    const out: AuthMethod[] = [];
    if (auth.password) out.push({ kind: 'password' });
    for (const p of auth.oauth) out.push({ kind: 'redirect', id: p.id, label: p.label });
    return out;
  }

  /** The page of the server for a forgotten password, empty when it has none. */
  get passwordResetUrl(): string {
    return this.capabilities?.auth.passwordResetUrl ?? '';
  }

  /** The page of the server where a pilot creates an account, empty when the server has none. */
  get signUpUrl(): string {
    const base = this.capabilities?.webUrl;

    return base ? `${base}/signup` : '';
  }

  /** The page of the server that renders videos of synced flights, empty unless signed in to one that offers it. */
  get renderUrl(): string {
    const base = this.capabilities?.webUrl;
    const offered = !!this.session && this.capabilities?.features.includes(Feature.RENDER) === true;

    return offered && base ? `${base}/render` : '';
  }

  /** Ids of the flights of the pilot that the server has with their track. */
  async syncedFlightIds(): Promise<Set<string>> {
    const metas = await this.repo.metas('flights');

    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- plain data, not UI state
    return new Set(metas.filter((m) => m.version && !m.deleted && m.tracksPushed?.json !== false).map((m) => m.id));
  }

  /** The server says how an address signs in, so the form asks for the email first. */
  get canDiscover(): boolean {
    return this.capabilities?.features.includes(Feature.SSO_DISCOVERY) === true;
  }

  /** True when the server offers public flights and scenes. Reading needs no session. */
  get hasDiscover(): boolean {
    return this.capabilities?.features.includes(Feature.DISCOVER) === true;
  }

  /** True when the server offers pilot profiles, follows, a feed and highlights. Highlights need no session. */
  get hasCommunity(): boolean {
    return this.hasDiscover && this.capabilities?.features.includes(Feature.COMMUNITY) === true;
  }

  /** True when the feed of the signed in pilot can carry club flights, and the profile has the setting for them. */
  get hasFeedClubFlights(): boolean {
    return (
      this.hasClub && this.hasCommunity && this.capabilities?.features.includes(Feature.COMMUNITY_CLUB_FLIGHTS) === true
    );
  }

  /** The client for the community calls, null while no server answered or when it has no such feature. */
  communityApi(): SyncApi | null {
    return this.hasCommunity ? this.api : null;
  }

  /** True when the server offers prepared XC zones and valley winds. Reading needs no session. */
  get hasPlannerData(): boolean {
    return this.capabilities?.features.includes(Feature.PLANNER_DATA) === true;
  }

  /** The client for the planner data calls, null while no server answered or when it has no such feature. */
  plannerApi(): SyncApi | null {
    return this.hasPlannerData ? this.api : null;
  }

  /** The client for the path network, null while no server answered or when it has no such feature. */
  pathsApi(): SyncApi | null {
    return this.capabilities?.features.includes(Feature.PATH_NETWORK) === true ? this.api : null;
  }

  /** True when signed in to a server with live tracking. Every call needs a session. */
  get hasLive(): boolean {
    return !!this.session && this.capabilities?.features.includes(Feature.LIVE) === true;
  }

  /** The client for the live tracking calls. Throws when not signed in. */
  liveApi(): SyncApi {
    return this.signedInApi();
  }

  /** True when signed in to a server with public flights, so the pilot can publish. */
  get canPublish(): boolean {
    return !!this.session && this.hasDiscover;
  }

  /** The client for the public calls, null while no server answered or when it has no discover feature. */
  discoverApi(): SyncApi | null {
    return this.hasDiscover ? this.api : null;
  }

  /** True when signed in to a server that offers clubs. The pilot may still belong to none. */
  get hasClub(): boolean {
    return !!this.session && this.capabilities?.features.includes(Feature.CLUBS) === true;
  }

  /** The account id of the signed in pilot, empty when signed out. The members of a club list carry the same ids. */
  get userId(): string {
    return (this.session && this.store?.get()?.id) || '';
  }

  /** True when signed in to a server that has club tags. */
  get hasClubTags(): boolean {
    return this.hasClub && this.capabilities?.features.includes(Feature.CLUB_TAGS) === true;
  }

  /** True when signed in to a server where members share planner routes. */
  get hasClubRoutes(): boolean {
    return this.hasClub && this.capabilities?.features.includes(Feature.CLUB_ROUTES) === true;
  }

  /** True when signed in to a server where the admins of a club set tasks. */
  get hasClubTasks(): boolean {
    return this.hasClub && this.capabilities?.features.includes(Feature.CLUB_TASKS) === true;
  }

  /** True when signed in to a server that scores the shared flights. */
  get hasLeague(): boolean {
    return this.hasClub && this.capabilities?.features.includes(Feature.LEAGUE) === true;
  }

  /** True when signed in to a server that groups the shared flights by fly day. */
  get hasFlyDays(): boolean {
    return this.hasClub && this.capabilities?.features.includes(Feature.FLY_DAYS) === true;
  }

  /** True when signed in to a server that computes the badges of the members. */
  get hasBadges(): boolean {
    return this.hasClub && this.capabilities?.features.includes(Feature.BADGES) === true;
  }

  /** True when signed in to a server with kudos and comments on shared flights. */
  get hasSocial(): boolean {
    return this.hasClub && this.capabilities?.features.includes(Feature.SOCIAL) === true;
  }

  /** True when signed in to a server that stores glider designs. The editor lives on the server's web app. */
  get hasGliderDesign(): boolean {
    return this.hasClub && this.capabilities?.features.includes(Feature.GLIDER_DESIGN) === true;
  }

  /** The designs of these owners, see SyncApi.getPilotDesigns. */
  getPilotDesigns(owners: string[]): Promise<Map<string, DesignRecord>> {
    return this.signedInApi().getPilotDesigns(owners);
  }

  /** True when signed in to a server with a notification list. */
  get hasNotifications(): boolean {
    return this.hasClub && this.capabilities?.features.includes(Feature.NOTIFICATIONS) === true;
  }

  /** The Web Push key of the server, empty when it sends no push messages. */
  get pushKey(): string {
    return this.hasNotifications ? (this.capabilities?.webPushPublicKey ?? '') : '';
  }

  /** Reads the unread count again. A failure keeps the last count. */
  async refreshUnread(): Promise<void> {
    if (!this.hasNotifications) return;

    const epoch = this.epoch;

    try {
      const { unread } = await this.signedInApi().listNotifications('', 1);
      // A sign out or a new engine came first, so the count is not this pilot's any more.
      if (epoch === this.epoch) this.unread = unread;
    } catch {
      // The badge keeps its count.
    }
  }

  /** True when signed in to a server that reports usage. */
  get hasUsage(): boolean {
    return !!this.session && this.capabilities?.features.includes(Feature.USAGE) === true;
  }

  /** Reads the usage again. A failure only hides the numbers. */
  async refreshUsage() {
    this.usage = this.hasUsage ? await this.api!.getUsage().catch(() => null) : null;
  }

  /** Saves all account data of the server as a file. Throws a readable error when the server cannot export. */
  async exportAccount(): Promise<void> {
    try {
      saveJson(await this.signedInApi().exportAccount(), 'account');
    } catch (e) {
      throw e instanceof ApiError && e.code === Code.Unimplemented ? new Error(m.sync_export_unsupported()) : e;
    }
  }

  /** Deletes the account on the server, then signs out here. The records of this device stay as local records. */
  async deleteAccount(confirmEmail: string, password: string): Promise<void> {
    try {
      await this.signedInApi().deleteAccount(confirmEmail, password);
    } catch (e) {
      throw e instanceof ApiError && e.code === Code.FailedPrecondition ? new Error(m.sync_delete_blocked()) : e;
    }

    this.leave();
    await this.repo.clearSync();
  }

  /** Never throws, call once at startup. */
  init(): Promise<void> {
    this.started ??= (async () => {
      try {
        const { config, preset } = await loadSyncConfig();
        this.preset = preset;
        if (config) await this.setup(config);
      } catch (e) {
        this.error = message(e);
      } finally {
        this.ready = true;
      }
    })();
    return this.started;
  }

  /** Asks the server first and saves it as the user's choice only when it answers like an updraft server. */
  async connect(input: SyncConfig): Promise<void> {
    this.error = null;
    const bad = addressError(input.url);
    const config = parseSyncConfig(input);
    if (bad || !config) {
      this.error = bad ?? m.sync_error_not_address();
      return;
    }

    try {
      await new SyncApi({ ...this.apiOpts, url: config.url }).capabilities();
    } catch (e) {
      this.error = probeError(e);
      return;
    }

    writeOverride(config);
    await this.setup(config);
  }

  /** Forgets the server. The records stay as plain local records. */
  async disconnect(): Promise<void> {
    this.cancelQuestion();
    this.stopEngine();
    this.store?.set(null);
    writeOverride(null);
    this.reset(null);
    await this.repo.clearSync();
  }

  /** Answers the question of `pending`. */
  choose(choice: LinkChoice) {
    this.answer?.(choice);
  }

  /**
   * The popup of an OAuth sign in is started before the first await on purpose: it is only allowed
   * while the click that started it is still the user gesture.
   */
  signIn(method: AuthMethod, input?: Record<string, string>): Promise<void> {
    const api = this.api;
    if (!api || this.busy) return Promise.resolve();

    this.busy = true;
    this.error = null;
    let signing: Promise<StoredSession>;
    try {
      signing =
        method.kind === 'redirect'
          ? signInWithPopup(api, method.id)
          : api.signInWithPassword(input?.identity ?? '', input?.password ?? '').then(toStored);
    } catch (e) {
      signing = Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }

    return this.finishSignIn(signing);
  }

  /** How the owner of `email` signs in. Null on a failure, which is kept in `error`. */
  async discover(email: string): Promise<SignInDiscovery | null> {
    const api = this.api;
    if (!api || this.busy) return null;

    this.busy = true;
    this.error = null;
    try {
      return await api.discoverSignIn(email);
    } catch (e) {
      this.error = message(e);
      return null;
    } finally {
      this.busy = false;
    }
  }

  /** The server keeps the data, so the cache of this device is wiped. */
  async signOut(): Promise<void> {
    this.cancelQuestion();
    this.leave();
    await this.wipe();
  }

  syncNow(): Promise<void> {
    return this.engine?.syncNow() ?? Promise.resolve();
  }

  /** Calls `fn` after a pull wrote records or a sign out emptied the cache. Returns the unsubscribe function. */
  onApplied(fn: (count: number) => void): () => void {
    this.listeners.push(fn);
    return () => void (this.listeners = this.listeners.filter((l) => l !== fn));
  }

  /** Calls `fn` when the server says the feed of a club changed. Returns the unsubscribe function. */
  onClubChange(fn: (clubId: string) => void): () => void {
    this.clubListeners.push(fn);
    return () => void (this.clubListeners = this.clubListeners.filter((l) => l !== fn));
  }

  /** The shared flights of one club, read from the start. Throws when not signed in. */
  clubEntries(clubId: string): Promise<ValidClubEntry[]> {
    const api = this.signedInApi();
    return loadClubFeed((onPage) => api.listClubFlights(clubId, null, this.maxPage(), onPage));
  }

  /** The club calls that do not change the club list. Throws when not signed in. */
  clubsApi(): SyncApi {
    return this.signedInApi();
  }

  /** Every tag of every club of the pilot, sorted. A club that fails only drops its tags. */
  async allClubTags(): Promise<string[]> {
    if (!this.hasClubTags) return [];

    const api = this.signedInApi();
    const lists = await Promise.all(this.clubs.map((c) => api.listClubTags(c.id).catch(() => [])));
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- plain data, not UI state
    return [...new Set(lists.flat())].sort();
  }

  async leaveClub(clubId: string): Promise<void> {
    await this.changeClubs((api) => api.leaveClub(clubId));
  }

  /** Joins with the token of an invite link. `applied` means an admin still has to accept. */
  async joinClub(token: string, answers: string[]): Promise<JoinResult> {
    return this.changeClubs((api) => api.joinClub(token, answers));
  }

  /** Shared flights with their tracks and feed entries, for the studio. A key no longer shared is left out, at most 20 load. */
  async clubFlights(clubId: string, keys: string[]): Promise<{ flights: Flight[]; entries: ValidClubEntry[] }> {
    const api = this.signedInApi();
    const entries = await this.clubEntries(clubId);
    const found = keys.flatMap((key) => entries.filter((e) => e.key === key)).slice(0, MAX_STUDIO_FLIGHTS);
    if (!found.length) throw new Error('The shared flight was not found.');

    const flights = await Promise.all(
      found.map(async (e) => clubFlightOf(e, parseFixes(await api.getClubFixes(clubId, e.key))))
    );
    return { flights, entries: found };
  }

  /** Downloads the track of a flight that came from another device and keeps it. Throws when it cannot. */
  async fetchTrack(id: string): Promise<Fix[]> {
    const fixes = parseFixes(await this.signedInApi().getFixes(id));
    await this.repo.storeTrack(id, fixes);
    return fixes;
  }

  /** Runs a call that changes the clubs or the role of the pilot, then reads the list again. */
  private async changeClubs<T>(call: (api: SyncApi) => Promise<T>): Promise<T> {
    const result = await call(this.signedInApi());
    await this.refreshClubs(true);
    return result;
  }

  private signedInApi(): SyncApi {
    if (!this.api || !this.session) throw new Error('Sign in to a server first.');
    return this.api;
  }

  private maxPage() {
    return this.capabilities?.limits.maxPage ?? 100;
  }

  private async finishSignIn(signing: Promise<StoredSession | null>) {
    try {
      const session = await signing;
      if (!session) return;

      this.store?.set(session);
      if (!(await this.link(session))) {
        this.leave();
        return;
      }

      // Keeps a preset server after sign in, /config.json is not cached, so an offline start would lose it.
      writeOverride(this.config);
      this.session = { user: session.user };
      await this.refreshClubs();
      this.startEngine();
      await this.engine?.syncNow();
    } catch (e) {
      this.repo.setRemote(null);
      this.error = message(e);
    } finally {
      this.busy = false;
    }
  }

  /**
   * Decides what happens to the data of this device and the server when a pilot signs in. Returns false when the
   * pilot cancelled. The account is stored last, so an interrupted run asks again.
   */
  private async link(session: StoredSession): Promise<boolean> {
    const account = `${this.config!.url}|${session.id}`;
    if ((await this.repo.getSyncState()).account === account) return true;

    const api = this.api!;
    const local = await this.repo.localIds();
    const server = await this.serverItems();
    const localTotal = total(counts(local));
    const serverTotal = total(counts(server.live));
    let choice: LinkChoice = 'local';
    if (localTotal && serverTotal) {
      const extra = SYNC_COLLECTIONS.reduce(
        (n, c) => n + server.live[c].filter((id) => !local[c].includes(id)).length,
        0
      );
      choice = await this.ask({
        local: counts(local),
        server: counts(server.live),
        uploads: localTotal,
        deletes: extra
      });
    }

    if (choice === 'cancel') return false;

    if (choice === 'server') {
      await this.wipe();
    } else if (localTotal) {
      const remote = createRemote(api, this.repo);
      this.repo.setRemote(remote);
      const failed = await this.repo.uploadAll(server.versions);
      const errors = failed.map((f) => m.sync_upload_failed({ id: f.id, error: f.error }));
      for (const c of SYNC_COLLECTIONS) {
        for (const id of server.live[c].filter((id) => !local[c].includes(id))) {
          try {
            const res = await remote.delete(c, id, server.versions[c].get(id)!);
            if (res !== 'gone' && !res.ok) throw new Error('The server copy changed.');
          } catch (e) {
            errors.push(m.sync_upload_failed({ id, error: message(e) }));
          }
        }
      }

      this.uploadErrors = errors;
    }

    await this.repo.setSyncState({ cursors: {}, account });
    return true;
  }

  /** Every item the server holds. `live` skips deleted ones, `versions` keeps them, a new write needs their version. */
  private async serverItems() {
    const live: Record<SyncCollection, string[]> = { flights: [], 'camera-paths': [], routes: [], gliders: [] };
    const versions: Partial<Record<SyncCollection, Map<string, string>>> = {};
    for (const c of SYNC_COLLECTIONS) {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- plain data for the repository, not UI state
      const seen = (versions[c] = new Map<string, string>());
      await this.api!.listChanges(c, null, this.maxPage(), (page) => {
        for (const i of page.items) {
          seen.set(i.id, i.version);
          if (i.deleted) live[c] = live[c].filter((id) => id !== i.id);
          else if (!live[c].includes(i.id)) live[c].push(i.id);
        }
      });
    }

    return { live, versions: versions as Record<SyncCollection, Map<string, string>> };
  }

  private ask(question: LinkQuestion): Promise<LinkChoice> {
    return new Promise((resolve) => {
      this.pending = question;
      this.answer = (choice) => {
        this.pending = null;
        this.answer = null;
        resolve(choice);
      };
    });
  }

  /** A disconnect or sign out while the question is open counts as cancel. */
  private cancelQuestion() {
    this.answer?.('cancel');
  }

  /** Back to the sign in form, the server stays configured. */
  private leave() {
    this.stopEngine();
    this.store?.set(null);
    this.session = null;
    this.clubs = [];
    this.usage = null;
  }

  private reset(config: SyncConfig | null) {
    this.stopEngine();
    this.config = config;
    this.session = null;
    this.capabilities = null;
    this.clubs = [];
    this.error = null;
    this.uploadErrors = [];
    if (!config) {
      this.api = null;
      this.store = null;
    }
  }

  private async setup(config: SyncConfig) {
    this.reset(config);
    const store = new SessionStore(config.url);
    this.store = store;
    this.api = new SyncApi({
      ...this.apiOpts,
      url: config.url,
      token: () => store.get()?.token ?? null,
      onUnauthorized: () => this.signedOut()
    });

    try {
      const stored = store.get();
      if (stored) {
        // The club offer is part of the capabilities, so ask before the UI looks for it. Offline is fine.
        this.capabilities = await this.api.capabilities().catch(() => null);
        this.session = { user: stored.user };
        await this.refreshClubs();
        this.startEngine();
      } else {
        this.capabilities = await this.api.capabilities();
      }
    } catch (e) {
      this.error = message(e);
    }
  }

  /** The server refused the token, so it is forgotten and the pilot signs in again. */
  private signedOut() {
    this.stopEngine();
    this.store?.set(null);
    this.session = null;
    this.clubs = [];
    this.error = SIGNED_OUT;
    void this.api
      ?.capabilities()
      .then((c) => (this.capabilities = c))
      .catch(() => {});
  }

  /**
   * Asks the server for the clubs of the pilot. A failure keeps the list that was there. It stays silent
   * unless `strict` is set, because a server that fails here still syncs.
   */
  async refreshClubs(strict = false) {
    if (!this.session || !this.capabilities?.features.includes(Feature.CLUBS)) {
      this.clubs = [];
      return;
    }

    try {
      this.clubs = await this.api!.listClubs();
    } catch (e) {
      if (strict) throw e;
    }
  }

  /** Empties the cache. The listeners refresh like after a pull, so lists drop the records at once. */
  private async wipe() {
    await this.repo.wipe();
    this.listeners.forEach((fn) => fn(0));
  }

  private startEngine() {
    this.stopEngine();
    const prefs = new PrefsSync(this.api!, localPrefs);
    const unwatch = watchPrefs(prefs);
    this.stopPrefs = () => {
      unwatch();
      prefs.dispose();
    };

    this.engine = new SyncEngine(this.repo, this.api!, {
      maxPage: this.maxPage(),
      prefs,
      ...this.engineOpts,
      onApplied: (n) => this.listeners.forEach((fn) => fn(n))
    });
    this.repo.setRemote(createRemote(this.api!, this.repo));
    this.engine.start();
    if (this.capabilities?.features.includes(Feature.WATCH)) {
      this.stopWatch = watch(this.api!, {
        pull: () => this.engine?.pullSoon(),
        club: (id) => this.clubListeners.forEach((fn) => fn(id)),
        gliderDesigns: () => this.designsRev++,
        notifications: () => {
          this.notificationsRev++;
          void this.refreshUnread();
        },
        seen: async (c, cursor) => c !== 'prefs' && (await this.repo.getSyncState()).cursors[c] === cursor
      });
    }

    void this.refreshUnread();
  }

  private stopEngine() {
    this.epoch++;
    this.unread = 0;
    this.stopWatch?.();
    this.stopWatch = null;
    this.stopPrefs?.();
    this.stopPrefs = null;
    this.engine?.stop();
    this.engine = null;
    this.repo.setRemote(null);
  }
}

const toStored = (s: { token: string; user: { id: string; name: string } }): StoredSession => ({
  token: s.token,
  user: s.user.name,
  id: s.user.id
});

export const syncClient = new SyncClient();
