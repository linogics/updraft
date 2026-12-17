<script lang="ts">
  import 'maplibre-gl/dist/maplibre-gl.css';

  import type { FeatureCollection } from 'geojson';
  import type { GeoJSONSource } from 'maplibre-gl';
  import * as maplibregl from 'maplibre-gl';
  // MapLibre derives its worker URL at runtime, which Vite cannot follow, so bundle it explicitly.
  import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
  import { onMount } from 'svelte';

  import { isStale } from '#lib/live/live';
  import { BASEMAPS } from '#lib/map/basemaps';
  import { m } from '#lib/paraglide/messages';
  import type { LiveFix, LivePilot } from '#lib/sync/api/http';

  let {
    pilots,
    now,
    selected,
    me,
    onselect
  }: {
    pilots: LivePilot[];
    now: number;
    selected: string | null;
    me: { lat: number; lon: number } | null;
    onselect: (id: string | null) => void;
  } = $props();

  let container: HTMLDivElement;
  let map: maplibregl.Map | undefined;
  let ready = $state(false);
  // The view only jumps to the pilots when the set of trackers changes, not on every refresh.
  let fitted = '';

  const trailData = (): FeatureCollection => ({
    type: 'FeatureCollection',
    features: pilots.flatMap((p) =>
      p.trail.length > 1
        ? [
            {
              type: 'Feature' as const,
              properties: { id: p.trackerId, stale: isStale(p, now), sos: p.sos },
              geometry: { type: 'LineString' as const, coordinates: p.trail.map((x) => [x.lon, x.lat]) }
            }
          ]
        : []
    )
  });

  const pointData = (): FeatureCollection => ({
    type: 'FeatureCollection',
    features: [
      ...pilots.flatMap((p) =>
        p.last
          ? [
              {
                type: 'Feature' as const,
                properties: {
                  id: p.trackerId,
                  stale: isStale(p, now),
                  sos: p.sos,
                  mine: p.mine,
                  selected: p.trackerId === selected
                },
                geometry: { type: 'Point' as const, coordinates: [p.last.lon, p.last.lat] }
              }
            ]
          : []
      )
    ]
  });

  const meData = (): FeatureCollection => ({
    type: 'FeatureCollection',
    features: me
      ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [me.lon, me.lat] } }]
      : []
  });

  const source = (id: string) => map?.getSource<GeoJSONSource>(id);

  /** Moves the view to a pilot, for a click in the list. */
  export function flyTo(lat: number, lon: number) {
    map?.easeTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 11) });
  }

  onMount(() => {
    maplibregl.setWorkerUrl(maplibreWorkerUrl);
    const { tiles, maxZoom, attribution } = BASEMAPS.osm;
    const mm = new maplibregl.Map({
      container,
      style: {
        version: 8,
        sources: { base: { type: 'raster', tiles, tileSize: 256, maxzoom: maxZoom, attribution } },
        layers: [{ id: 'base', type: 'raster', source: 'base' }]
      },
      center: [10, 47],
      zoom: 4,
      attributionControl: { compact: true }
    });
    map = mm;

    mm.on('load', () => {
      mm.addSource('trails', { type: 'geojson', data: trailData() });
      mm.addSource('pilots', { type: 'geojson', data: pointData() });
      mm.addSource('me', { type: 'geojson', data: meData() });
      mm.addLayer({
        id: 'trails',
        type: 'line',
        source: 'trails',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['case', ['get', 'sos'], '#dc2626', '#1d4ed8'],
          'line-width': 3,
          'line-opacity': ['case', ['get', 'stale'], 0.25, 0.8]
        }
      });
      mm.addLayer({
        id: 'pilots',
        type: 'circle',
        source: 'pilots',
        paint: {
          'circle-radius': ['case', ['get', 'sos'], 11, ['get', 'selected'], 9, 7],
          'circle-color': ['case', ['get', 'sos'], '#dc2626', ['get', 'mine'], '#16a34a', '#1d4ed8'],
          'circle-opacity': ['case', ['get', 'stale'], 0.35, 1],
          'circle-stroke-color': ['case', ['get', 'selected'], '#111827', '#fff'],
          'circle-stroke-width': ['case', ['get', 'selected'], 3, 1.5],
          'circle-stroke-opacity': ['case', ['get', 'stale'], 0.35, 1]
        }
      });
      mm.addLayer({
        id: 'me',
        type: 'circle',
        source: 'me',
        paint: {
          'circle-radius': 5,
          'circle-color': '#f59e0b',
          'circle-stroke-color': '#fff',
          'circle-stroke-width': 2
        }
      });

      mm.on('click', 'pilots', (e) => onselect((e.features?.[0]?.properties?.id as string | undefined) ?? null));
      mm.on('mouseenter', 'pilots', () => (mm.getCanvas().style.cursor = 'pointer'));
      mm.on('mouseleave', 'pilots', () => (mm.getCanvas().style.cursor = ''));

      ready = true;
    });

    return () => {
      mm.remove();
      map = undefined;
    };
  });

  $effect(() => {
    if (!ready) return;

    void source('trails')?.setData(trailData());
    void source('pilots')?.setData(pointData());
  });

  $effect(() => {
    if (ready) void source('me')?.setData(meData());
  });

  $effect(() => {
    const mm = map;
    const located = pilots.filter((p): p is LivePilot & { last: LiveFix } => !!p.last);
    const key = located.map((p) => p.trackerId).join();
    if (!ready || !mm || !located.length || key === fitted) return;

    fitted = key;
    const bounds = new maplibregl.LngLatBounds();
    for (const p of located) bounds.extend([p.last.lon, p.last.lat]);

    mm.fitBounds(bounds, { padding: 50, maxZoom: 11, duration: 0 });
  });
</script>

<div class="map" bind:this={container} role="region" aria-label={m.livetrack_map()}></div>

<style>
  .map {
    height: 420px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
  }
</style>
