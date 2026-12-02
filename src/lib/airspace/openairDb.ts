import { type DBSchema, type IDBPDatabase, openDB } from 'idb';

import { isObj } from '../storage/validate';

export interface OpenAirRecord {
  id: string;
  /** File name. */
  name: string;
  /** Raw OpenAir text, parsed on load. */
  text: string;
  /** CSS hex colour. */
  color: string;
  visible: boolean;
  addedAt: number;
}

/** Larger files are not airspace files and would stall the parser. */
export const MAX_OPENAIR_TEXT = 5_000_000;

export const isOpenAirRecord = (v: unknown): v is OpenAirRecord =>
  isObj(v) &&
  typeof v.id === 'string' &&
  !!v.id &&
  typeof v.name === 'string' &&
  typeof v.text === 'string' &&
  v.text.length <= MAX_OPENAIR_TEXT &&
  typeof v.color === 'string' &&
  /^#[0-9a-f]{6}$/i.test(v.color) &&
  typeof v.visible === 'boolean' &&
  typeof v.addedAt === 'number' &&
  Number.isFinite(v.addedAt);

interface Schema extends DBSchema {
  files: { key: string; value: OpenAirRecord };
}

// Own small database, local only. Null when IndexedDB is missing or blocked, callers then work in memory.
let db: Promise<IDBPDatabase<Schema> | null> | undefined;

function open() {
  db ??= (
    typeof indexedDB === 'undefined'
      ? Promise.resolve(null)
      : openDB<Schema>('updraft-openair', 1, {
          upgrade: (d) => void d.createObjectStore('files', { keyPath: 'id' })
        })
  ).catch(() => null);
  return db;
}

export async function listOpenAir(): Promise<OpenAirRecord[]> {
  try {
    return ((await (await open())?.getAll('files')) ?? [])
      .filter(isOpenAirRecord)
      .sort((a, b) => a.addedAt - b.addedAt);
  } catch {
    return [];
  }
}

export async function putOpenAir(...records: OpenAirRecord[]): Promise<void> {
  try {
    const d = await open();
    if (!d) return;
    const tx = d.transaction('files', 'readwrite');
    for (const r of records) void tx.store.put(r);
    await tx.done;
  } catch {
    // Not persisted, the files stay for this session.
  }
}

export async function deleteOpenAir(id: string): Promise<void> {
  try {
    await (await open())?.delete('files', id);
  } catch {
    // Not persisted.
  }
}

/** Backup restore. Merge adds files with unknown ids, replace swaps the whole list. */
export async function importOpenAir(records: OpenAirRecord[], mode: 'merge' | 'replace'): Promise<void> {
  try {
    const d = await open();
    if (!d) return;
    const tx = d.transaction('files', 'readwrite');
    if (mode === 'replace') void tx.store.clear();

    for (const r of records) {
      if (mode === 'replace' || !(await tx.store.get(r.id))) void tx.store.put(r);
    }

    await tx.done;
  } catch {
    // Not persisted.
  }
}
