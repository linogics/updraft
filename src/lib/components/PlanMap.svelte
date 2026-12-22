<script lang="ts">
  import 'maplibre-gl/dist/maplibre-gl.css';

  import type { LatLon } from '@linogics/updraft-analysis/domain/geo';
  import type { TaskPoint } from '@linogics/updraft-analysis/task/model';
  import type { GeoJSONSource, LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';
  import * as maplibregl from 'maplibre-gl';
  // MapLibre derives its worker URL at runtime, which Vite cannot follow, so bundle it explicitly.
  import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
  import { onMount } from 'svelte';

  import { syncAirspaces, syncOpenAir } from '#lib/airspace/layers';
  import { openAirFiles } from '#lib/airspace/openairFiles.svelte';
  import { airspacePrefs } from '#lib/airspace/prefs.svelte';
  import PlaceSearch from '#lib/components/PlaceSearch.svelte';
  import { BASEMAP_IDS, type BasemapId } from '#lib/domain/scene';
  import { walkRuns } from '#lib/domain/walk';
  import { BASEMAPS, TERRARIUM_ATTRIBUTION, TERRARIUM_MAX_ZOOM, TERRARIUM_URL } from '#lib/map/basemaps';
  import { attachMeasure } from '#lib/map/measureLayer.svelte';
  import { rings } from '#lib/map/rings';
  import { m } from '#lib/paraglide/messages';
  import type { MapLayers } from '#lib/plan/mapService.svelte';
  import type { TripPlan } from '#lib/planner/hikeFly';
  import { measure } from '#lib/state/measure.svelte';
  import { syncThermals } from '#lib/thermals/layers';
  import { thermalOverlayPrefs } from '#lib/thermals/prefs.svelte';

  let {
    points,
    paths,
    selected,
    basemap,
    layers,
    onadd,
    onmove,
    ondraft,
    oninsert,
    onselect,
    trip,
    onpass,
    reach,
    start,
    armed,
    onstart
  }: {
    points: TaskPoint[];
    /** The points with the path of each walked leg, `via` is missing on a straight one. */
    paths: (TaskPoint & { via?: LatLon[] })[];
    selected: number | null;
    basemap: BasemapId;
    /** Plugin layers, drawn under the route. */
    layers: MapLayers;
    onadd: (p: LatLon) => void;
    /** Called once when a drag ends. */
    onmove: (i: number, p: LatLon) => void;
    /** The route during a drag, then null right before `onmove`. */
    ondraft: (route: TaskPoint[] | null) => void;
    /** Insert a point at index i. */
    oninsert: (i: number, p: LatLon) => void;
    onselect: (i: number | null) => void;
    /** A plan of the hike and fly search, drawn over the route. */
    trip: TripPlan | null;
    /** The plan was dragged at `grab` and dropped at `p`. */
    onpass: (grab: LatLon, p: LatLon) => void;
    /** Ring of the glide reach area. */
    reach: LatLon[] | null;
    /** Glide start point. */
    start: LatLon | null;
    /** The next click sets the glide start point instead of adding a route point. */
    armed: boolean;
    onstart: (p: LatLon) => void;
  } = $props();

  function baseStyle(active: BasemapId): StyleSpecification {
    const sources: Record<string, SourceSpecification> = {
      dem: {
        type: 'raster-dem',
        tiles: [TERRARIUM_URL],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: TERRARIUM_MAX_ZOOM,
        attribution: TERRARIUM_ATTRIBUTION
      }
    };
    const layers: LayerSpecification[] = [];
    for (const id of BASEMAP_IDS) {
      const { tiles, maxZoom, attribution } = BASEMAPS[id];
      sources[id] = { type: 'raster', tiles, tileSize: 256, maxzoom: maxZoom, attribution };
      layers.push({ id, type: 'raster', source: id, layout: { visibility: id === active ? 'visible' : 'none' } });
    }

    layers.push({
      id: 'hillshade',
      type: 'hillshade',
      source: 'dem',
      layout: { visibility: active === 'osm' ? 'visible' : 'none' },
      paint: { 'hillshade-exaggeration': 0.35 }
    });
    return { version: 8, sources, layers };
  }

  let container: HTMLDivElement;
  let map = $state<maplibregl.Map>();
  const VIEW_KEY = 'planView';
  let ready = $state(false);
  let markers: maplibregl.Marker[] = [];
  let detachMeasure: (() => void) | undefined;

  /** The route as one line per run of flown or walked legs, so the walked ones can be dashed. */
  const lines = (pts: (TaskPoint & { via?: LatLon[] })[]) => ({
    type: 'FeatureCollection' as const,
    features: walkRuns(pts).map((r) => ({
      type: 'Feature' as const,
      properties: { walk: r.walk },
      geometry: {
        type: 'LineString' as const,
        coordinates: r.points.flatMap((p, i) => [...(i ? (p.via ?? []) : []), p]).map((p) => [p.lon, p.lat])
      }
    }))
  });

  const polygon = (ring: LatLon[] | null) => ({
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'Polygon' as const,
      coordinates: ring ? [[...ring, ring[0]].map((p) => [p.lon, p.lat])] : []
    }
  });

  let startMarker: maplibregl.Marker | undefined;

  function marker(el: HTMLElement, p: LatLon, draggable: boolean) {
    // While measuring or picking, clicks go through to the map and the route cannot change by mistake.
    const locked = measure.active || layers.claimed;
    if (locked) el.style.pointerEvents = 'none';
    const mk = new maplibregl.Marker({ element: el, draggable: draggable && !locked })
      .setLngLat([p.lon, p.lat])
      .addTo(map!);
    markers.push(mk);
    return mk;
  }

  function rebuild() {
    // A route change during a drag (undo, a plugin) removes the dragged marker before its dragend.
    ondraft(null);
    for (const mk of markers) mk.remove();
    markers = [];
    points.forEach((p, i) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'pt' + (i === selected ? ' sel' : '');
      el.textContent = String(i + 1);
      el.ariaLabel = m.plan_point({ n: i + 1 });
      el.onclick = (e) => {
        e.stopPropagation();
        onselect(i);
      };

      const mk = marker(el, p, true);
      const at = () => ({ lat: mk.getLngLat().lat, lon: mk.getLngLat().lng });
      // Update the line while dragging, commit only on drag end.
      mk.on('drag', () => {
        const next = points.slice();
        next[i] = { ...points[i], ...at() };
        void (map!.getSource('route') as GeoJSONSource).setData(lines(next));
        void (map!.getSource('rings') as GeoJSONSource).setData(rings(next));
        ondraft(next);
      });
      mk.on('dragend', () => {
        ondraft(null);
        onmove(i, at());
      });
      if (i === 0) return;
      const q = points[i - 1];
      const mid = { lat: (p.lat + q.lat) / 2, lon: (p.lon + q.lon) / 2 };
      const h = document.createElement('button');
      h.type = 'button';
      h.className = 'mid';
      h.ariaLabel = m.plan_insert_point({ n: i + 1 });
      h.onclick = (e) => {
        e.stopPropagation();
        oninsert(i, mid);
      };

      marker(h, mid, false);
    });
  }

  const tripLines = (t: TripPlan | null) => ({
    type: 'FeatureCollection' as const,
    features: (t?.legs ?? []).map((l) => ({
      type: 'Feature' as const,
      properties: { walk: l.walk },
      geometry: { type: 'LineString' as const, coordinates: l.line.map((p) => [p.lon, p.lat]) }
    }))
  });

  /** Follows the pointer from the plan to the point that the next search must pass. */
  function dragTrip(e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) {
    if (!map || measure.active || layers.claimed || armed) return;
    const on = map;
    // Keeps the map from moving with the pointer.
    e.preventDefault();
    const grab = { lat: e.lngLat.lat, lon: e.lngLat.lng };
    const from = e.point;
    let far = false;
    const el = document.createElement('div');
    el.className = 'glide-start';
    const dot = new maplibregl.Marker({ element: el }).setLngLat(e.lngLat).addTo(on);
    const move = (x: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      far ||= x.point.dist(from) > 5;
      dot.setLngLat(x.lngLat);
    };

    const stop = (x: Event) => {
      on.off('mousemove', move);
      on.off('touchmove', move);
      for (const type of ['mouseup', 'touchend', 'touchcancel']) window.removeEventListener(type, stop);
      const at = dot.getLngLat();
      dot.remove();
      if (far && x.type !== 'touchcancel') onpass(grab, { lat: at.lat, lon: at.lng });
    };

    on.on('mousemove', move);
    on.on('touchmove', move);
    for (const type of ['mouseup', 'touchend', 'touchcancel']) window.addEventListener(type, stop);
  }

  function loadView(): { lng: number; lat: number; zoom: number } | null {
    try {
      const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null');
      return [v?.lng, v?.lat, v?.zoom].every((n) => Number.isFinite(n)) ? v : null;
    } catch {
      return null;
    }
  }

  onMount(() => {
    maplibregl.setWorkerUrl(maplibreWorkerUrl);
    const bounds = new maplibregl.LngLatBounds();
    for (const p of points) bounds.extend([p.lon, p.lat]);
    // A single point has empty extent, so center on it instead of fitting.
    const fit = points.length > 1;
    const saved = points.length ? null : loadView();
    map = new maplibregl.Map({
      container,
      style: baseStyle(basemap),
      bounds: fit ? bounds : undefined,
      fitBoundsOptions: { padding: 60 },
      center: fit
        ? undefined
        : points.length
          ? [points[0].lon, points[0].lat]
          : saved
            ? [saved.lng, saved.lat]
            : [8.0, 46.5],
      zoom: fit ? undefined : points.length ? 10 : (saved?.zoom ?? 7),
      attributionControl: { compact: true }
    });
    const m = map;
    m.addControl(
      new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }),
      'top-right'
    );
    m.on('moveend', () => {
      const { lng, lat } = m.getCenter();
      try {
        localStorage.setItem(VIEW_KEY, JSON.stringify({ lng, lat, zoom: m.getZoom() }));
      } catch {
        // Storage blocked: the view is not kept.
      }
    });
    m.on('load', () => {
      m.addSource('route', { type: 'geojson', data: lines(paths) });
      m.addSource('reach', { type: 'geojson', data: polygon(reach) });
      m.addLayer({
        id: 'reach-fill',
        type: 'fill',
        source: 'reach',
        paint: { 'fill-color': '#2ea8ff', 'fill-opacity': 0.2 }
      });
      m.addLayer({
        id: 'reach-line',
        type: 'line',
        source: 'reach',
        paint: { 'line-color': '#2ea8ff', 'line-width': 2 }
      });
      m.addSource('rings', { type: 'geojson', data: rings(points) });
      m.addLayer({
        id: 'rings-fill',
        type: 'fill',
        source: 'rings',
        paint: { 'fill-color': '#ffd400', 'fill-opacity': 0.1 }
      });
      m.addLayer({
        id: 'rings-line',
        type: 'line',
        source: 'rings',
        paint: { 'line-color': '#ffd400', 'line-width': 1 }
      });
      m.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route',
        layout: { 'line-join': 'round' },
        paint: { 'line-color': '#0b0c0f', 'line-width': 7 }
      });
      m.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        filter: ['!', ['get', 'walk']],
        layout: { 'line-join': 'round' },
        paint: { 'line-color': '#ffd400', 'line-width': 3 }
      });
      m.addLayer({
        id: 'route-walk',
        type: 'line',
        source: 'route',
        filter: ['get', 'walk'],
        layout: { 'line-join': 'round' },
        paint: { 'line-color': '#ffd400', 'line-width': 3, 'line-dasharray': [2, 1.5] }
      });
      // An empty layer that only carries the credit of the paths while the route follows one.
      m.addSource('paths', { type: 'geojson', data: lines([]), attribution: BASEMAPS.osm.attribution });
      m.addLayer({ id: 'paths', type: 'line', source: 'paths', layout: { visibility: 'none' } });
      m.addSource('trip', { type: 'geojson', data: tripLines(null) });
      m.addLayer({
        id: 'trip-casing',
        type: 'line',
        source: 'trip',
        layout: { 'line-join': 'round' },
        paint: { 'line-color': '#0b0c0f', 'line-width': 8 }
      });
      m.addLayer({
        id: 'trip-fly',
        type: 'line',
        source: 'trip',
        filter: ['!', ['get', 'walk']],
        layout: { 'line-join': 'round' },
        paint: { 'line-color': '#2ea8ff', 'line-width': 4 }
      });
      m.addLayer({
        id: 'trip-walk',
        type: 'line',
        source: 'trip',
        filter: ['get', 'walk'],
        layout: { 'line-join': 'round' },
        paint: { 'line-color': '#4ade80', 'line-width': 4, 'line-dasharray': [2, 1] }
      });
      // Wide and not visible, so a finger can take hold of the line.
      m.addLayer({
        id: 'trip-hit',
        type: 'line',
        source: 'trip',
        paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 20 }
      });
      m.on('mousedown', 'trip-hit', dragTrip);
      m.on('touchstart', 'trip-hit', (e) => e.points.length === 1 && dragTrip(e));
      layers.attach(m, 'route-casing');
      detachMeasure = attachMeasure(m, measure);
      ready = true;
    });
    m.on('click', (e) => {
      // An armed glide start is the newer intent, so it wins over a plugin that holds the clicks.
      if (measure.active || (layers.claimed && !armed)) return;
      onselect(null);
      if (armed) return onstart({ lat: e.lngLat.lat, lon: e.lngLat.lng });
      onadd({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    });
    const resize = new ResizeObserver(() => m.resize());
    resize.observe(container);
    return () => {
      resize.disconnect();
      layers.detach();
      detachMeasure?.();
      m.remove();
    };
  });

  $effect(() => {
    if (!ready || !map) return;
    void (map.getSource('rings') as GeoJSONSource).setData(rings(points));
    void selected;
    void measure.active;
    void layers.claimed;
    rebuild();
  });

  $effect(() => {
    if (!ready || !map) return;
    void (map.getSource('route') as GeoJSONSource).setData(lines(paths));
    const credit = !!trip || paths.some((p) => p.via);
    map.setLayoutProperty('paths', 'visibility', credit ? 'visible' : 'none');
  });

  $effect(() => {
    if (!ready || !map) return;
    const on = map;
    void (on.getSource('trip') as GeoJSONSource).setData(tripLines(trip));
    const label = (p: LatLon, className: string, text: string, name: string) => {
      const el = document.createElement('div');
      el.className = className;
      el.role = 'img';
      el.textContent = text;
      el.ariaLabel = name;
      return new maplibregl.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(on);
    };

    const shown = [
      ...(trip?.legs.flatMap((l) => l.climbs) ?? []).map((p, i) =>
        label(p, 'climb', String(i + 1), m.hikefly_climb({ n: i + 1 }))
      ),
      ...(trip?.nights ?? []).map((p, i) => label(p, 'climb night', '☾', m.hikefly_night({ n: i + 1 })))
    ];
    return () => shown.forEach((x) => x.remove());
  });

  $effect(() => {
    if (!ready || !map) return;
    void (map.getSource('reach') as GeoJSONSource).setData(polygon(reach));
  });

  $effect(() => {
    if (!ready || !map) return;
    map.getCanvas().style.cursor = armed || layers.claimed ? 'crosshair' : '';
  });

  $effect(() => {
    startMarker?.remove();
    startMarker = undefined;
    if (!ready || !map || !start) return;
    const el = document.createElement('div');
    el.className = 'glide-start';
    el.role = 'img';
    el.ariaLabel = m.glide_start_marker();
    startMarker = new maplibregl.Marker({ element: el }).setLngLat([start.lon, start.lat]).addTo(map);
  });

  $effect(() => {
    const { show, classes, maxFloor, opacity, key } = airspacePrefs;
    if (!ready || !map) return;
    syncAirspaces(map, { show, classes, maxFloor, opacity }, key, 'route-casing');
  });

  $effect(() => {
    const features = openAirFiles.visibleFeatures;
    const opacity = airspacePrefs.opacity;
    if (!ready || !map) return;
    syncOpenAir(map, features, opacity, 'route-casing');
  });

  $effect(() => {
    const draw = thermalOverlayPrefs.draw;
    if (!ready || !map) return;
    syncThermals(map, draw, 'route-casing');
  });

  $effect(() => {
    const active = basemap;
    if (!ready || !map) return;
    for (const id of BASEMAP_IDS) map.setLayoutProperty(id, 'visibility', id === active ? 'visible' : 'none');
    map.setLayoutProperty('hillshade', 'visibility', active === 'osm' ? 'visible' : 'none');
  });
</script>

<div class="wrap">
  <div class="map" bind:this={container}></div>
  {#if !ready}<p class="loading" role="status">{m.plan_map_loading()}</p>{/if}
  {#if map}<PlaceSearch {map} />{/if}
</div>

<style>
  .wrap {
    position: relative;
    width: 100%;
    height: 100%;
  }
  .map {
    width: 100%;
    height: 100%;
  }
  /* Covers the empty canvas until the style loads. Clicks pass through to the map. */
  .loading {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    margin: 0;
    background: var(--surface);
    color: var(--muted);
    pointer-events: none;
  }
  /* Base button styles add min-height and inline-flex, which push the number off center. */
  .map :global(.pt) {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    min-height: 0;
    padding: 0;
    text-align: center;
    border-radius: 50%;
    border: 2px solid #0b0c0f;
    background: #ffd400;
    color: #0b0c0f;
    font: 600 13px/1 var(--display, sans-serif);
    cursor: grab;
  }
  .map :global(.pt.sel),
  .map :global(.pt:focus-visible) {
    background: #fff;
    outline: 2px solid #ffd400;
  }
  .map :global(.glide-start) {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 3px solid #fff;
    background: #2ea8ff;
    outline: 2px solid #0b0c0f;
  }
  /* The pointer goes through to the line, which can be dragged there. */
  .map :global(.climb) {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 4px;
    border: 2px solid #0b0c0f;
    background: #2ea8ff;
    color: #0b0c0f;
    font: 600 12px/1 var(--display, sans-serif);
    pointer-events: none;
  }
  .map :global(.climb.night) {
    background: #0b0c0f;
    border-color: #fff;
    color: #fff;
  }
  .map :global(.mid) {
    width: 12px;
    height: 12px;
    min-height: 0;
    padding: 0;
    border-radius: 50%;
    border: 2px solid #ffd400;
    background: #0b0c0f;
    cursor: copy;
  }
</style>
