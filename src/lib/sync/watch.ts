import type { ItemCollection, SyncApi } from './api/http';

const MIN_WAIT_MS = 1000;
const MAX_WAIT_MS = 60_000;

export interface WatchHandlers {
  /** Asks for a pull of the account feeds. */
  pull(): void;
  /** The feed of this club changed. */
  club(id: string): void;
  /** The notification list changed. */
  notifications(): void;
  /** A glider design of the pilot or of a club mate changed. */
  gliderDesigns(): void;
  /** Whether this device already pulled the feed up to `cursor`. */
  seen(collection: ItemCollection, cursor: string): Promise<boolean>;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });

/**
 * Keeps a WatchChanges stream open until the returned function is called. The server may end a stream at any time,
 * so the next one opens after a short wait, and the wait grows after each failure. Focus and online events still
 * pull, so a proxy that drops streams only makes updates slower.
 */
export function watch(api: SyncApi, on: WatchHandlers, wait = sleep): () => void {
  const ctrl = new AbortController();
  void (async () => {
    let delay = MIN_WAIT_MS;
    while (!ctrl.signal.aborted) {
      try {
        await api.watchChanges(ctrl.signal, async (e) => {
          if ('notifications' in e) on.notifications();
          else if ('gliderDesigns' in e) on.gliderDesigns();
          else if ('clubId' in e) on.club(e.clubId);
          else if (!(await on.seen(e.collection, e.cursor))) on.pull();
        });
        delay = MIN_WAIT_MS;
      } catch {
        delay = Math.min(delay * 2, MAX_WAIT_MS);
      }

      if (!ctrl.signal.aborted) await wait(delay, ctrl.signal);
    }
  })();

  return () => ctrl.abort();
}
