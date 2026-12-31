import type { ClubStats } from '@linogics/updraft-analysis/club/stats';
import type { Fix, Flight } from '@linogics/updraft-analysis/domain/model';
import type { XcScore } from '@linogics/updraft-analysis/xc/types';
import { type GliderDesign, parseDesign, serializeDesign } from '@linogics/updraft-glider/design';
import { type DBSchema, type IDBPDatabase, type IDBPTransaction, openDB } from 'idb';

import type { CoachRecord } from '../coach/local';
import { type CameraTracks, parseTracks } from '../domain/cameraPath';
import { cleanTags } from '../domain/logbook';
import { type Glider, parseGlider } from '../gliders/glider';
import { parseSavedPlan, type SavedPlan } from '../plan/saved';
import { toast } from '../state/toast.svelte';
import { type DesignRecord, type Item, QuotaError } from '../sync/api/http';
import { ConflictError, OfflineError } from '../sync/errors';
import type { RemoteWriter } from '../sync/remote';
import { EMPTY_SYNC_STATE, type Original, type SyncCollection, type SyncMeta, type SyncState } from '../sync/types';
import { leagueCacheId } from '../xc/leagues';
import { notifyLocalChange } from './localChange';
import { type Backup, type FlightSummary, type ManualEntry, type MetaPatch, summarize } from './repository';
import { isCameraData, isFlightData } from './validate';

/** What the logbook stores per flight. `club` is what club rankings read, it is not part of the public summary. */
export type StoredSummary = FlightSummary & { club?: ClubStats };

interface CameraPath {
  /** Sorted flight ids joined with '|'. */
  key: string;
  tracks: CameraTracks;
}

interface TrackRecord {
  id: string;
  fixes: Fix[];
}

interface XcRecord {
  /** `${flightId}|${league}`. */
  key: string;
  flightId: string;
  score: XcScore | null;
}

interface BadgeStatsRecord {
  /** `${flightId}|${league}`. */
  key: string;
  flightId: string;
  stats: ClubStats;
}

/** The last design the server sent for an owner, as it is stored there. */
interface CachedDesign {
  owner: string;
  revision: string;
  design: unknown;
}

interface FlightDb extends DBSchema {
  summaries: { key: string; value: StoredSummary };
  tracks: { key: string; value: TrackRecord };
  originals: { key: string; value: Original };
  cameraPaths: { key: string; value: CameraPath };
  xcScores: { key: string; value: XcRecord; indexes: { flightId: string } };
  badgeStats: { key: string; value: BadgeStatsRecord; indexes: { flightId: string } };
  coachStats: { key: string; value: CoachRecord };
  sync: { key: string; value: SyncMeta };
  syncState: { key: string; value: SyncState };
  routes: { key: string; value: SavedPlan };
  gliders: { key: string; value: Glider };
  designs: { key: string; value: CachedDesign };
}

const STORES = [
  'summaries',
  'tracks',
  'originals',
  'cameraPaths',
  'xcScores',
  'badgeStats',
  'coachStats',
  'sync',
  'syncState',
  'routes',
  'gliders',
  'designs'
] as const;

type Tx = IDBPTransaction<FlightDb, typeof STORES, 'readwrite'>;
type Data = Record<string, unknown>;
type LocalCollection = 'flights' | 'camera-paths' | 'routes' | 'gliders';

/** Metadata fields a user edit may change. `club` is set by the share flow. */
export type StoredMetaPatch = MetaPatch & { club?: ClubStats | null };

const clean = (o: Data): Data => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** The synced `data` of a flight: the summary without its id. Manual is derived from `hasTrack`. */
export function flightData(s: StoredSummary): Data {
  const { id: _id, manual: _manual, ...rest } = s;
  return clean(rest);
}

const fromData = (id: string, data: Data): StoredSummary =>
  ({ id, ...data, ...(data.hasTrack === true ? {} : { manual: true }) }) as unknown as StoredSummary;

/**
 * Every changed top level field gets the current time, which is what the server keeps per field.
 * `prev` is undefined for an item the server does not have yet.
 */
function nextTimes(meta: SyncMeta | undefined, prev: Data | undefined, next: Data): Record<string, number> {
  const times = { ...meta?.times };
  const now = Date.now();
  for (const k of new Set([...Object.keys(prev ?? {}), ...Object.keys(next)])) {
    // Strictly increasing per field, so a rewrite within the same millisecond still counts as newer.
    if (JSON.stringify(prev?.[k]) !== JSON.stringify(next[k])) times[k] = Math.max(now, (times[k] ?? 0) + 1);
  }

  return times;
}

/** Order-independent key for a set of flights. */
const xcKey = (flightId: string, league: string) => `${flightId}|${leagueCacheId(league)}`;

const pathKey = (flightIds: string[]) => [...flightIds].sort().join('|');

/** Drops the figures computed from the track of a flight, so they are computed again. */
async function removeDerived(tx: Tx, id: string) {
  const scores = tx.objectStore('xcScores');
  const stats = tx.objectStore('badgeStats');
  await Promise.all([
    tx.objectStore('coachStats').delete(id),
    ...(await scores.index('flightId').getAllKeys(id)).map((k) => scores.delete(k)),
    ...(await stats.index('flightId').getAllKeys(id)).map((k) => stats.delete(k))
  ]);
}

async function removeFlightRecords(tx: Tx, id: string) {
  await Promise.all([
    tx.objectStore('summaries').delete(id),
    tx.objectStore('tracks').delete(id),
    tx.objectStore('originals').delete(id),
    removeDerived(tx, id)
  ]);
}

/** A saved plan syncs as an item with the plan id as item id and the other fields as data. */
function planData({ id: _id, ...data }: SavedPlan): Data {
  return data;
}

/** A glider syncs like a saved plan: the id is the item id and the other fields are the data. */
function gliderData({ id: _id, ...data }: Glider): Data {
  return data;
}

export class IndexedDbFlightRepository {
  private opened: Promise<IDBPDatabase<FlightDb>> | undefined;
  private remote: RemoteWriter | null = null;

  constructor(private readonly name = 'updraft') {}

  /** Opened on first use, so a page that stores nothing creates no database. */
  private get db(): Promise<IDBPDatabase<FlightDb>> {
    return (this.opened ??= this.open());
  }

  private async open(): Promise<IDBPDatabase<FlightDb>> {
    // Version 6 split flights into metadata and track, added originals and new sync stores. Pre-release, so an
    // older database is recreated instead of converted. Version 7 adds saved plans, version 8 gliders version 9 cached glider designs
    // and version 10 cached coach figures, all keep everything else.
    return openDB<FlightDb>(this.name, 10, {
      upgrade(db, oldVersion) {
        if (oldVersion < 6) {
          for (const n of Array.from(db.objectStoreNames)) db.deleteObjectStore(n);

          db.createObjectStore('summaries', { keyPath: 'id' });
          db.createObjectStore('tracks', { keyPath: 'id' });
          db.createObjectStore('originals', { keyPath: 'id' });
          db.createObjectStore('cameraPaths', { keyPath: 'key' });
          db.createObjectStore('xcScores', { keyPath: 'key' }).createIndex('flightId', 'flightId');
          db.createObjectStore('badgeStats', { keyPath: 'key' }).createIndex('flightId', 'flightId');
          db.createObjectStore('sync', { keyPath: 'key' });
          db.createObjectStore('syncState');
        }

        if (oldVersion < 7) db.createObjectStore('routes', { keyPath: 'id' });
        if (oldVersion < 8) db.createObjectStore('gliders', { keyPath: 'id' });
        if (oldVersion < 9) db.createObjectStore('designs', { keyPath: 'owner' });
        if (oldVersion < 10) db.createObjectStore('coachStats', { keyPath: 'id' });
      }
    });
  }

  private async write<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    const tx = (await this.db).transaction(STORES, 'readwrite');
    const [result] = await Promise.all([fn(tx), tx.done]);
    return result;
  }

  /** Set while a server is configured and the user is signed in. Writes go there first. */
  setRemote(remote: RemoteWriter | null) {
    this.remote = remote;
  }

  /**
   * Without a server this is a plain local write. With one, the server gets the change first and the cache
   * changes only after it accepted. `next` undefined means a delete. `base` replaces the known server version
   * (null creates the item), for the upload to an account. An IndexedDB transaction cannot stay open across a network call, so the
   * request sits between the read and the local transaction.
   */
  private async commit(
    collection: SyncCollection,
    id: string,
    change: { prev?: Data; next?: Data; hasTrack?: boolean },
    local: (tx: Tx) => Promise<void>,
    base?: string | null
  ): Promise<void> {
    const remote = this.remote;
    if (!remote) {
      await this.write(local);
      return;
    }

    const key = `${collection}:${id}`;
    const meta = base !== undefined ? undefined : await (await this.db).get('sync', key);
    if (!change.next) {
      // An item the server never had has nothing to delete there.
      if (meta?.version) {
        const res = await remote.delete(collection, id, meta.version).catch((e) => {
          if (e instanceof QuotaError || e instanceof OfflineError) return e;
          throw e;
        });

        if (res instanceof Error) {
          // The delete stays local. The tombstone is sent by a later sync run, in the order it was refused.
          const pending = meta.pending ?? (await this.nextPending());
          await this.write(async (tx) => {
            await local(tx);
            await tx
              .objectStore('sync')
              .put({ key, collection, id, version: meta.version, times: meta.times, pending, deleted: true });
          });
          return;
        }

        if (res !== 'gone' && !res.ok) {
          await this.unpend(key);
          await this.lost(collection, res.item);
        }
      }

      await this.write(async (tx) => {
        await local(tx);
        await tx.objectStore('sync').delete(key);
      });
      return;
    }

    const times = nextTimes(meta, meta ? change.prev : undefined, change.next);
    const put = (version: string | null) =>
      remote.put(collection, id, { data: change.next!, times }, version).catch((e) => {
        if (e instanceof QuotaError || e instanceof OfflineError) return e;
        throw e;
      });

    let res = await put(base ?? (meta?.version || null));
    // A re-create raced its own queued delete, which reached the server first. Revive the tombstone.
    if (!(res instanceof Error) && !res.ok && meta?.deleted && res.item.deleted) res = await put(res.item.version);
    const tracksPushed = meta?.tracksPushed ?? (change.hasTrack ? { original: false, json: false } : undefined);
    if (res instanceof Error) {
      // The write stays local and is pushed by a later sync run, in the order it was refused.
      const pending = meta?.pending ?? (await this.nextPending());
      await this.write(async (tx) => {
        await local(tx);
        await tx.objectStore('sync').put({
          key,
          collection,
          id,
          version: meta?.version ?? '',
          times,
          pending,
          ...(tracksPushed ? { tracksPushed } : {})
        });
      });
      return;
    }

    if (!res.ok) {
      await this.unpend(key);
      await this.lost(collection, res.item);
    }

    await this.write(async (tx) => {
      await local(tx);
      await tx.objectStore('sync').put({
        key,
        collection,
        id,
        version: res.item.version,
        times,
        ...(tracksPushed ? { tracksPushed } : {})
      });
    });

    // The item is safe on the server. A failed upload is retried by the next pull.
    if (tracksPushed) await remote.uploadTracks(id).catch(() => {});
  }

  /** Pushes the writes the server did not take yet, oldest first. A quota or offline failure stops the run. */
  async retryPending(): Promise<void> {
    const remote = this.remote;
    if (!remote) return;

    const db = await this.db;
    const queue = (await db.getAll('sync')).filter((x) => x.pending !== undefined);
    for (const snap of queue.sort((x, y) => x.pending! - y.pending!)) {
      if (snap.deleted) {
        const res = await remote.delete(snap.collection, snap.id, snap.version);
        // A re-create made while the request was in flight replaced the tombstone. If it still builds on the
        // deleted version, it now builds on the tombstone, so its next write revives the item.
        const same = await this.write(async (tx) => {
          const sync = tx.objectStore('sync');
          const cur = await sync.get(snap.key);
          if (cur && !cur.deleted && cur.version === snap.version && (res === 'gone' || res.ok)) {
            await sync.put({ ...cur, version: res === 'gone' ? '' : res.item.version });
          }

          if (!cur?.deleted) return false;

          await sync.delete(snap.key);
          return true;
        });

        if (same && res !== 'gone' && !res.ok) {
          // The server copy changed, so it comes back like for a lost race.
          await this.lost(snap.collection, res.item).catch((e) => {
            if (!(e instanceof ConflictError)) throw e;
          });
        }

        continue;
      }

      // The meta is read before the data, so an edit in between only leaves the item pending for another run.
      const data = await this.readData(snap.collection, snap.id);
      if (!data) {
        await db.delete('sync', snap.key);
        continue;
      }

      const res = await remote.put(snap.collection, snap.id, { data, times: snap.times }, snap.version || null);
      // An edit made while the request was in flight keeps the item pending with its newer times.
      const unchanged = await this.write(async (tx) => {
        const sync = tx.objectStore('sync');
        const cur = await sync.get(snap.key);
        if (!cur) return false;

        const same = cur.pending === snap.pending && JSON.stringify(cur.times) === JSON.stringify(snap.times);
        const { pending: _p, ...settled } = cur;
        if (res.ok) {
          await sync.put(same ? { ...settled, version: res.item.version } : { ...cur, version: res.item.version });
        } else if (same) await sync.put(settled);
        return same;
      });

      if (!res.ok && unchanged) {
        // Not pending any more, so the server copy replaces the local one like for a lost race.
        await this.lost(snap.collection, res.item).catch((e) => {
          if (!(e instanceof ConflictError)) throw e;
        });
      }
    }
  }

  /** Strictly increasing, so the refusal order survives equal clock readings. */
  private async nextPending() {
    const all = await (await this.db).getAll('sync');
    return Math.max(0, ...all.map((x) => x.pending ?? 0)) + 1;
  }

  private async unpend(key: string) {
    const db = await this.db;
    const meta = await db.get('sync', key);
    if (meta) {
      const { pending: _p, ...rest } = meta;
      await db.put('sync', rest);
    }
  }

  /** The server holds another version, so the cache takes it and the user applies the change again. */
  private async lost(collection: SyncCollection, item: Item): Promise<never> {
    await this.applyRemote(collection, item);
    const error = new ConflictError();
    toast(error.message);
    throw error;
  }

  private async putFlight(flight: Flight, original?: Original) {
    const prev = await this.summary(flight.id);
    const summary = summarize(flight);
    await this.commit(
      'flights',
      flight.id,
      { prev: prev && flightData(prev), next: flightData(summary), hasTrack: true },
      (tx) =>
        Promise.all([
          tx.objectStore('summaries').put(summary),
          tx.objectStore('tracks').put({ id: flight.id, fixes: flight.fixes }),
          original ? tx.objectStore('originals').put(original) : tx.objectStore('originals').delete(flight.id),
          // A longer track, such as a live flight saved again, makes the stored figures stale.
          prev && prev.fixCount !== summary.fixCount ? removeDerived(tx, flight.id) : undefined
        ]).then(() => {})
    );
  }

  private async putManual(summary: StoredSummary) {
    const prev = await this.summary(summary.id);
    await this.commit(
      'flights',
      summary.id,
      { prev: prev && flightData(prev), next: flightData(summary) },
      async (tx) => {
        await tx.objectStore('summaries').put(summary);
      }
    );
  }

  private deleteFlight(id: string) {
    return this.commit('flights', id, {}, (tx) => removeFlightRecords(tx, id));
  }

  private async putPlan(plan: SavedPlan) {
    const prev = await (await this.db).get('routes', plan.id);
    await this.commit('routes', plan.id, { prev: prev && planData(prev), next: planData(plan) }, async (tx) => {
      await tx.objectStore('routes').put(plan);
    });
  }

  private deletePlanItem(id: string) {
    return this.commit('routes', id, {}, async (tx) => {
      await tx.objectStore('routes').delete(id);
    });
  }

  private async putGlider(glider: Glider) {
    const prev = await (await this.db).get('gliders', glider.id);
    await this.commit(
      'gliders',
      glider.id,
      { prev: prev && gliderData(prev), next: gliderData(glider) },
      async (tx) => {
        await tx.objectStore('gliders').put(glider);
      }
    );
  }

  private deleteGliderItem(id: string) {
    return this.commit('gliders', id, {}, async (tx) => {
      await tx.objectStore('gliders').delete(id);
    });
  }

  private async putCameraPath(record: CameraPath) {
    const prev = await (await this.db).get('cameraPaths', record.key);
    await this.commit(
      'camera-paths',
      record.key,
      { prev: prev && { tracks: prev.tracks }, next: { tracks: record.tracks } },
      async (tx) => {
        await tx.objectStore('cameraPaths').put(record);
      }
    );
  }

  private deleteCameraPath(key: string) {
    return this.commit('camera-paths', key, {}, async (tx) => {
      await tx.objectStore('cameraPaths').delete(key);
    });
  }

  /** Camera tracks for a set of flights. The order of ids does not matter. Defaults when none saved. */
  async getCameraTracks(flightIds: string[]): Promise<CameraTracks> {
    // Records of the old keyframe format have no tracks and fall back to the defaults.
    const record: { tracks?: unknown } | undefined = await (await this.db).get('cameraPaths', pathKey(flightIds));
    return parseTracks(record?.tracks);
  }

  async saveCameraTracks(flightIds: string[], tracks: CameraTracks): Promise<void> {
    await this.putCameraPath({ key: pathKey(flightIds), tracks });
    notifyLocalChange();
  }

  /** Cached XC score. Undefined when never computed, null when computed but nothing scored. Dropped with the flight. */
  async getXcScore(flightId: string, league: string): Promise<XcScore | null | undefined> {
    return (await (await this.db).get('xcScores', xcKey(flightId, league)))?.score;
  }

  async putXcScore(flightId: string, league: string, score: XcScore | null): Promise<void> {
    await (await this.db).put('xcScores', { key: xcKey(flightId, league), flightId, score });
  }

  /** Cached club stats of a flight for the local badges. Undefined when never computed. Dropped with the flight. */
  async getBadgeStats(flightId: string, league: string): Promise<ClubStats | undefined> {
    return (await (await this.db).get('badgeStats', xcKey(flightId, league)))?.stats;
  }

  async putBadgeStats(flightId: string, league: string, stats: ClubStats): Promise<void> {
    await (await this.db).put('badgeStats', { key: xcKey(flightId, league), flightId, stats });
  }

  /** Cached coach figures of a flight. Dropped with the flight. */
  async getCoachStats(flightId: string): Promise<CoachRecord | undefined> {
    return (await this.db).get('coachStats', flightId);
  }

  async putCoachStats(record: CoachRecord): Promise<void> {
    await this.write(async (tx) => {
      // The flight may have been deleted while its figures were computed.
      if (await tx.objectStore('summaries').get(record.id)) await tx.objectStore('coachStats').put(record);
    });
  }

  async list(): Promise<StoredSummary[]> {
    const all = await (await this.db).getAll('summaries');
    return all.sort((a, b) => b.date.localeCompare(a.date) || b.startTime - a.startTime);
  }

  /** The flight with its track. Undefined for a manual entry, an unknown id or a flight whose track is not here yet. */
  async get(id: string): Promise<Flight | undefined> {
    const db = await this.db;
    const [summary, track] = await Promise.all([db.get('summaries', id), db.get('tracks', id)]);
    if (!summary || !track) return undefined;

    const {
      fixCount: _a,
      startTime: _b,
      endTime: _c,
      maxAlt: _d,
      trackKm: _e,
      hasTrack: _f,
      manual: _g,
      ...meta
    } = summary;
    return { ...meta, fixes: track.fixes };
  }

  /** Whether the logbook knows this id, with or without a track. */
  async summary(id: string): Promise<StoredSummary | undefined> {
    return (await this.db).get('summaries', id);
  }

  /** Stores a track fetched from the server. Not a local change, so nothing is pushed. */
  async storeTrack(id: string, fixes: Fix[]): Promise<void> {
    await this.write(async (tx) => {
      if (await tx.objectStore('summaries').get(id)) await tx.objectStore('tracks').put({ id, fixes });
    });
  }

  /** The original file is kept next to the track, `original` is left out for flights that came from nowhere. */
  async save(flight: Flight, original?: Original): Promise<void> {
    await this.putFlight(flight, original);
    notifyLocalChange();
  }

  async delete(id: string): Promise<void> {
    await this.deleteFlight(id);
    notifyLocalChange();
  }

  async saveManual(e: ManualEntry): Promise<void> {
    const startTime = new Date(`${e.date}T12:00:00`).getTime();
    await this.putManual({
      id: e.id ?? crypto.randomUUID(),
      sourceName: '',
      pilot: e.pilot,
      glider: e.glider,
      site: e.site,
      date: e.date,
      notes: e.notes,
      fixCount: 0,
      startTime,
      endTime: startTime + e.durationMin * 60_000,
      hasTrack: false,
      manual: true
    });
    notifyLocalChange();
  }

  async updateMeta(id: string, patch: StoredMetaPatch): Promise<void> {
    const prev = await this.summary(id);
    if (!prev) return;

    const { club: clubPatch, ...fields } = patch;
    // A bad date would break sorting and grouping, so keep the old one.
    if (fields.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(fields.date)) delete fields.date;
    const next = { ...prev, ...fields } as StoredSummary;
    if (fields.visibility === 'private') delete next.visibility;

    if (fields.tags) {
      const tags = cleanTags(fields.tags);
      if (tags.length) next.tags = tags;
      else delete next.tags;
    }

    if (fields.date !== undefined && !prev.hasTrack) {
      // A manual entry sits at noon of its date, so its times follow the date.
      const startTime = new Date(`${fields.date}T12:00:00`).getTime();
      next.endTime = startTime + (prev.endTime - prev.startTime);
      next.startTime = startTime;
    }

    if (clubPatch === null) delete next.club;
    else if (clubPatch) next.club = clubPatch;
    else if (prev.club) {
      const { pilot, glider, site } = patch;
      next.club = {
        ...prev.club,
        ...(fields.date !== undefined && { date: fields.date }),
        ...(pilot !== undefined && { pilot }),
        ...(glider !== undefined && { glider }),
        ...(site !== undefined && { site })
      };
    }

    await this.commit(
      'flights',
      id,
      { prev: flightData(prev), next: flightData(next), hasTrack: next.hasTrack },
      async (tx) => {
        await tx.objectStore('summaries').put(next);
      }
    );
    notifyLocalChange();
  }

  /** Flights with a local track, manual entries and camera paths. Prefs and token are added by the backup layer. */
  async exportAll(): Promise<Backup> {
    const db = await this.db;
    const [summaries, tracks, cameraPaths, routes, gliders] = await Promise.all([
      db.getAll('summaries'),
      db.getAll('tracks'),
      db.getAll('cameraPaths'),
      this.listPlans(),
      this.listGliders()
    ]);
    const flights = (await Promise.all(tracks.map((t) => this.get(t.id)))).filter((f): f is Flight => !!f);
    const withTrack = new Set(tracks.map((t) => t.id));
    return {
      app: 'updraft',
      version: 1,
      exportedAt: new Date().toISOString(),
      flights,
      manual: summaries
        .filter((s) => !s.hasTrack || !withTrack.has(s.id))
        .map((s): FlightSummary => ({ ...s, hasTrack: false, manual: true })),
      cameraPaths,
      routes,
      gliders,
      prefs: {}
    };
  }

  /** One write per record, so with a server each one goes through the gate. A failure leaves the earlier ones in. */
  async importAll(backup: Backup, mode: 'merge' | 'replace'): Promise<void> {
    try {
      if (mode === 'replace') {
        const keep = (ids: string[]) => new Set(ids);
        const flights = keep([...backup.flights.map((f) => f.id), ...backup.manual.map((e) => e.id)]);
        const paths = keep(backup.cameraPaths.map((c) => c.key));
        const routes = keep((backup.routes ?? []).map((p) => p.id));
        const gliders = keep((backup.gliders ?? []).map((g) => g.id));
        const db = await this.db;
        for (const id of await db.getAllKeys('summaries')) if (!flights.has(id)) await this.deleteFlight(id);
        for (const key of await db.getAllKeys('cameraPaths')) if (!paths.has(key)) await this.deleteCameraPath(key);
        for (const key of await db.getAllKeys('routes')) if (!routes.has(key)) await this.deletePlanItem(key);
        for (const key of await db.getAllKeys('gliders')) if (!gliders.has(key)) await this.deleteGliderItem(key);
        // Scores are derived, a replaced flight may have another track.
        await Promise.all([db.clear('xcScores'), db.clear('badgeStats'), db.clear('coachStats')]);
      }

      for (const f of backup.flights) await this.putFlight(f);
      for (const e of backup.manual) await this.putManual({ ...e, hasTrack: false, manual: true });
      for (const c of backup.cameraPaths) await this.putCameraPath(c);
      for (const p of backup.routes ?? []) await this.putPlan(p);
      for (const g of backup.gliders ?? []) await this.putGlider(g);
    } finally {
      notifyLocalChange();
    }
  }

  /** Saved planner routes, most recently changed first. Invalid records are skipped. */
  async listPlans(): Promise<SavedPlan[]> {
    const all = await (await this.db).getAll('routes');
    return all
      .map(parseSavedPlan)
      .filter((p): p is SavedPlan => !!p)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getPlan(id: string): Promise<SavedPlan | undefined> {
    return parseSavedPlan(await (await this.db).get('routes', id)) ?? undefined;
  }

  async savePlan(plan: SavedPlan): Promise<void> {
    await this.putPlan(plan);
    notifyLocalChange();
  }

  async deletePlan(id: string): Promise<void> {
    await this.deletePlanItem(id);
    notifyLocalChange();
  }

  /** Glider profiles by name. Invalid records are skipped. */
  async listGliders(): Promise<Glider[]> {
    const all = await (await this.db).getAll('gliders');
    return all
      .map(parseGlider)
      .filter((g): g is Glider => !!g)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async saveGlider(glider: Glider): Promise<void> {
    await this.putGlider(glider);
    notifyLocalChange();
  }

  async deleteGlider(id: string): Promise<void> {
    await this.deleteGliderItem(id);
    notifyLocalChange();
  }

  /** The cached designs of these owners. Records this version cannot read are left out. */
  async listDesigns(owners: string[]): Promise<Map<string, GliderDesign>> {
    const db = await this.db;
    const found = new Map<string, GliderDesign>();
    for (const r of await Promise.all(owners.map((o) => db.get('designs', o)))) {
      const design = r && parseDesign(r.design);
      if (r && design) found.set(r.owner, design);
    }

    return found;
  }

  /** Stores the answer of the server for `asked`. An owner without a design in it loses the cached one. */
  async cacheDesigns(asked: string[], found: Map<string, DesignRecord>): Promise<void> {
    await this.write(async (tx) => {
      const store = tx.objectStore('designs');
      await Promise.all(
        asked.map((owner) => {
          const r = found.get(owner);
          return r
            ? store.put({ owner, revision: r.revision, design: serializeDesign(r.design) })
            : store.delete(owner);
        })
      );
    });
  }

  async clearDesigns(): Promise<void> {
    await (await this.db).clear('designs');
  }

  /** The ids of every local record per collection. */
  async localIds(): Promise<Record<SyncCollection, string[]>> {
    const db = await this.db;
    const [flights, cameraPaths, routes, gliders] = await Promise.all([
      db.getAllKeys('summaries'),
      db.getAllKeys('cameraPaths'),
      db.getAllKeys('routes'),
      db.getAllKeys('gliders')
    ]);
    return { flights, 'camera-paths': cameraPaths, routes, gliders };
  }

  /**
   * Puts every local record on the server. `versions` holds the server version of the items it already has,
   * a record without one is created. A record that fails is listed and the others still go.
   */
  async uploadAll(
    versions: Partial<Record<SyncCollection, Map<string, string>>> = {}
  ): Promise<{ collection: SyncCollection; id: string; error: string }[]> {
    const failures: { collection: SyncCollection; id: string; error: string }[] = [];
    const db = await this.db;
    const send = async (collection: SyncCollection, id: string, next: Data, hasTrack?: boolean) => {
      try {
        await this.commit(collection, id, { next, hasTrack }, async () => {}, versions[collection]?.get(id) ?? null);
      } catch (e) {
        failures.push({ collection, id, error: e instanceof Error ? e.message : String(e) });
      }
    };

    for (const s of await db.getAll('summaries')) await send('flights', s.id, flightData(s), s.hasTrack);
    for (const c of await db.getAll('cameraPaths')) await send('camera-paths', c.key, { tracks: c.tracks });
    for (const p of await this.listPlans()) await send('routes', p.id, planData(p));
    for (const g of await this.listGliders()) await send('gliders', g.id, gliderData(g));
    return failures;
  }

  /** Removes every logbook record and all sync data. Settings and plugins live elsewhere and stay. */
  async wipe(): Promise<void> {
    await this.write(async (tx) => {
      await Promise.all(STORES.map((n) => tx.objectStore(n).clear()));
    });
    notifyLocalChange();
  }

  /** Forgets the server. The records stay as plain local records. */
  async clearSync(): Promise<void> {
    await this.write(async (tx) => {
      await Promise.all(
        ['sync', 'syncState', 'designs'].map((n) => tx.objectStore(n as (typeof STORES)[number]).clear())
      );
    });
  }

  async getSyncState(): Promise<SyncState> {
    return (await (await this.db).get('syncState', 'state')) ?? EMPTY_SYNC_STATE;
  }

  async setSyncState(state: SyncState): Promise<void> {
    await (await this.db).put('syncState', state, 'state');
  }

  async getMeta(collection: SyncCollection, id: string): Promise<SyncMeta | undefined> {
    return (await this.db).get('sync', `${collection}:${id}`);
  }

  async metas(collection: SyncCollection): Promise<SyncMeta[]> {
    return (await (await this.db).getAll('sync')).filter((m) => m.collection === collection);
  }

  /** The synced data of a local flight or camera path, undefined when the record is gone. */
  async readData(collection: LocalCollection, id: string): Promise<Data | undefined> {
    const db = await this.db;
    if (collection === 'flights') {
      const s = await db.get('summaries', id);
      return s && flightData(s);
    }

    if (collection === 'routes') {
      const p = await db.get('routes', id);
      return p && planData(p);
    }

    if (collection === 'gliders') {
      const g = await db.get('gliders', id);
      return g && gliderData(g);
    }

    const c = await db.get('cameraPaths', id);
    return c && { tracks: c.tracks };
  }

  /** The files a flight uploads. `original` is missing for flights that never had a file. */
  async trackUpload(id: string): Promise<{ fixes: Fix[]; original?: Original } | undefined> {
    const db = await this.db;
    const track = await db.get('tracks', id);
    return track && { fixes: track.fixes, original: await db.get('originals', id) };
  }

  async markTracksPushed(id: string, done: Partial<{ original: boolean; json: boolean }>): Promise<void> {
    const db = await this.db;
    const meta = await db.get('sync', `flights:${id}`);
    if (meta?.tracksPushed) await db.put('sync', { ...meta, tracksPushed: { ...meta.tracksPushed, ...done } });
  }

  /** Applies an item from the feed or from a lost race. The server copy replaces the cached one. Invalid data is skipped. */
  async applyRemote(collection: LocalCollection, item: Item): Promise<'applied' | 'skipped' | 'invalid'> {
    return this.write(async (tx) => {
      const key = `${collection}:${item.id}`;
      const sync = tx.objectStore('sync');
      const meta = await sync.get(key);
      // Our own write comes back in the feed, there is nothing new in it.
      if (meta?.version === item.version) return 'skipped';
      // A write the server did not take yet is newer than the feed, retryPending settles it.
      if (meta?.pending !== undefined) return 'skipped';

      if (item.deleted) {
        if (collection === 'flights') await removeFlightRecords(tx, item.id);
        else if (collection === 'routes') await tx.objectStore('routes').delete(item.id);
        else if (collection === 'gliders') await tx.objectStore('gliders').delete(item.id);
        else await tx.objectStore('cameraPaths').delete(item.id);
        await sync.delete(key);
        return 'applied';
      }

      const data = item.data ?? {};
      const valid =
        collection === 'flights'
          ? isFlightData(data)
          : collection === 'routes'
            ? !!parseSavedPlan({ id: item.id, ...data })
            : collection === 'gliders'
              ? !!parseGlider({ id: item.id, ...data })
              : isCameraData(data);
      if (!valid) return 'invalid';

      await this.writeData(tx, collection, item.id, data);
      await sync.put({
        key,
        collection,
        id: item.id,
        version: item.version,
        times: item.times ?? {},
        // Tracks of a remote flight are already there, this device never uploads them.
        ...(collection === 'flights' ? { tracksPushed: meta?.tracksPushed ?? { original: true, json: true } } : {})
      });
      return 'applied';
    });
  }

  private async writeData(tx: Tx, collection: LocalCollection, id: string, data: Data) {
    if (collection === 'flights') {
      await tx.objectStore('summaries').put(fromData(id, data));
    } else if (collection === 'routes') {
      // Validated on the way in.
      await tx.objectStore('routes').put({ id, ...data } as SavedPlan);
    } else if (collection === 'gliders') {
      await tx.objectStore('gliders').put({ id, ...data } as Glider);
    } else {
      await tx.objectStore('cameraPaths').put({ key: id, tracks: data.tracks as CameraTracks });
    }
  }
}
