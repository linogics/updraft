import { vi } from 'vitest';

import type { IndexedDbFlightRepository } from '../storage/indexeddb';
import { type Item, SyncApi } from './api/http';
import { createMemoryServer, type MemoryServerOptions } from './api/memory-server';
import { createRemote } from './remote';
import type { SyncCollection } from './types';

export const BASE = 'http://sync.test';

/** Routes `fetch` calls straight into the in-memory reference server. */
export const serverFetch =
  (handle: (req: Request) => Promise<Response>): typeof fetch =>
  (input, init) =>
    handle(new Request(input, init));

export const TOKEN_A = 'tok-a';
export const TOKEN_B = 'tok-b';

export const newServer = (extra: Partial<MemoryServerOptions> = {}) =>
  createMemoryServer({
    tokens: { [TOKEN_A]: 'acc-a', [TOKEN_B]: 'acc-b' },
    password: { identity: 'a@example.org', password: 'secret-pass', token: TOKEN_A },
    ...extra
  });

/** The test environment is node, so storage and window events are stubbed. */
export function stubBrowser() {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear()
  });
  vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
}

/** Points the repository at a server like a signed in client does. Returns the API for direct calls. */
export function connect(repo: IndexedDbFlightRepository, handle: ReturnType<typeof newServer>, token = TOKEN_A) {
  const api = new SyncApi({ url: BASE, token: () => token, fetch: serverFetch(handle) });
  repo.setRemote(createRemote(api, repo));
  return api;
}

/** What the account of `token` has on the server, read like a client does. */
export const feedOf = async (
  handle: ReturnType<typeof newServer>,
  token = TOKEN_A,
  collection: SyncCollection = 'flights'
) => changesOf(new SyncApi({ url: BASE, token: () => token, fetch: serverFetch(handle) }), collection);

/** All items of a collection, read from the start. */
export async function changesOf(api: SyncApi, collection: SyncCollection = 'flights') {
  const items: Item[] = [];
  await api.listChanges(collection, null, 100, (page) => void items.push(...page.items));
  return items;
}
