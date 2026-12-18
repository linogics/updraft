import { Code, ConnectError } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { DiscoverService, Visibility } from '../gen/updraft/v1alpha1/discover_pb';
import { Feature } from '../gen/updraft/v1alpha1/meta_pb';
import { withFake } from './fake-features';
import { SyncApi } from './http';
import { createMemoryServer } from './memory-server';

const json = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
const seen: Record<string, unknown> = {};
const kit = createMemoryServer({ tokens: { a: 'acc-a' } });
const handle = withFake(kit, {
  features: [Feature.DISCOVER],
  routes: (router) =>
    router
      .rpc(DiscoverService.method.searchFlights, (req) => {
        seen.search = req;
        if (req.pageToken === 'bad') throw new ConnectError('bad token', Code.InvalidArgument);

        return {
          flights: [
            {
              id: 'p1',
              summary: json({ v: 1, pilot: 'Pia' }),
              takeoffTime: 1_700_000_000_000n,
              takeoffLat: 46,
              takeoffLon: 8,
              landingLat: 46.5,
              landingLon: 8.5,
              distanceKm: 61.5,
              gliderClass: 'EN-B',
              hasTrack: true
            },
            { id: 'p2' }
          ],
          nextPageToken: 'n1'
        };
      })
      .rpc(DiscoverService.method.getPublicFixes, () => ({ fixes: [{ time: 5, lat: 1, lon: 2, alt: 3 }] }))
      .rpc(DiscoverService.method.getStats, (req) => {
        seen.stats = req;
        return { months: [{ year: 2026, month: 7, flights: 3, totalKm: 90, maxKm: 60, over50: 1 }] };
      })
      .rpc(DiscoverService.method.publishScene, (req) => {
        seen.publish = req;
        return {
          scene: {
            id: 'abcd1234',
            title: req.title,
            visibility: req.visibility,
            data: req.data,
            flightIds: req.flightIds,
            createdAt: 9n
          }
        };
      })
      .rpc(DiscoverService.method.getScene, (req) => {
        if (req.id !== 'abcd1234') throw new ConnectError('bad id', Code.InvalidArgument);
        return { scene: { id: req.id, visibility: Visibility.UNLISTED, data: new TextEncoder().encode('[1]') } };
      })
      .rpc(DiscoverService.method.listScenes, () => ({
        scenes: [{ id: 's1', visibility: Visibility.PUBLIC, data: json({ a: 1 }) }]
      }))
      .rpc(DiscoverService.method.unpublishScene, () => ({}))
      .rpc(DiscoverService.method.report, (req) => {
        seen.report = req.target;
        return {};
      })
});
const api = new SyncApi({ url: 'http://sync.test', token: () => 'a', fetch: (i, n) => handle(new Request(i, n)) });

describe('SyncApi discover', () => {
  it('announces the feature', async () => {
    expect((await api.capabilities()).features).toContain(Feature.DISCOVER);
  });

  it('searches and maps the flights', async () => {
    const page = await api.searchFlights({
      crossed: { south: 1, west: 2, north: 3, east: 4 },
      months: [6, 7],
      minKm: 50
    });
    expect(page.next).toBe('n1');
    expect(page.flights[0]).toEqual({
      id: 'p1',
      summary: { v: 1, pilot: 'Pia' },
      takeoffTime: 1_700_000_000_000,
      takeoff: { lat: 46, lon: 8 },
      landing: { lat: 46.5, lon: 8.5 },
      distanceKm: 61.5,
      gliderClass: 'EN-B',
      hasTrack: true,
      pilotId: '',
      pilotName: '',
      site: ''
    });
    expect(page.flights[1].summary).toBeNull();
    expect(seen.search).toMatchObject({ crossed: { north: 3 }, months: [6, 7], minKm: 50, pageSize: 50 });
    await expect(api.searchFlights({}, 'bad')).rejects.toMatchObject({ code: Code.InvalidArgument });
  });

  it('reads fixes and stats', async () => {
    expect(await api.getPublicFixes('p1')).toEqual([{ t: 5, lat: 1, lon: 2, alt: 3 }]);
    const [m] = await api.getDiscoverStats({ gliderClass: 'EN-B', yearFrom: 2026 });
    expect(m).toMatchObject({ year: 2026, month: 7, flights: 3, over50: 1, over100: 0 });
    expect(seen.stats).toMatchObject({ gliderClass: 'EN-B', yearFrom: 2026 });
  });

  it('publishes, reads, lists and unpublishes scenes', async () => {
    const scene = await api.publishScene({
      title: 'Day',
      visibility: 'public',
      data: { f: ['p1'] },
      flightIds: ['p1']
    });
    expect(scene).toEqual({
      id: 'abcd1234',
      title: 'Day',
      visibility: 'public',
      data: { f: ['p1'] },
      flightIds: ['p1'],
      createdAt: 9
    });
    // Data that is not an object is not trusted.
    expect((await api.getScene('abcd1234')).data).toBeNull();
    await expect(api.getScene('nope')).rejects.toMatchObject({ code: Code.InvalidArgument });
    expect((await api.listScenes()).scenes[0]).toMatchObject({ id: 's1', visibility: 'public', data: { a: 1 } });
    await api.unpublishScene('abcd1234');
  });

  it('reports a flight or a scene', async () => {
    await api.report({ flight: 'p1' }, 'spam');
    expect(seen.report).toMatchObject({ case: 'flightId', value: 'p1' });
    await api.report({ scene: 's1' }, 'spam');
    expect(seen.report).toMatchObject({ case: 'sceneId', value: 's1' });
  });
});
