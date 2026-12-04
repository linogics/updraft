import { m } from '../paraglide/messages';
import type { IndexedDbFlightRepository } from '../storage/indexeddb';
import { ApiError, type Item, QuotaError, type SyncApi } from './api/http';
import { CURSOR_EXPIRED } from './api/retry';
import { uploadTracks } from './remote';
import { SYNC_COLLECTIONS, type SyncCollection } from './types';

export type SyncStatus = 'idle' | 'syncing' | 'error' | 'offline';

export interface SyncOptions {
  /** Calls within this time after a run are ignored. */
  cooldownMs?: number;
  /** Called after a pull applied at least one change. */
  onApplied?: (count: number) => void;
  /** Largest feed page the server allows. */
  maxPage?: number;
  /** Synced account prefs, read on each run. */
  prefs?: { sync(): Promise<void> };
}

export class SyncEngine {
  status = $state<SyncStatus>('idle');
  lastSyncAt = $state<number | null>(null);
  lastError = $state<string | null>(null);

  private running: Promise<void> | null = null;
  private soon: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastEnd = 0;
  private started = false;
  private readonly cooldownMs: number;
  private readonly onApplied?: (count: number) => void;
  private readonly maxPage: number;
  private readonly prefs?: { sync(): Promise<void> };

  constructor(
    private repo: IndexedDbFlightRepository,
    private api: SyncApi,
    opts: SyncOptions = {}
  ) {
    this.cooldownMs = opts.cooldownMs ?? 5000;
    this.onApplied = opts.onApplied;
    this.maxPage = Math.min(opts.maxPage ?? 100, 200);
    this.prefs = opts.prefs;
  }

  /** Pulls the server changes and retries unfinished track uploads. Never throws, failures show up in `status` and `lastError`. */
  syncNow(): Promise<void> {
    if (this.running) return this.running;
    if (Date.now() - this.lastEnd < this.cooldownMs) return Promise.resolve();

    this.running = this.run().finally(() => {
      this.running = null;
      this.lastEnd = Date.now();
    });
    return this.running;
  }

  /** The server said a feed changed. Pulls once the current run and the cooldown are over. */
  pullSoon() {
    this.soon ??= (this.running ?? Promise.resolve())
      .then(
        () =>
          new Promise<void>((resolve) => {
            this.timer = setTimeout(resolve, Math.max(0, this.lastEnd + this.cooldownMs - Date.now()));
          })
      )
      .then(() => {
        this.soon = null;
        return this.syncNow();
      });
  }

  start() {
    if (this.started) return;

    this.started = true;
    window.addEventListener('focus', this.trigger);
    window.addEventListener('online', this.trigger);
    this.trigger();
  }

  stop() {
    clearTimeout(this.timer);
    window.removeEventListener('focus', this.trigger);
    window.removeEventListener('online', this.trigger);
    this.started = false;
  }

  private trigger = () => void this.syncNow();

  private async run() {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.status = 'offline';
      return;
    }

    this.status = 'syncing';
    try {
      let applied = 0;
      for (const collection of SYNC_COLLECTIONS) {
        applied += await this.pull(collection);
      }

      await this.prefs?.sync();
      await this.repo.retryPending();
      await this.retryUploads();

      if (applied) this.onApplied?.(applied);
      this.status = 'idle';
      this.lastSyncAt = Date.now();
      this.lastError = null;
    } catch (e) {
      this.status = typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error';
      this.lastError = e instanceof QuotaError ? m.sync_quota_exceeded() : e instanceof Error ? e.message : String(e);
    }
  }

  /** Applies each streamed page and saves its cursor, so an interrupted run resumes after the last full page. */
  private async pull(collection: SyncCollection): Promise<number> {
    let cursor = (await this.repo.getSyncState()).cursors[collection] ?? null;
    let restarted = false;
    let applied = 0;
    // Set on a restart: the versions held before the full pull, and the ids it lists.
    let before: Map<string, string> | undefined;
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- plain data, not UI state
    const seen = new Set<string>();
    for (;;) {
      try {
        await this.api.listChanges(collection, cursor, this.maxPage, async (page) => {
          for (const item of page.items) {
            seen.add(item.id);
            if (await this.apply(collection, item)) applied++;
          }

          const state = await this.repo.getSyncState();
          await this.repo.setSyncState({ ...state, cursors: { ...state.cursors, [collection]: page.cursor } });
        });

        if (before) applied += await this.dropUnlisted(collection, before, seen);
        return applied;
      } catch (e) {
        // A cursor the server cannot serve any more means start again from the beginning.
        if (e instanceof ApiError && e.reason === CURSOR_EXPIRED && cursor !== null && !restarted) {
          cursor = null;
          restarted = true;
          // eslint-disable-next-line svelte/prefer-svelte-reactivity -- plain data, not UI state
          before = new Map((await this.repo.metas(collection)).map((m) => [m.id, m.version]));
          continue;
        }

        throw e;
      }
    }
  }

  /**
   * The server may have purged the tombstones of old deletes, so a full pull is silent about them. An item the server
   * had, that the pull did not list and that nobody changed here meanwhile, was deleted there.
   */
  private async dropUnlisted(collection: SyncCollection, before: Map<string, string>, seen: Set<string>) {
    let dropped = 0;
    for (const meta of await this.repo.metas(collection)) {
      if (!meta.version || seen.has(meta.id) || before.get(meta.id) !== meta.version) continue;

      if (await this.apply(collection, { id: meta.id, version: '', deleted: true })) dropped++;
    }

    return dropped;
  }

  private async apply(collection: SyncCollection, item: Item): Promise<boolean> {
    return (await this.repo.applyRemote(collection, item)) === 'applied';
  }

  /** A flight whose files did not reach the server in the write is finished here. */
  private async retryUploads() {
    for (const meta of await this.repo.metas('flights')) {
      const t = meta.tracksPushed;
      if (t && !(t.original && t.json)) await uploadTracks(this.repo, this.api, meta.id);
    }
  }
}
