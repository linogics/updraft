import 'fake-indexeddb/auto';

import { create } from '@bufbuild/protobuf';
import { Code, ConnectError } from '@connectrpc/connect';
import type { Flight } from '@linogics/updraft-analysis/domain/model';
import { DEFAULT_TASK } from '@linogics/updraft-analysis/task/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IndexedDbFlightRepository } from '../storage/indexeddb';
import { ApiError, QuotaError, SyncApi } from './api/http';
import { fetchHandler } from './api/memory-server';
import { CURSOR_EXPIRED, QuotaFailureSchema } from './api/retry';
import { SyncEngine } from './engine.svelte';
import { ConflictError } from './errors';
import { SyncService } from './gen/updraft/v1alpha1/sync_pb';
import { createRemote } from './remote';
import { BASE, changesOf, connect, newServer, stubBrowser, TOKEN_A, TOKEN_B } from './testing';

const flight = (id: string, pilot = 'P'): Flight => ({
  id,
  sourceName: `${id}.igc`,
  pilot,
  glider: null,
  site: null,
  date: '2026-07-15',
  fixes: [
    { t: 0, lat: 47, lon: 11, alt: 1000 },
    { t: 1000, lat: 47.001, lon: 11, alt: 1010 }
  ]
});

type Handle = ReturnType<typeof newServer>;

const device = (handle: Handle, opts: { token?: string; maxPage?: number; cooldownMs?: number } = {}) => {
  const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
  const api = connect(repo, handle, opts.token ?? TOKEN_A);
  return { repo, api, engine: new SyncEngine(repo, api, { cooldownMs: 0, ...opts }) };
};

beforeEach(stubBrowser);
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('write through', () => {
  it('writes to the server first and the cache after, tracks included', async () => {
    const handle = newServer();
    const a = device(handle);

    await a.repo.save(flight('f'), {
      id: 'f',
      type: 'application/vnd.fai.igc',
      bytes: new TextEncoder().encode('IGC').buffer
    });

    expect(await changesOf(a.api)).toHaveLength(1);
    expect(await a.api.getFixes('f')).toHaveLength(2);
    expect(await a.repo.getMeta('flights', 'f')).toMatchObject({ tracksPushed: { original: true, json: true } });
    expect((await a.repo.get('f'))?.pilot).toBe('P');
  });

  it('an unreachable server keeps the write local and pending', async () => {
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
    const api = new SyncApi({ url: BASE, token: () => TOKEN_A, fetch: () => Promise.reject(new TypeError('down')) });
    repo.setRemote(createRemote(api, repo));

    await repo.save(flight('f'));

    expect((await repo.list()).map((f) => f.id)).toEqual(['f']);
    expect(await repo.getMeta('flights', 'f')).toMatchObject({ version: '', pending: expect.any(Number) as number });
  });

  it('an offline write is pushed by the next sync run', async () => {
    const handle = newServer();
    const a = device(handle);
    vi.stubGlobal('navigator', { onLine: false });
    await a.repo.save(flight('f'));
    vi.stubGlobal('navigator', { onLine: true });

    await a.engine.syncNow();

    expect(await changesOf(a.api)).toHaveLength(1);
    expect(await a.api.getFixes('f')).toHaveLength(2);
    expect((await a.repo.getMeta('flights', 'f'))?.pending).toBeUndefined();
  });

  it('a quota refused write stays local and goes up once there is room, oldest first', async () => {
    const kit = newServer();
    const refuse = fetchHandler((router) =>
      router.rpc(SyncService.method.putItem, () => {
        throw new ConnectError('Account limit reached', Code.ResourceExhausted, undefined, [
          {
            desc: QuotaFailureSchema,
            value: create(QuotaFailureSchema, { violations: [{ subject: 'flights', description: 'Over the limit' }] })
          }
        ]);
      })
    );
    let full = false;
    const handle = ((req) => (full && req.url.endsWith('/PutItem') ? refuse(req) : kit(req))) as Handle;
    const a = device(handle);
    await a.repo.save(flight('x'));
    full = true;
    await a.repo.save(flight('y'));
    await a.repo.save(flight('z'));
    expect((await a.repo.list()).map((f) => f.id).sort()).toEqual(['x', 'y', 'z']);

    await a.engine.syncNow();
    expect(a.engine.lastError).toBeTruthy();
    expect(await changesOf(a.api)).toHaveLength(1);

    full = false;
    await a.engine.syncNow();
    expect((await changesOf(a.api)).map((i) => i.id)).toEqual(['x', 'y', 'z']);
    expect(a.engine.lastError).toBeNull();
  });

  it('deleting a pending item the server never had stays local', async () => {
    const handle = newServer();
    const a = device(handle);
    vi.stubGlobal('navigator', { onLine: false });
    await a.repo.save(flight('f'));
    vi.stubGlobal('navigator', { onLine: true });

    await a.repo.delete('f');

    expect(await a.repo.list()).toEqual([]);
    expect(await changesOf(a.api)).toEqual([]);
  });

  it('a conflict on a pending item takes the server copy', async () => {
    const handle = newServer();
    const a = device(handle);
    const b = device(handle);
    await a.repo.save(flight('f'));
    await b.engine.syncNow();
    vi.stubGlobal('navigator', { onLine: false });
    await b.repo.updateMeta('f', { notes: 'offline' });
    vi.stubGlobal('navigator', { onLine: true });
    await a.repo.updateMeta('f', { pilot: 'from a' });

    await expect(b.repo.updateMeta('f', { notes: 'again' })).rejects.toBeInstanceOf(ConflictError);

    expect((await b.repo.summary('f'))?.pilot).toBe('from a');
    expect((await b.repo.getMeta('flights', 'f'))?.pending).toBeUndefined();
  });

  it('an edit made while a retry is in flight stays pending and is pushed', async () => {
    const handle = newServer();
    const a = device(handle);
    vi.stubGlobal('navigator', { onLine: false });
    await a.repo.save(flight('f'));
    vi.stubGlobal('navigator', { onLine: true });

    const put = a.api.putItem.bind(a.api);
    vi.spyOn(a.api, 'putItem').mockImplementationOnce(async (...args) => {
      const res = await put(...args);
      // The edit lands while the request is still unanswered.
      vi.stubGlobal('navigator', { onLine: false });
      await a.repo.updateMeta('f', { notes: 'newer' });
      vi.stubGlobal('navigator', { onLine: true });
      return res;
    });
    await a.engine.syncNow();
    expect((await a.repo.getMeta('flights', 'f'))?.pending).toBeDefined();
    await a.engine.syncNow();

    const item = (await changesOf(a.api))[0];
    expect(item.data?.notes).toBe('newer');
  });

  it('an offline delete is applied locally and sent by the next sync run', async () => {
    const handle = newServer();
    const a = device(handle);
    await a.repo.save(flight('f'));
    vi.stubGlobal('navigator', { onLine: false });

    await a.repo.delete('f');
    vi.stubGlobal('navigator', { onLine: true });

    expect(await a.repo.list()).toEqual([]);
    expect((await a.repo.getMeta('flights', 'f'))?.pending).toBeDefined();
    expect((await changesOf(a.api)).filter((i) => !i.deleted)).toHaveLength(1);

    await a.engine.syncNow();

    expect((await changesOf(a.api)).filter((i) => !i.deleted)).toEqual([]);
    expect(await a.repo.getMeta('flights', 'f')).toBeUndefined();
    expect(await a.repo.list()).toEqual([]);
  });

  it('a quota refused delete stays queued and goes up on the next run', async () => {
    const handle = newServer();
    const a = device(handle);
    await a.repo.save(flight('f'));
    const del = a.api.deleteItem.bind(a.api);
    vi.spyOn(a.api, 'deleteItem').mockRejectedValueOnce(new QuotaError());

    await a.repo.delete('f');

    expect(await a.repo.list()).toEqual([]);
    expect((await a.repo.getMeta('flights', 'f'))?.pending).toBeDefined();
    vi.spyOn(a.api, 'deleteItem').mockImplementation(del);
    await a.engine.syncNow();
    expect((await changesOf(a.api)).filter((i) => !i.deleted)).toEqual([]);
  });

  it('a pending write then a delete of the same item ends deleted on the server', async () => {
    const handle = newServer();
    const a = device(handle);
    await a.repo.save(flight('f'));
    vi.stubGlobal('navigator', { onLine: false });
    await a.repo.updateMeta('f', { notes: 'offline' });
    await a.repo.delete('f');
    vi.stubGlobal('navigator', { onLine: true });

    await a.engine.syncNow();

    expect((await changesOf(a.api)).filter((i) => !i.deleted)).toEqual([]);
    expect(await a.repo.getMeta('flights', 'f')).toBeUndefined();
  });

  it('a delete then a re-create of the same item ends created on the server', async () => {
    const handle = newServer();
    const a = device(handle);
    await a.repo.save(flight('f'));
    vi.stubGlobal('navigator', { onLine: false });
    await a.repo.delete('f');
    await a.repo.save(flight('f', 'again'));
    vi.stubGlobal('navigator', { onLine: true });

    await a.engine.syncNow();

    const live = (await changesOf(a.api)).filter((i) => !i.deleted);
    expect(live.map((i) => i.id)).toEqual(['f']);
    expect(live[0].data?.pilot).toBe('again');
    expect((await a.repo.getMeta('flights', 'f'))?.pending).toBeUndefined();
  });

  it('a re-create while the queued delete is in flight revives the item', async () => {
    const handle = newServer();
    const a = device(handle);
    await a.repo.save(flight('f'));
    vi.stubGlobal('navigator', { onLine: false });
    await a.repo.delete('f');
    vi.stubGlobal('navigator', { onLine: true });
    const del = a.api.deleteItem.bind(a.api);
    vi.spyOn(a.api, 'deleteItem').mockImplementationOnce(async (...args) => {
      const res = await del(...args);
      await a.repo.save(flight('f', 'again'));
      return res;
    });

    await a.engine.syncNow();

    const live = (await changesOf(a.api)).filter((i) => !i.deleted);
    expect(live.map((i) => i.data?.pilot)).toEqual(['again']);
    expect((await a.repo.summary('f'))?.pilot).toBe('again');
  });

  it('an offline re-create while the queued delete is in flight goes up on the next run', async () => {
    const handle = newServer();
    const a = device(handle);
    await a.repo.save(flight('f'));
    vi.stubGlobal('navigator', { onLine: false });
    await a.repo.delete('f');
    vi.stubGlobal('navigator', { onLine: true });
    const del = a.api.deleteItem.bind(a.api);
    vi.spyOn(a.api, 'deleteItem').mockImplementationOnce(async (...args) => {
      const res = await del(...args);
      vi.stubGlobal('navigator', { onLine: false });
      await a.repo.save(flight('f', 'again'));
      vi.stubGlobal('navigator', { onLine: true });
      return res;
    });

    await a.engine.syncNow();
    await a.engine.syncNow();

    const live = (await changesOf(a.api)).filter((i) => !i.deleted);
    expect(live.map((i) => i.data?.pilot)).toEqual(['again']);
    expect((await a.repo.summary('f'))?.pilot).toBe('again');
    expect((await a.repo.getMeta('flights', 'f'))?.pending).toBeUndefined();
  });

  it('a conflict on a queued delete takes the server copy back', async () => {
    const handle = newServer();
    const a = device(handle);
    const b = device(handle);
    await a.repo.save(flight('f'));
    await b.engine.syncNow();
    vi.stubGlobal('navigator', { onLine: false });
    await b.repo.delete('f');
    vi.stubGlobal('navigator', { onLine: true });
    await a.repo.updateMeta('f', { pilot: 'from a' });

    await b.engine.syncNow();

    expect((await b.repo.summary('f'))?.pilot).toBe('from a');
    expect((await b.repo.getMeta('flights', 'f'))?.pending).toBeUndefined();
    expect((await changesOf(a.api)).filter((i) => !i.deleted)).toHaveLength(1);
  });

  it('a lost race loads the server item and throws ConflictError', async () => {
    const handle = newServer();
    const a = device(handle);
    const b = device(handle);
    await a.repo.save(flight('f'));
    await b.engine.syncNow();
    await a.repo.updateMeta('f', { pilot: 'from a' });

    await expect(b.repo.updateMeta('f', { notes: 'from b' })).rejects.toBeInstanceOf(ConflictError);

    expect(await b.repo.summary('f')).toMatchObject({ pilot: 'from a' });
    expect((await b.repo.summary('f'))?.notes).toBeUndefined();
  });

  it('deletes on the server and in the cache, a gone item counts as done', async () => {
    const handle = newServer();
    const a = device(handle);
    const b = device(handle);
    await a.repo.save(flight('f'));
    await b.engine.syncNow();

    await a.repo.delete('f');
    expect(await a.repo.summary('f')).toBeUndefined();
    expect(await a.repo.metas('flights')).toEqual([]);
    await b.engine.syncNow();
    expect(await b.repo.summary('f')).toBeUndefined();
  });

  it('a delete of a stale version is a conflict, the server item comes back', async () => {
    const handle = newServer();
    const a = device(handle);
    const b = device(handle);
    await a.repo.save(flight('f'));
    await b.engine.syncNow();
    await a.repo.updateMeta('f', { pilot: 'newer' });

    await expect(b.repo.delete('f')).rejects.toBeInstanceOf(ConflictError);

    expect(await b.repo.summary('f')).toMatchObject({ pilot: 'newer' });
  });

  it('a failed track upload is retried by the next pull', async () => {
    const handle = newServer();
    const a = device(handle);
    const spy = vi.spyOn(a.api, 'putFixes').mockRejectedValueOnce(new Error('boom'));

    await a.repo.save(flight('f'));
    expect(await a.repo.getMeta('flights', 'f')).toMatchObject({ tracksPushed: { json: false } });

    await a.engine.syncNow();

    expect(spy).toHaveBeenCalledTimes(2);
    expect(await a.api.getFixes('f')).toHaveLength(2);
    expect(await a.repo.getMeta('flights', 'f')).toMatchObject({ tracksPushed: { original: true, json: true } });
  });

  it('without a server nothing is written to the sync store', async () => {
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);

    await repo.save(flight('f'));
    await repo.updateMeta('f', { notes: 'x' });

    expect(await repo.metas('flights')).toEqual([]);
  });

  it('uploadAll lists the record that fails and sends the others', async () => {
    const handle = newServer();
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
    await repo.save(flight('ok'));
    await repo.save(flight('bad'));
    const api = connect(repo, handle);
    const put = api.putItem.bind(api);
    vi.spyOn(api, 'putItem').mockImplementation((c, id, w, v) =>
      id === 'bad' ? Promise.reject(new Error('refused')) : put(c, id, w, v)
    );

    const failed = await repo.uploadAll();

    expect(failed).toEqual([{ collection: 'flights', id: 'bad', error: 'refused' }]);
    expect((await changesOf(api)).map((i) => i.id)).toEqual(['ok']);
  });
});

describe('SyncEngine', () => {
  it('pulls remote changes, and a flight track stays on the server until opened', async () => {
    const handle = newServer();
    const a = device(handle);
    const b = device(handle);
    await a.repo.save(flight('f'));

    await b.engine.syncNow();

    expect((await b.repo.summary('f'))?.pilot).toBe('P');
    expect(await b.repo.get('f')).toBeUndefined();
    expect(await b.api.getFixes('f')).toHaveLength(2);

    await a.repo.updateMeta('f', { pilot: 'edited' });
    await b.engine.syncNow();
    expect((await b.repo.summary('f'))?.pilot).toBe('edited');

    await a.repo.delete('f');
    await b.engine.syncNow();
    expect(await b.repo.summary('f')).toBeUndefined();
    expect(b.engine.status).toBe('idle');
  });

  it('pages the feed per collection and stores the cursors', async () => {
    const handle = newServer();
    const a = device(handle);
    const b = device(handle, { maxPage: 40 });
    for (let i = 0; i < 90; i++) await a.repo.save(flight(`f${i}`));
    await a.repo.saveCameraTracks(['f0'], await a.repo.getCameraTracks(['f0']));

    await b.engine.syncNow();

    expect(await b.repo.list()).toHaveLength(90);
    const { cursors } = await b.repo.getSyncState();
    expect(cursors.flights).toBeTruthy();
    expect(cursors['camera-paths']).toBeTruthy();
  });

  it('syncs saved plans and their delete between devices', async () => {
    const handle = newServer();
    const a = device(handle);
    const b = device(handle);
    await a.repo.savePlan({
      id: 'p1',
      name: 'Alps',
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

    await b.engine.syncNow();
    expect((await b.repo.getPlan('p1'))?.name).toBe('Alps');

    await a.repo.deletePlan('p1');
    await b.engine.syncNow();
    expect(await b.repo.getPlan('p1')).toBeUndefined();
  });

  it('starts again from the beginning when the server does not know the cursor', async () => {
    const handle = newServer();
    const a = device(handle);
    await a.repo.save(flight('f'));
    await a.repo.setSyncState({ cursors: { flights: '99999' } });

    await a.engine.syncNow();

    expect(a.engine.status).toBe('idle');
    expect(await a.repo.summary('f')).toBeDefined();
  });

  it('drops synced items the full pull after an expired cursor no longer lists', async () => {
    const handle = newServer();
    const a = device(handle);
    const b = device(handle);
    await a.repo.save(flight('gone'));
    await a.repo.save(flight('kept'));
    await b.engine.syncNow();
    await a.repo.delete('gone');
    // The server purged the tombstone of `gone`, so the full pull does not list it.
    const list = b.api.listChanges.bind(b.api);
    vi.spyOn(b.api, 'listChanges').mockImplementation(async (c, since, limit, onPage) => {
      if (since !== null) throw new ApiError('expired', Code.InvalidArgument, CURSOR_EXPIRED);

      await list(c, since, limit, (page) => onPage({ ...page, items: page.items.filter((i) => !i.deleted) }));
    });

    await b.engine.syncNow();

    expect(b.engine.status).toBe('idle');
    expect((await b.repo.list()).map((f) => f.id)).toEqual(['kept']);
  });

  it('keeps the cursor on an INVALID_ARGUMENT that is no expired cursor', async () => {
    const handle = newServer();
    const a = device(handle);
    await a.repo.setSyncState({ cursors: { flights: '1' } });
    const spy = vi.spyOn(a.api, 'listChanges').mockRejectedValue(new ApiError('Bad page size', Code.InvalidArgument));

    await a.engine.syncNow();

    expect(a.engine.status).toBe('error');
    expect(spy).toHaveBeenCalledTimes(1);
    expect((await a.repo.getSyncState()).cursors.flights).toBe('1');
  });

  it('resumes from the saved cursor when the stream breaks after the first page', async () => {
    const handle = newServer();
    const a = device(handle, { maxPage: 1 });
    await a.repo.save(flight('f1'));
    await a.repo.save(flight('f2'));
    const b = device(handle, { maxPage: 1, cooldownMs: 0 });
    const list = b.api.listChanges.bind(b.api);
    const spy = vi.spyOn(b.api, 'listChanges').mockImplementationOnce(async (c, since, limit, onPage) => {
      await list(c, since, limit, async (page) => {
        await onPage(page);
        throw new Error('broken');
      });
    });

    await b.engine.syncNow();

    expect(b.engine.status).toBe('error');
    expect((await b.repo.list()).length).toBe(1);
    const saved = (await b.repo.getSyncState()).cursors.flights;
    expect(saved).toBeTruthy();

    await b.engine.syncNow();

    expect(spy.mock.calls[1][1]).toBe(saved);
    expect((await b.repo.list()).length).toBe(2);
  });

  it('is single-flight and has a cooldown', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    const handle = newServer();
    const a = device(handle, { cooldownMs: 5000 });
    const spy = vi.spyOn(a.api, 'listChanges');

    const first = a.engine.syncNow();
    expect(a.engine.syncNow()).toBe(first);
    await first;
    const calls = spy.mock.calls.length;

    await a.engine.syncNow();
    expect(spy.mock.calls.length).toBe(calls);

    vi.setSystemTime(16_000);
    await a.engine.syncNow();
    expect(spy.mock.calls.length).toBe(calls * 2);
  });

  it('pulls after the cooldown when the server says something changed', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(10_000);
    const a = device(newServer(), { cooldownMs: 5000 });
    const spy = vi.spyOn(a.api, 'listChanges');
    await a.engine.syncNow();
    const calls = spy.mock.calls.length;

    a.engine.pullSoon();
    a.engine.pullSoon();
    expect(spy.mock.calls.length).toBe(calls);

    vi.setSystemTime(15_000);
    await vi.advanceTimersByTimeAsync(5000);
    await vi.waitFor(() => expect(spy.mock.calls.length).toBe(calls * 2));
  });

  it('sets error status without throwing', async () => {
    const repo = new IndexedDbFlightRepository(`db-${crypto.randomUUID()}`);
    const api = new SyncApi({ url: BASE, token: () => 'x', fetch: () => Promise.reject(new Error('boom')) });
    const engine = new SyncEngine(repo, api, { cooldownMs: 0 });

    await engine.syncNow();

    expect(engine.status).toBe('error');
    expect(engine.lastError).toBe('boom');
  });

  it('reports a refused token', async () => {
    const a = device(newServer(), { token: 'bad' });

    await a.engine.syncNow();

    expect(a.engine.status).toBe('error');
    expect(a.engine.lastError).toBe('Signed out, sign in again.');
  });

  it('keeps the accounts apart', async () => {
    const handle = newServer();
    const a = device(handle);
    const b = device(handle, { token: TOKEN_B });
    await a.repo.save(flight('f'));
    await b.engine.syncNow();

    expect(await b.repo.list()).toEqual([]);
  });
});
