import { describe, expect, it } from 'vitest';

import { matchSites, photonPlaces, placeView, siteEntries } from './placeSearch';

describe('photonPlaces', () => {
  it('maps features and joins the detail', () => {
    const json = {
      features: [
        {
          geometry: { coordinates: [8.5, 47.3] as [number, number] },
          properties: { name: 'Zurich', state: 'Zurich', country: 'Switzerland', extent: [8, 48, 9, 47] as never }
        },
        { geometry: { coordinates: [1, 2] as [number, number] }, properties: { name: 'Bern' } },
        { geometry: { coordinates: [1, 2] as [number, number] }, properties: {} }
      ]
    };
    expect(photonPlaces(json)).toEqual([
      { name: 'Zurich', detail: 'Zurich, Switzerland', lat: 47.3, lon: 8.5, extent: [8, 48, 9, 47] },
      { name: 'Bern', detail: '', lat: 2, lon: 1, extent: undefined }
    ]);
  });

  it('accepts an empty answer', () => {
    expect(photonPlaces({})).toEqual([]);
  });
});

describe('sites', () => {
  const list = [
    { id: 'a', site: ' Bassano ', manual: true as const },
    { id: 'b', site: 'Bassano' },
    { id: 'c', site: 'bassano' },
    { id: 'd', site: null },
    { id: 'e', site: 'Annecy' }
  ];

  it('dedupes case-insensitively, keeps the newest flight with a track and skips manual ones', () => {
    expect(siteEntries(list)).toEqual([
      { name: 'Bassano', id: 'b' },
      { name: 'Annecy', id: 'e' }
    ]);
  });

  it('matches by substring and limits', () => {
    const entries = siteEntries(list);
    expect(matchSites(entries, 'ANN')).toEqual([{ name: 'Annecy', id: 'e' }]);
    expect(matchSites(entries, 'a', 1)).toHaveLength(1);
  });
});

describe('placeView', () => {
  const place = { name: 'A', detail: '', lat: 47, lon: 8 };
  const map = (zoom?: number) => ({ cameraForBounds: () => (zoom === undefined ? undefined : { zoom }) });

  it('centers on the point and takes the zoom from the extent', () => {
    expect(placeView(map(10.5), { ...place, extent: [7, 48, 9, 46] })).toEqual({ center: [8, 47], zoom: 10.5 });
  });

  it('falls back to zoom 12 without extent or camera', () => {
    expect(placeView(map(10), place)).toEqual({ center: [8, 47], zoom: 12 });
    expect(placeView(map(), { ...place, extent: [7, 48, 9, 46] }).zoom).toBe(12);
  });
});
