import { Code } from '@connectrpc/connect';

import { ApiError, type SyncApi } from './api/http';

/** The one prefs item of an account. */
export const PREFS_ID = 'account';
const TIMES_KEY = 'updraft.prefsTimes';
const TRIES = 3;

/** The device side of the prefs sync, so the logic here does not depend on the UI state modules. */
export interface PrefsLocal {
  /** The current value of every synced pref, by key. Reads reactive state, so an effect can track it. */
  read(): Record<string, unknown>;
  /** Validates and applies one value from the server. */
  apply(key: string, value: unknown): void;
}

function loadTimes(): Record<string, number> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(TIMES_KEY) ?? 'null');
    return raw && typeof raw === 'object' ? (raw as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/**
 * Keeps the synced prefs of this device and the `account` item of the server equal. Each key has a change time, the
 * newer side wins per key. A server that cannot hold prefs switches this off for the session.
 */
export class PrefsSync {
  private times = loadTimes();
  private seen: Record<string, string>;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private off = false;
  private running: Promise<void> | null = null;

  constructor(
    private readonly api: Pick<SyncApi, 'getItem' | 'putItem'>,
    private readonly local: PrefsLocal,
    private readonly debounceMs = 2000
  ) {
    this.seen = this.snapshot();
  }

  /** Call after any local pref may have changed. Stamps the changed keys and schedules a write. */
  changed() {
    if (this.off) return;

    const now = this.snapshot();
    let any = false;
    for (const k of Object.keys(now)) {
      if (now[k] === this.seen[k]) continue;

      this.times[k] = Math.max(Date.now(), (this.times[k] ?? 0) + 1);
      any = true;
    }

    this.seen = now;
    if (!any) return;

    this.saveTimes();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync().catch(() => {}), this.debounceMs);
  }

  /** Reads the server item, applies what is newer there, writes what is newer here. Never throws for an unsupported server. */
  sync(): Promise<void> {
    this.running ??= this.run().finally(() => (this.running = null));
    return this.running;
  }

  /** Stops the timer and all further work. The times stay, offline changes still count at the next sign in. */
  dispose() {
    this.off = true;
    clearTimeout(this.timer);
  }

  private snapshot(): Record<string, string> {
    return Object.fromEntries(Object.entries(this.local.read()).map(([k, v]) => [k, JSON.stringify(v)]));
  }

  private saveTimes() {
    try {
      localStorage.setItem(TIMES_KEY, JSON.stringify(this.times));
    } catch {
      // The times stay in memory for this session.
    }
  }

  private async run() {
    if (this.off) return;

    clearTimeout(this.timer);
    try {
      this.changed();
      let item = await this.api.getItem('prefs', PREFS_ID);
      for (let i = 0; i < TRIES; i++) {
        const data = item && !item.deleted ? (item.data ?? {}) : {};
        const remote = item?.times ?? {};
        let ahead = !item || item.deleted;
        for (const k of Object.keys(this.seen)) {
          const rt = remote[k] ?? 0;
          const lt = this.times[k] ?? 0;
          if (k in data && rt > lt) {
            this.local.apply(k, data[k]);
            this.times[k] = rt;
          } else if (lt > rt || ahead) {
            this.times[k] ||= Date.now();
            ahead = true;
          }
        }

        // Applied values are not local changes.
        this.seen = this.snapshot();
        this.saveTimes();
        if (!ahead) return;

        const times = Object.fromEntries(
          Object.keys(this.seen).map((k) => [k, Math.max(remote[k] ?? 0, this.times[k] ?? 0)])
        );
        const res = await this.api.putItem(
          'prefs',
          PREFS_ID,
          { data: this.local.read(), times },
          item && !item.deleted ? item.version : null
        );
        if (res.ok) return;

        item = res.item;
      }
    } catch (e) {
      if (e instanceof ApiError && (e.code === Code.Unimplemented || e.code === Code.InvalidArgument)) {
        this.dispose();
        return;
      }

      throw e;
    }
  }
}
