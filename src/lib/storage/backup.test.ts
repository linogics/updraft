import 'fake-indexeddb/auto';

import { describe, expect, it, vi } from 'vitest';

import { PLUGIN_DOCKS } from '#lib/studio/plugins';

import { listOpenAir } from '../airspace/openairDb';
import { buildBackup, restoreBackup } from './backup';

const ok = { app: 'updraft', version: 1, flights: [], manual: [], cameraPaths: [] };

describe('restoreBackup validation', () => {
  it('rejects foreign files', async () => {
    await expect(restoreBackup(null, 'merge')).rejects.toThrow('not an updraft backup');
    await expect(restoreBackup({ ...ok, app: 'x' }, 'merge')).rejects.toThrow('not an updraft backup');
  });

  it('rejects other versions and missing arrays', async () => {
    await expect(restoreBackup({ ...ok, version: 2 }, 'merge')).rejects.toThrow('version');
    await expect(restoreBackup({ ...ok, flights: undefined }, 'merge')).rejects.toThrow('incomplete');
  });

  it('rejects flights without id or fixes', async () => {
    await expect(restoreBackup({ ...ok, flights: [{ id: 'a', fixes: [] }] }, 'merge')).rejects.toThrow(
      'without id or track'
    );
    await expect(restoreBackup({ ...ok, flights: [{ fixes: [{}] }] }, 'merge')).rejects.toThrow('without id or track');
  });

  it('rejects broken manual entries and camera keys', async () => {
    await expect(restoreBackup({ ...ok, manual: [{ id: 'm' }] }, 'merge')).rejects.toThrow('manual entry');
    await expect(restoreBackup({ ...ok, cameraPaths: [{ tracks: {} }] }, 'merge')).rejects.toThrow('camera keys');
  });

  it('rejects broken saved plans and accepts old backups without them', async () => {
    await expect(restoreBackup({ ...ok, routes: [{ id: 'p' }] }, 'merge')).rejects.toThrow('saved plans');
    await expect(restoreBackup({ ...ok, routes: 5 }, 'merge')).rejects.toThrow('saved plans');
    await expect(restoreBackup({ ...ok, routes: [] }, 'merge')).resolves.toBeDefined();
  });

  it('accepts an empty backup without localStorage', async () => {
    expect(await restoreBackup(ok, 'merge')).toEqual({ flights: 0, manual: 0, cameraPaths: 0, plugins: [] });
  });

  it('rejects a broken plugin list and accepts old backups without it', async () => {
    await expect(restoreBackup({ ...ok, plugins: 5 }, 'merge')).rejects.toThrow('plugin list');
    await expect(restoreBackup(ok, 'merge')).resolves.toBeDefined();
  });

  it('returns valid plugin entries and skips broken ones', async () => {
    const plugins = [
      { id: 1 },
      { id: 'a', name: 'A', url: 'ftp://x' },
      { id: 'x/b', name: 'B', url: 'https://x.test/p.js' }
    ];
    const res = await restoreBackup({ ...ok, plugins }, 'merge');
    expect(res.plugins).toEqual([{ id: 'x/b', name: 'B', url: 'https://x.test/p.js' }]);
  });

  it('filters plugins that are already installed', async () => {
    const store = new Map<string, string>();
    store.set(
      'plugins',
      JSON.stringify([{ id: 'x/b', name: 'B', url: 'https://x.test/p.js', kind: 'studio', dock: PLUGIN_DOCKS[0] }])
    );
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k)
    });

    try {
      const plugins = [
        { id: 'x/b', name: 'B', url: 'https://x.test/p.js' },
        { id: 'x/c', name: 'C', url: 'https://x.test/c.js' }
      ];
      const res = await restoreBackup({ ...ok, plugins }, 'replace');
      expect(res.plugins.map((p) => p.id)).toEqual(['x/c']);
      expect(store.get('plugins')).toContain('x/b');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe('OpenAir files', () => {
    const file = (id: string) => ({ id, name: `${id}.txt`, text: 'AC D', color: '#aabbcc', visible: true, addedAt: 1 });

    it('rejects broken entries and accepts old backups without the field', async () => {
      await expect(restoreBackup({ ...ok, airspaceFiles: 5 }, 'merge')).rejects.toThrow('OpenAir');
      await expect(restoreBackup({ ...ok, airspaceFiles: [{ ...file('x'), color: 'red' }] }, 'merge')).rejects.toThrow(
        'OpenAir'
      );
      await expect(restoreBackup({ ...ok, airspaceFiles: [{ ...file('x'), visible: 1 }] }, 'merge')).rejects.toThrow(
        'OpenAir'
      );
      await expect(restoreBackup(ok, 'merge')).resolves.toBeDefined();
    });

    it('merges missing ids, replaces the list and exports it', async () => {
      await restoreBackup({ ...ok, airspaceFiles: [file('a')] }, 'replace');
      await restoreBackup({ ...ok, airspaceFiles: [{ ...file('a'), name: 'changed' }, file('b')] }, 'merge');
      expect((await listOpenAir()).map((f) => [f.id, f.name])).toEqual([
        ['a', 'a.txt'],
        ['b', 'b.txt']
      ]);
      expect((await buildBackup(false)).airspaceFiles).toHaveLength(2);

      await restoreBackup({ ...ok, airspaceFiles: [file('c')] }, 'replace');
      expect((await listOpenAir()).map((f) => f.id)).toEqual(['c']);
    });
  });
});
