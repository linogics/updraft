// A store that persists to one SQLite file. Reads come from a cache per map, writes go through to the file.
// shortcut: no transaction across the writes of one RPC, a crash in between can leave a half-applied request, upgrade when that matters.
import { DatabaseSync } from 'node:sqlite';
import { deserialize, serialize } from 'node:v8';

import type { Store, StoreMap } from './store.ts';

export function sqliteStore(path: string): Store & { close(): void } {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('CREATE TABLE IF NOT EXISTS kv (map TEXT, key TEXT, value BLOB, PRIMARY KEY (map, key))');

  const load = db.prepare('SELECT key, value FROM kv WHERE map = ?');
  const save = db.prepare('INSERT OR REPLACE INTO kv (map, key, value) VALUES (?, ?, ?)');
  const remove = db.prepare('DELETE FROM kv WHERE map = ? AND key = ?');
  const maps = new Map<string, StoreMap<unknown>>();

  return {
    map<V>(name: string) {
      let found = maps.get(name);

      if (!found) {
        const cache = new Map<string, unknown>();
        for (const row of load.all(name)) cache.set(row.key as string, deserialize(row.value as Uint8Array));

        found = {
          get size() {
            return cache.size;
          },
          get: (key) => cache.get(key),
          has: (key) => cache.has(key),
          keys: () => cache.keys(),
          values: () => cache.values(),
          entries: () => cache.entries(),
          [Symbol.iterator]: () => cache.entries(),
          set(key, value) {
            cache.set(key, value);
            save.run(name, key, serialize(value));
            return this;
          },
          delete(key) {
            remove.run(name, key);
            return cache.delete(key);
          }
        };
        maps.set(name, found);
      }

      return found as StoreMap<V>;
    },
    close: () => db.close()
  };
}
