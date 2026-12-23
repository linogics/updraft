import 'fake-indexeddb/auto';

import { createClient, createRouterTransport, type Transport } from '@connectrpc/connect';
import { DEFAULT_TASK } from '@linogics/updraft-analysis/task/model';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { memoryRoutes } from '../sync/api/memory-server';
import { AccountService } from '../sync/gen/updraft/v1alpha1/account_pb';
import { Collection, SyncService } from '../sync/gen/updraft/v1alpha1/sync_pb';
import { restoreBackup } from './backup';
import { flightRepository } from './index';

// The export of a server is the app backup file, so restoring it must work as is.
describe('account export', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('restores into the app', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k)
    });

    const base = createRouterTransport(memoryRoutes({ tokens: { t: 'a' } }));
    const authed = (h?: HeadersInit) =>
      new Headers({ ...Object.fromEntries(new Headers(h)), authorization: 'Bearer t' });
    const transport: Transport = {
      unary: (m, s, ms, h, i, c) => base.unary(m, s, ms, authed(h), i, c),
      stream: (m, s, ms, h, i, c) => base.stream(m, s, ms, authed(h), i, c)
    };
    const sync = createClient(SyncService, transport);
    const account = createClient(AccountService, transport);
    const put = (collection: Collection, id: string, data: object) =>
      sync.putItem({
        collection,
        id,
        data: new TextEncoder().encode(JSON.stringify(data)),
        precondition: { kind: { case: 'create', value: true } }
      });

    const flight = { date: '2026-05-01', pilot: 'P', sourceName: 'a.igc', hasTrack: true };
    await put(Collection.FLIGHTS, 'f1', {
      ...flight,
      fixCount: 2,
      startTime: 1000,
      endTime: 2000,
      maxAlt: 900,
      trackKm: 1
    });
    await sync.putFixes({
      flightId: 'f1',
      fixes: [
        { time: 1000, lat: 47, lon: 8, alt: 800 },
        { time: 2000, lat: 47.01, lon: 8.01, alt: 900 }
      ]
    });
    await put(Collection.FLIGHTS, 'm1', { date: '2026-05-02', pilot: 'P', sourceName: '', hasTrack: false });
    await put(Collection.CAMERA_PATHS, 'cp1', { tracks: { f1: [] } });
    const plan = {
      name: 'Alps',
      points: [
        { lat: 47, lon: 8 },
        { lat: 47.1, lon: 8.2 }
      ],
      task: DEFAULT_TASK,
      speed: 25,
      league: 'xcontest',
      glide: { altitude: 3000, ld: 30, airspeed: 10, windSpeed: 2, windFrom: 270, margin: 150 },
      start: null,
      note: '',
      date: '2026-07-01',
      createdAt: 1,
      updatedAt: 2
    };
    await put(Collection.ROUTES, 'r1', plan);
    await put(Collection.GLIDERS, 'g1', {
      name: 'Aspen',
      brand: 'Advance',
      model: 'Alpha',
      size: 'M',
      class: 'B',
      colors: { main: '#e63946', accent: '#f1faee', detail: '#1d3557' },
      polar: { vMinSink: 9.5, minSink: 1, vBestGlide: 11, bestGlide: 9, vTop: 15 },
      createdAt: 1,
      updatedAt: 2
    });
    await put(Collection.PREFS, 'account', { units: { speed: 'kmh' } });

    const chunks: Uint8Array[] = [];
    for await (const c of account.exportAccount({})) chunks.push(c.chunk);
    const file = JSON.parse(new TextDecoder().decode(await new Blob(chunks as BlobPart[]).arrayBuffer())) as unknown;

    expect(await restoreBackup(file, 'replace')).toMatchObject({ flights: 1, manual: 1, cameraPaths: 1 });

    const list = await flightRepository.list();
    expect(list.map((s) => [s.id, s.hasTrack]).sort()).toEqual([
      ['f1', true],
      ['m1', false]
    ]);
    expect((await flightRepository.get('f1'))?.fixes).toHaveLength(2);
    expect((await flightRepository.exportAll()).cameraPaths.map((c) => c.key)).toEqual(['cp1']);
    expect(await flightRepository.getPlan('r1')).toMatchObject({ id: 'r1', name: 'Alps' });
    expect(await flightRepository.listGliders()).toMatchObject([{ id: 'g1', name: 'Aspen' }]);
    expect(JSON.parse(store.get('units') ?? 'null')).toEqual({ speed: 'kmh' });
  });
});
