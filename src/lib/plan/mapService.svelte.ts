import type { LatLon } from '@linogics/updraft-analysis/domain/geo';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';

import type { MapData, MapEvent, MapLayerStyle, MapService } from '#lib/plugins/api';
import { mapSchema } from '#lib/plugins/coreSchemas';
import { eventsOf } from '#lib/plugins/events.svelte';
import { services } from '#lib/plugins/services';

export const MAP_SERVICE = 'updraft/map@1';

/** The id a plugin may choose. The scoped id adds the plugin id in front. */
const MAX_ID = 80;
const MAX_SCOPED_ID = 200;
const KINDS = ['fill', 'line', 'circle'];
/** Limits per plugin, so one plugin cannot slow the planner map down. */
const MAX_LAYERS = 50;
const MAX_COORDS = 50_000;

/** Positions in a GeoJSON value: arrays of numbers inside `coordinates`. */
function countCoords(v: unknown): number {
  if (!Array.isArray(v)) return 0;
  if (typeof v[0] === 'number') return 1;
  let n = 0;
  for (const x of v) n += countCoords(x);
  return n;
}

/** Positions of a geometry. A GeometryCollection is not in the API but MapLibre draws it, so it counts too. */
function geomCoords(g: unknown): number {
  const { coordinates, geometries } = (typeof g === 'object' && g !== null ? g : {}) as Record<string, unknown>;
  let n = countCoords(coordinates);
  if (Array.isArray(geometries)) {
    for (const x of geometries) n += geomCoords(x);
  }

  return n;
}

function coordsOf(data: MapData): number {
  const geoms = data.type === 'Feature' ? [data.geometry] : (data.features ?? []).map((f) => f?.geometry);
  let n = 0;
  for (const g of geoms) n += geomCoords(g);
  return n;
}

const clamp = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

function checkId(id: unknown, max: number): asserts id is string {
  if (typeof id !== 'string' || id.length < 1 || id.length > max) {
    throw new Error(`Layer id must be a string of 1 to ${max} characters.`);
  }
}

function checkData(data: unknown): asserts data is MapData {
  const d = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
  const ok =
    (d.type === 'Feature' && typeof d.geometry === 'object' && d.geometry !== null) ||
    (d.type === 'FeatureCollection' && Array.isArray(d.features));
  if (!ok) throw new Error('Layer data must be a GeoJSON Feature or FeatureCollection.');
  if (coordsOf(data as MapData) > MAX_COORDS) throw new Error(`Layer data must have at most ${MAX_COORDS} positions.`);
}

/** The MapLibre layers of one plugin layer. Polygons fill, lines and outlines stroke, points are circles. */
function specs(src: string, style: MapLayerStyle = {}) {
  const color = typeof style.color === 'string' ? style.color : '#ffd400';
  const opacity = clamp(style.opacity, 0, 1, 1);
  const dash = Array.isArray(style.dash) ? style.dash.filter((n) => Number.isFinite(n) && n >= 0).slice(0, 8) : [];
  return [
    typeof style.fill === 'string' && {
      id: `${src}-fill`,
      type: 'fill' as const,
      source: src,
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': style.fill, 'fill-opacity': clamp(style.fillOpacity, 0, 1, 0.2) }
    },
    {
      id: `${src}-line`,
      type: 'line' as const,
      source: src,
      filter: ['in', ['geometry-type'], ['literal', ['LineString', 'Polygon']]],
      paint: {
        'line-color': color,
        'line-width': clamp(style.width, 0, 20, 2),
        'line-opacity': opacity,
        ...(dash.length && { 'line-dasharray': dash })
      }
    },
    {
      id: `${src}-circle`,
      type: 'circle' as const,
      source: src,
      filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-color': color, 'circle-opacity': opacity, 'circle-radius': clamp(style.radius, 1, 30, 4) }
    }
  ].filter((l) => !!l);
}

/** The plugin layers of the planner map. It keeps them until the map is attached. */
export class MapLayers {
  // Plain bookkeeping, the map draws from it, nothing renders from it.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  readonly layers = new Map<string, { data: MapData; style?: MapLayerStyle }>();
  view = $state(0);
  click = $state<LatLon | null>(null);
  pointer = $state<LatLon | null>(null);
  private claims = $state(0);
  private map: MapLibreMap | undefined;
  private before = '';

  /** True while a plugin holds the map clicks. */
  get claimed() {
    return this.claims > 0;
  }

  claimClicks() {
    let held = true;
    this.claims++;
    return () => {
      if (!held) return;
      held = false;
      this.claims--;
    };
  }

  attach(map: MapLibreMap, before: string) {
    this.map = map;
    this.before = before;
    for (const id of this.layers.keys()) this.draw(id);
    const at = (e: { lngLat: { lat: number; lng: number } }) => ({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    map.on('move', () => this.view++);
    map.on('resize', () => this.view++);
    map.on('click', (e) => (this.click = at(e)));
    map.on('mousemove', (e) => (this.pointer = at(e)));
    map.on('mouseout', () => (this.pointer = null));
  }

  detach() {
    this.map = undefined;
    this.pointer = null;
  }

  setLayer(id: string, data: MapData, style?: MapLayerStyle) {
    checkId(id, MAX_SCOPED_ID);
    checkData(data);
    this.layers.set(id, { data, style });
    this.draw(id);
  }

  removeLayer(id: string) {
    this.layers.delete(id);
    const src = `plugin:${id}`;
    this.dropLayers(src);
    if (this.map?.getSource(src)) this.map.removeSource(src);
  }

  project(at: { lat: number; lon: number }) {
    const p = this.map?.project([at.lon, at.lat]);
    return p ? { x: p.x, y: p.y } : null;
  }

  unproject(at: { x: number; y: number }) {
    const p = this.map?.unproject([at.x, at.y]);
    return p ? { lat: p.lat, lon: p.lng } : null;
  }

  private dropLayers(src: string) {
    const map = this.map;
    if (!map) return;
    for (const kind of KINDS) if (map.getLayer(`${src}-${kind}`)) map.removeLayer(`${src}-${kind}`);
  }

  /** The visible area, null until the map loads. */
  bounds() {
    const b = this.map?.getBounds();
    return b ? { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() } : null;
  }

  /** The map center, null until the map loads. */
  center() {
    const c = this.map?.getCenter();
    return c ? { lat: c.lat, lon: c.lng } : null;
  }

  private draw(id: string) {
    const map = this.map;
    const layer = this.layers.get(id);
    if (!map || !layer) return;

    const src = `plugin:${id}`;
    const source = map.getSource<GeoJSONSource>(src);
    // The style may have changed, so the layers are rebuilt on the same source.
    this.dropLayers(src);
    if (source) void source.setData(layer.data as never);
    else map.addSource(src, { type: 'geojson', data: layer.data as never });

    const before = map.getLayer(this.before) ? this.before : undefined;
    for (const spec of specs(src, layer.style)) map.addLayer(spec as never, before);
  }
}

/**
 * The map service as one plugin sees it. Its layer ids get the plugin id in front, so plugins cannot clash, and
 * `keep` registers the removal of each layer for when the plugin unmounts.
 */
export function scopeMap(map: MapService, owner: string, keep: (stop: () => void) => () => void): MapService {
  // Plain bookkeeping, nothing renders from it.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const stops = new Map<string, () => void>();
  return Object.freeze(
    Object.create(map, {
      setLayer: {
        value(id: string, data: MapData, style?: MapLayerStyle) {
          checkId(id, MAX_ID);
          // Without a slash, `owner/id` names exactly one plugin layer.
          if (id.includes('/')) throw new Error('Layer id must not contain "/".');

          if (!stops.has(id) && stops.size >= MAX_LAYERS) {
            throw new Error(`A plugin can have at most ${MAX_LAYERS} layers.`);
          }

          const full = `${owner}/${id}`;
          map.setLayer(full, data, style);
          if (stops.has(id)) return;

          stops.set(
            id,
            keep(() => {
              stops.delete(id);
              map.removeLayer(full);
            })
          );
        }
      },
      claimClicks: { value: () => keep(map.claimClicks()) },
      removeLayer: {
        value(id: string) {
          const stop = stops.get(id);
          if (stop) stop();
          else map.removeLayer(`${owner}/${id}`);
        }
      }
    })
  ) as MapService;
}

/** Provides `updraft/map@1` for as long as the planner is open. Returns the unregister function. */
export function provideMapService(state: MapLayers) {
  return services.provide(
    MAP_SERVICE,
    (): MapService =>
      Object.freeze<MapService>({
        on: eventsOf<MapEvent>(MAP_SERVICE, {
          view: () => void state.view,
          click: () => void state.click,
          move: () => void state.pointer
        }),
        setLayer: (id, data, style) => state.setLayer(id, data, style),
        claimClicks: () => state.claimClicks(),
        removeLayer: (id) => state.removeLayer(id),
        project: (at) => state.project(at),
        unproject: (at) => state.unproject(at),
        lastClick: () => state.click,
        pointer: () => state.pointer
      }),
    'updraft',
    mapSchema
  );
}
