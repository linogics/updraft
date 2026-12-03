import { Code } from '@connectrpc/connect';

import { m } from '../paraglide/messages';
import { toast } from '../state/toast.svelte';
import type { IndexedDbFlightRepository } from '../storage/indexeddb';
import { ApiError, type ItemWrite, QuotaError, type SyncApi, type WriteResult } from './api/http';
import { OfflineError } from './errors';
import type { SyncCollection } from './types';

/** What the repository writes to while a server is configured and the user is signed in. */
export interface RemoteWriter {
  /** Creates the item when `version` is null, else updates it. A lost race comes back as `ok: false`. */
  put(collection: SyncCollection, id: string, write: ItemWrite, version: string | null): Promise<WriteResult>;
  /** `gone` means the server never had the item, which counts as done. */
  delete(collection: SyncCollection, id: string, version: string): Promise<WriteResult | 'gone'>;
  /** Uploads the track files of a flight the server accepted. */
  uploadTracks(id: string): Promise<void>;
}

/** An unreachable server fails a `fetch` with a TypeError. */
async function reachable<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new OfflineError();

  try {
    return await fn();
  } catch (e) {
    if (e instanceof QuotaError) toast(m.sync_quota_exceeded());
    throw e instanceof TypeError ? new OfflineError() : e;
  }
}

/** Files are written once. The server saying "already there" or "no such flight" both end the job. */
export async function uploadTracks(repo: IndexedDbFlightRepository, api: SyncApi, id: string) {
  const meta = await repo.getMeta('flights', id);
  const pushed = meta?.tracksPushed;
  if (!pushed) return;

  const upload = await repo.trackUpload(id);
  try {
    if (upload) {
      if (!pushed.original && upload.original) await api.putTrack(id, upload.original.bytes, upload.original.type);
      await repo.markTracksPushed(id, { original: true });
      if (!pushed.json) await api.putFixes(id, upload.fixes);
    }
  } catch (e) {
    // A file over the server limit is never going to fit, retrying every run would only repeat the failure.
    if (!(e instanceof ApiError && e.code === Code.InvalidArgument)) throw e;
  }

  await repo.markTracksPushed(id, { original: true, json: true });
}

export function createRemote(api: SyncApi, repo: IndexedDbFlightRepository): RemoteWriter {
  return {
    put: (collection, id, write, version) => reachable(() => api.putItem(collection, id, write, version)),
    delete: (collection, id, version) => reachable(() => api.deleteItem(collection, id, version)),
    uploadTracks: (id) => reachable(() => uploadTracks(repo, api, id))
  };
}
