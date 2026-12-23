import 'fake-indexeddb/auto';

import type { Flight } from '@linogics/updraft-analysis/domain/model';
import { DEFAULT_TASK } from '@linogics/updraft-analysis/task/model';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Glider } from '../gliders/glider';
import type { SavedPlan } from '../plan/saved';
import type { Item } from '../sync/api/http';
import { changesOf, connect, newServer } from '../sync/testing';
import { flightData, IndexedDbFlightRepository } from './indexeddb';

const flight = (id: string): Flight => ({
  id,
  sourceName: `${id}.igc`,
  pilot: 'P',
  glider: null,
  site: null,
  date: '2026-07-15',
  fixes: [{ t: 0, lat: 47, lon: 11, alt: 1000 }]
});

const repoOf = () => new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
const entry = { date: '2026-07-01', pilot: 'Ann', glider: null, site: null, durationMin: 60, notes: '' };

/** A flight item as the server would hold it. */
const remote = async (id: string, version: string, times = 1, extra: Record<string, unknown> = {}): Promise<Item> => {
  const repo = repoOf();
  await repo.save(flight(id));
  const data = { ...(await repo.readData('flights', id)), ...extra };
  return { id, version, deleted: false, data, times: Object.fromEntries(Object.keys(data).map((k) => [k, times])) };
};

const plan = (id = 'p1', name = 'Alps'): SavedPlan => ({
  id,
  name,
  points: [{ lat: 47, lon: 11 }],
  task: DEFAULT_TASK,
  speed: 30,
  league: 'dhv',
  glide: { altitude: 2000, ld: 9, airspeed: 38, windSpeed: 0, windFrom: 0, margin: 100 },
  start: null,
  note: '',
  date: '',
  createdAt: 1,
  updatedAt: 1
});

const glider = (id = 'g1', name = 'Aspen'): Glider => ({
  id,
  name,
  brand: '',
  model: '',
  size: '',
  class: '',
  colors: { main: '#e63946', accent: '#f1faee', detail: '#1d3557' },
  polar: null,
  createdAt: 1,
  updatedAt: 1
});

afterEach(() => vi.useRealTimers());

describe('sync metadata', () => {
  it('keeps a time per changed field and the server version', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1000);
    const repo = repoOf();
    connect(repo, newServer());
    await repo.save(flight('f'));

    const meta = await repo.getMeta('flights', 'f');
    expect(meta).toMatchObject({ tracksPushed: { json: true } });
    expect(meta?.version).toBeTruthy();
    expect(meta?.times.pilot).toBe(1000);

    vi.setSystemTime(2000);
    await repo.updateMeta('f', { notes: 'n', pilot: 'P' });
    const next = await repo.getMeta('flights', 'f');
    expect(next?.times.notes).toBe(2000);
    // An unchanged field keeps its time.
    expect(next?.times.pilot).toBe(1000);
    expect(next?.version).not.toBe(meta?.version);
  });

  it('syncs a manual entry as a flight without a track', async () => {
    const repo = repoOf();
    connect(repo, newServer());
    await repo.saveManual({ ...entry, id: 'm' });

    expect(await repo.readData('flights', 'm')).toMatchObject({ hasTrack: false, pilot: 'Ann' });
    expect((await repo.getMeta('flights', 'm'))?.tracksPushed).toBeUndefined();
  });

  it('a delete removes the record, its meta, the track and the original', async () => {
    const repo = repoOf();
    connect(repo, newServer());
    await repo.save(flight('f'), { id: 'f', type: 't', bytes: new ArrayBuffer(1) });
    await repo.delete('f');

    expect(await repo.metas('flights')).toEqual([]);
    expect(await repo.trackUpload('f')).toBeUndefined();
  });

  it('importAll replace deletes what the backup lacks on the server too', async () => {
    const handle = newServer();
    const repo = repoOf();
    const api = connect(repo, handle);
    await repo.save(flight('gone'));
    const backup = { ...(await repo.exportAll()), flights: [flight('kept')], manual: [] };

    await repo.importAll(backup, 'replace');

    expect((await repo.list()).map((s) => s.id)).toEqual(['kept']);
    const items = await changesOf(api);
    expect(items.find((i) => i.id === 'gone')?.deleted).toBe(true);
    expect(items.find((i) => i.id === 'kept')?.deleted).toBe(false);
  });
});

describe('applyRemote', () => {
  it('stores a clean remote flight as metadata without a track', async () => {
    const repo = repoOf();
    const item = await remote('r', '4', 1, { hasTrack: true });

    expect(await repo.applyRemote('flights', item)).toBe('applied');

    expect(await repo.summary('r')).toMatchObject({ id: 'r', hasTrack: true });
    expect(await repo.get('r')).toBeUndefined();
    expect(await repo.getMeta('flights', 'r')).toMatchObject({
      version: '4',
      tracksPushed: { original: true, json: true }
    });
    expect(await repo.applyRemote('flights', item)).toBe('skipped');
  });

  it('overwrites a local item with the server one', async () => {
    const repo = repoOf();
    await repo.save(flight('f'));
    const item = await remote('f', '9', 3, { pilot: 'theirs', notes: 'theirs' });

    await repo.applyRemote('flights', item);

    expect(await repo.summary('f')).toMatchObject({ pilot: 'theirs', notes: 'theirs' });
    expect(await repo.getMeta('flights', 'f')).toMatchObject({ version: '9' });
  });

  it('a tombstone deletes the record with its xc scores', async () => {
    const repo = repoOf();
    await repo.applyRemote('flights', await remote('f', '1'));
    await repo.putXcScore('f', 'FFVL', null);

    await repo.applyRemote('flights', { id: 'f', version: '2', deleted: true });

    expect(await repo.summary('f')).toBeUndefined();
    expect(await repo.getXcScore('f', 'FFVL')).toBeUndefined();
    expect(await repo.getMeta('flights', 'f')).toBeUndefined();
  });

  it('skips invalid items without failing', async () => {
    const repo = repoOf();

    expect(await repo.applyRemote('flights', { id: 'x', version: '1', deleted: false, data: { pilot: 5 } })).toBe(
      'invalid'
    );
    expect(await repo.applyRemote('camera-paths', { id: 'x', version: '1', deleted: false, data: {} })).toBe('invalid');
    expect(await repo.list()).toEqual([]);
  });

  it('stores saved plans without the id in the data and deletes them', async () => {
    const repo = repoOf();
    connect(repo, newServer());
    await repo.savePlan(plan());

    const data = await repo.readData('routes', 'p1');
    expect(data).toMatchObject({ name: 'Alps' });
    expect(data).not.toHaveProperty('id');
    expect(await repo.getMeta('routes', 'p1')).toBeDefined();

    await repo.deletePlan('p1');
    expect(await repo.getMeta('routes', 'p1')).toBeUndefined();
  });

  it('applies, rejects and deletes remote routes', async () => {
    const repo = repoOf();
    const { id: _id, ...data } = plan();
    const item: Item = { id: 'p1', version: '1', deleted: false, data, times: { name: 1 } };

    expect(await repo.applyRemote('routes', item)).toBe('applied');
    expect((await repo.getPlan('p1'))?.name).toBe('Alps');
    expect(await repo.applyRemote('routes', { id: 'p2', version: '1', deleted: false, data: { name: 'x' } })).toBe(
      'invalid'
    );

    expect(await repo.applyRemote('routes', { id: 'p1', version: '2', deleted: true })).toBe('applied');
    expect(await repo.getPlan('p1')).toBeUndefined();
  });

  it('stores gliders without the id in the data, applies and deletes remote ones', async () => {
    const repo = repoOf();
    connect(repo, newServer());
    await repo.saveGlider(glider());

    const data = await repo.readData('gliders', 'g1');
    expect(data).toMatchObject({ name: 'Aspen' });
    expect(data).not.toHaveProperty('id');
    expect(await repo.localIds()).toMatchObject({ gliders: ['g1'] });

    const { id: _id, ...other } = glider('g2', 'Zeno');
    const item: Item = { id: 'g2', version: '1', deleted: false, data: other, times: { name: 1 } };
    expect(await repo.applyRemote('gliders', item)).toBe('applied');
    expect(await repo.applyRemote('gliders', { id: 'g3', version: '1', deleted: false, data: { name: 'x' } })).toBe(
      'invalid'
    );

    expect(await repo.applyRemote('gliders', { id: 'g2', version: '2', deleted: true })).toBe('applied');
    await repo.deleteGlider('g1');
    expect(await repo.getMeta('gliders', 'g1')).toBeUndefined();
    expect(await repo.listGliders()).toEqual([]);
  });

  it('applies camera paths', async () => {
    const repo = repoOf();
    const item: Item = { id: 'a|b', version: '1', deleted: false, data: { tracks: {} }, times: { tracks: 1 } };

    expect(await repo.applyRemote('camera-paths', item)).toBe('applied');
    expect(await repo.readData('camera-paths', 'a|b')).toEqual({ tracks: {} });
  });
});

describe('sync state', () => {
  it('keeps and restores sync state', async () => {
    const repo = repoOf();
    expect(await repo.getSyncState()).toEqual({ cursors: {} });

    await repo.setSyncState({ cursors: { flights: '7' }, account: 'x' });
    expect(await repo.getSyncState()).toEqual({ cursors: { flights: '7' }, account: 'x' });
  });

  it('flightData leaves out the id and the manual marker', () => {
    expect(flightData({ id: 'x', manual: true, hasTrack: false, pilot: 'p', notes: undefined } as never)).toEqual({
      hasTrack: false,
      pilot: 'p'
    });
  });
});
