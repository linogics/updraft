import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MapData, MapService } from '#lib/plugins/api';
import { services } from '#lib/plugins/services';

import { MAP_SERVICE, MapLayers, provideMapService, scopeMap } from './mapService.svelte';

const POINT: MapData = { type: 'Feature', geometry: { type: 'Point', coordinates: [8, 46] } };

/** The part of a MapLibre map that the service uses. */
function fakeMap() {
  const sources = new Map<string, unknown>();
  const layers = new Map<string, unknown>();
  const handlers = new Map<string, (e: unknown) => void>();
  return {
    sources,
    layers,
    handlers,
    addSource: vi.fn((id: string, s: { data: unknown }) => void sources.set(id, s.data)),
    getSource: (id: string) => (sources.has(id) ? { setData: (d: unknown) => void sources.set(id, d) } : undefined),
    removeSource: (id: string) => void sources.delete(id),
    addLayer: vi.fn((l: { id: string }) => void layers.set(l.id, l)),
    getLayer: (id: string) => layers.get(id),
    removeLayer: (id: string) => void layers.delete(id),
    project: ([lon, lat]: [number, number]) => ({ x: lon * 10, y: lat * 10 }),
    unproject: ([x, y]: [number, number]) => ({ lng: x / 10, lat: y / 10 }),
    on: (ev: string, fn: (e: unknown) => void) => void handlers.set(ev, fn)
  };
}

describe('MapLayers', () => {
  it('keeps layers set before the map loads and adds them on attach', () => {
    const state = new MapLayers();
    state.setLayer('a', POINT, { color: '#f00' });
    const map = fakeMap();
    state.attach(map as never, 'route-casing');
    expect(map.sources.get('plugin:a')).toEqual(POINT);
    expect([...map.layers.keys()]).toEqual(['plugin:a-line', 'plugin:a-circle']);
  });

  it('adds a fill layer only with a fill colour', () => {
    const state = new MapLayers();
    const map = fakeMap();
    state.attach(map as never, 'route-casing');
    state.setLayer('a', POINT, { fill: '#0f0' });
    expect(map.layers.has('plugin:a-fill')).toBe(true);
    state.removeLayer('a');
    expect(map.layers.size).toBe(0);
    expect(map.sources.size).toBe(0);
  });

  it('refuses layers with too many coordinates', () => {
    const state = new MapLayers();
    const line = (n: number): MapData => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: Array.from({ length: n }, (_, i) => [8 + i * 1e-5, 46]) }
    });
    expect(() => state.setLayer('a', line(50_000))).not.toThrow();
    expect(() => state.setLayer('a', line(50_001))).toThrow('50000');
    expect(() =>
      state.setLayer('a', { type: 'FeatureCollection', features: [line(30_000), line(30_000)] as never })
    ).toThrow('50000');
    const geometries = [line(30_000).geometry, line(30_000).geometry];
    expect(() =>
      state.setLayer('a', { type: 'Feature', geometry: { type: 'GeometryCollection', geometries } } as never)
    ).toThrow('50000');
  });

  it('refuses bad ids and data', () => {
    const state = new MapLayers();
    expect(() => state.setLayer('', POINT)).toThrow('id');
    expect(() => state.setLayer('a', { type: 'Nope' } as never)).toThrow('GeoJSON');
    expect(() => state.setLayer('a', { type: 'FeatureCollection' } as never)).toThrow('GeoJSON');
  });

  it('projects only after attach', () => {
    const state = new MapLayers();
    expect(state.project({ lat: 1, lon: 2 })).toBeNull();
    state.attach(fakeMap() as never, 'route-casing');
    expect(state.project({ lat: 1, lon: 2 })).toEqual({ x: 20, y: 10 });
    expect(state.unproject({ x: 20, y: 10 })).toEqual({ lat: 1, lon: 2 });
  });

  it('records clicks and the pointer', () => {
    const state = new MapLayers();
    const map = fakeMap();
    state.attach(map as never, 'route-casing');
    map.handlers.get('click')!({ lngLat: { lat: 1, lng: 2 } });
    map.handlers.get('mousemove')!({ lngLat: { lat: 3, lng: 4 } });
    expect(state.click).toEqual({ lat: 1, lon: 2 });
    expect(state.pointer).toEqual({ lat: 3, lon: 4 });
    map.handlers.get('mouseout')!({});
    expect(state.pointer).toBeNull();
  });
});

describe('claimClicks', () => {
  it('holds the clicks until every claim is given back', () => {
    const state = new MapLayers();
    const a = state.claimClicks();
    const b = state.claimClicks();
    a();
    a();
    expect(state.claimed).toBe(true);
    b();
    expect(state.claimed).toBe(false);
  });
});

describe('scopeMap', () => {
  it('prefixes ids with the plugin and removes its layers on dispose', () => {
    const state = new MapLayers();
    const stops: (() => void)[] = [];
    const scoped = scopeMap(state as unknown as MapService, 'acme/x', (s) => (stops.push(s), s));
    scoped.setLayer('a', POINT);
    scoped.setLayer('a', POINT);
    expect([...state.layers.keys()]).toEqual(['acme/x/a']);
    expect(stops).toHaveLength(1);
    stops.forEach((s) => s());
    expect(state.layers.size).toBe(0);
  });

  it('caps the layers of one plugin', () => {
    const state = new MapLayers();
    const scoped = scopeMap(state as unknown as MapService, 'acme/x', (s) => s);
    for (let i = 0; i < 50; i++) scoped.setLayer(`l${i}`, POINT);
    scoped.setLayer('l0', POINT);
    expect(() => scoped.setLayer('l50', POINT)).toThrow('50 layers');
    scoped.removeLayer('l0');
    expect(() => scoped.setLayer('l50', POINT)).not.toThrow();
  });

  it('checks the id length before prefixing', () => {
    const scoped = scopeMap(new MapLayers() as unknown as MapService, 'acme/x', (s) => s);
    expect(() => scoped.setLayer('x'.repeat(81), POINT)).toThrow('id');
    expect(() => scoped.setLayer('a/b', POINT)).toThrow('/');
  });
});

describe('provideMapService', () => {
  afterEach(() => services.unregisterOwner('updraft'));

  it('provides updraft/map@1', () => {
    const stop = provideMapService(new MapLayers());
    expect(services.has(MAP_SERVICE)).toBe(true);
    stop();
    expect(services.has(MAP_SERVICE)).toBe(false);
  });
});
