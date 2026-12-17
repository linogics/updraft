<script lang="ts">
  import 'maplibre-gl/dist/maplibre-gl.css';

  import type { FeatureCollection } from 'geojson';
  import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl';
  import * as maplibregl from 'maplibre-gl';
  // MapLibre derives its worker URL at runtime, which Vite cannot follow, so bundle it explicitly.
  import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
  import { onMount } from 'svelte';

  import { type BoxKind, boxOf } from '#lib/discover/filter';
  import { BASEMAPS } from '#lib/map/basemaps';
  import { m } from '#lib/paraglide/messages';
  import type { BBox, PublicFlight, TrackFix } from '#lib/sync/api/http';

  let {
    flights,
    tracks,
    selected,
    boxes,
    drawing,
    onselect,
    ondrawn
  }: {
    flights: PublicFlight[];
    /** Fixes by flight id, they arrive one by one after the search. */
    tracks: Record<string, TrackFix[]>;
    selected: string | null;
    boxes: Record<BoxKind, BBox | null>;
    /** The kind of box the next drag draws, null when no drawing is armed. */
    drawing: BoxKind | null;
    onselect: (id: string | null) => void;
    ondrawn: (kind: BoxKind, box: BBox) => void;
  } = $props();

  const COLORS: Record<BoxKind, string> = { crossed: '#d97706', takeoff: '#16a34a', landing: '#2563eb' };

  let container: HTMLDivElement;
  let map: maplibregl.Map | undefined;
  let ready = $state(false);

  /** The box of the current view, for the "use the view" button. */
  export function viewBox(): BBox | null {
    const b = map?.getBounds();
    return b ? { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() } : null;
  }

  const ring = (b: BBox) => [
    [b.west, b.south],
    [b.east, b.south],
    [b.east, b.north],
    [b.west, b.north],
    [b.west, b.south]
  ];

  const trackData = (): FeatureCollection => ({
    type: 'FeatureCollection',
    features: flights.flatMap((f) => {
      const fixes = tracks[f.id];
      return fixes?.length
        ? [
            {
              type: 'Feature' as const,
              properties: { id: f.id, selected: f.id === selected },
              geometry: { type: 'LineString' as const, coordinates: fixes.map((x) => [x.lon, x.lat]) }
            }
          ]
        : [];
    })
  });

  const pointData = (): FeatureCollection => ({
    type: 'FeatureCollection',
    features: flights.map((f) => ({
      type: 'Feature' as const,
      properties: { id: f.id, selected: f.id === selected },
      geometry: { type: 'Point' as const, coordinates: [f.takeoff.lon, f.takeoff.lat] }
    }))
  });

  const boxData = (): FeatureCollection => ({
    type: 'FeatureCollection',
    features: (Object.keys(boxes) as BoxKind[]).flatMap((kind) =>
      boxes[kind]
        ? [
            {
              type: 'Feature' as const,
              properties: { color: COLORS[kind] },
              geometry: { type: 'Polygon' as const, coordinates: [ring(boxes[kind])] }
            }
          ]
        : []
    )
  });

  const source = (id: string) => map?.getSource<GeoJSONSource>(id);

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
      mm.addSource('boxes', { type: 'geojson', data: boxData() });
      mm.addSource('tracks', { type: 'geojson', data: trackData() });
      mm.addSource('points', { type: 'geojson', data: pointData() });
      mm.addLayer({
        id: 'boxes-fill',
        type: 'fill',
        source: 'boxes',
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.12 }
      });
      mm.addLayer({
        id: 'boxes-line',
        type: 'line',
        source: 'boxes',
        paint: { 'line-color': ['get', 'color'], 'line-width': 2 }
      });
      mm.addLayer({
        id: 'tracks',
        type: 'line',
        source: 'tracks',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['case', ['get', 'selected'], '#dc2626', '#1d4ed8'],
          'line-width': ['case', ['get', 'selected'], 4, 2],
          'line-opacity': ['case', ['get', 'selected'], 1, 0.55]
        }
      });
      mm.addLayer({
        id: 'points',
        type: 'circle',
        source: 'points',
        paint: {
          'circle-radius': ['case', ['get', 'selected'], 7, 4],
          'circle-color': ['case', ['get', 'selected'], '#dc2626', '#1d4ed8'],
          'circle-stroke-color': '#fff',
          'circle-stroke-width': 1
        }
      });

      for (const layer of ['tracks', 'points']) {
        mm.on('click', layer, (e) => {
          const id = e.features?.[0]?.properties?.id as string | undefined;
          if (id && !drawing) onselect(id);
        });
        mm.on('mouseenter', layer, () => (mm.getCanvas().style.cursor = 'pointer'));
        mm.on('mouseleave', layer, () => (mm.getCanvas().style.cursor = drawing ? 'crosshair' : ''));
      }

      ready = true;
    });

    return () => {
      mm.remove();
      map = undefined;
    };
  });

  // Dragging draws a box while a kind is armed, and the map does not pan meanwhile.
  $effect(() => {
    const mm = map;
    const kind = drawing;
    if (!ready || !mm || !kind) return;

    mm.dragPan.disable();
    mm.getCanvas().style.cursor = 'crosshair';
    let from: maplibregl.LngLat | undefined;
    const preview = (to: maplibregl.LngLat) => {
      const b = boxOf({ lat: from!.lat, lon: from!.lng }, { lat: to.lat, lon: to.lng });
      void source('boxes')?.setData({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { color: COLORS[kind] },
            geometry: { type: 'Polygon', coordinates: [ring(b)] }
          }
        ]
      });
    };

    const down = (e: MapMouseEvent) => (from = e.lngLat);
    const move = (e: MapMouseEvent) => from && preview(e.lngLat);
    const up = (e: MapMouseEvent) => {
      if (!from) return;

      const b = boxOf({ lat: from.lat, lon: from.lng }, { lat: e.lngLat.lat, lon: e.lngLat.lng });
      from = undefined;
      // A click without a drag is no box.
      if (b.north > b.south && b.east > b.west) ondrawn(kind, b);
    };

    mm.on('mousedown', down);
    mm.on('mousemove', move);
    mm.on('mouseup', up);

    return () => {
      mm.off('mousedown', down);
      mm.off('mousemove', move);
      mm.off('mouseup', up);
      mm.dragPan.enable();
      mm.getCanvas().style.cursor = '';
    };
  });

  $effect(() => {
    if (ready) void source('boxes')?.setData(boxData());
  });

  $effect(() => {
    if (!ready) return;

    void source('tracks')?.setData(trackData());
    void source('points')?.setData(pointData());
  });

  // New results move the view to them.
  $effect(() => {
    const mm = map;
    if (!ready || !mm || !flights.length) return;

    const bounds = new maplibregl.LngLatBounds();
    for (const f of flights) {
      bounds.extend([f.takeoff.lon, f.takeoff.lat]);
      bounds.extend([f.landing.lon, f.landing.lat]);
    }

    mm.fitBounds(bounds, { padding: 40, maxZoom: 11, duration: 0 });
  });
</script>

<div class="map" bind:this={container} role="region" aria-label={m.discover_map()}></div>

<style>
  .map {
    height: 360px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
  }
</style>
