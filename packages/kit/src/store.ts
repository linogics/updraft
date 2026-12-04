/** The part of `Map` that the server uses. A persistent store must write through on `set` and `delete`. */
export interface StoreMap<V> {
  readonly size: number;
  get(key: string): V | undefined;
  set(key: string, value: V): unknown;
  delete(key: string): boolean;
  has(key: string): boolean;
  keys(): IterableIterator<string>;
  values(): IterableIterator<V>;
  entries(): IterableIterator<[string, V]>;
  [Symbol.iterator](): IterableIterator<[string, V]>;
}

/** All state of the server, as named maps. A value that changes in place must be set again to be saved. */
export interface Store {
  map<V>(name: string): StoreMap<V>;
}

/** A store that keeps everything in memory and loses it with the process. */
export function memoryStore(): Store {
  const maps = new Map<string, Map<string, unknown>>();

  return {
    map<V>(name: string) {
      let m = maps.get(name);
      if (!m) maps.set(name, (m = new Map<string, unknown>()));
      return m as Map<string, V>;
    }
  };
}
