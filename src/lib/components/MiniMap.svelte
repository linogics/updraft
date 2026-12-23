<script lang="ts">
  import 'maplibre-gl/dist/maplibre-gl.css';

  import { distance } from '@linogics/updraft-analysis/domain/geo';
  import { goalLine } from '@linogics/updraft-analysis/task/route';
  import type { FeatureCollection } from 'geojson';
  import type {
    ExpressionSpecification,
    GeoJSONSource,
    LayerSpecification,
    SourceSpecification,
    StyleSpecification
  } from 'maplibre-gl';
  import * as maplibregl from 'maplibre-gl';
  // MapLibre derives its worker URL at runtime, which Vite cannot follow; bundle it explicitly.
  import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
  import { onMount } from 'svelte';

  import { bindAirspacePopup, syncAirspaces, syncOpenAir } from '#lib/airspace/layers';
  import { openAirFiles } from '#lib/airspace/openairFiles.svelte';
  import { airspacePrefs } from '#lib/airspace/prefs.svelte';
  import { arrowLine, climbWinds } from '#lib/domain/climbWind';
  import { BASEMAP_IDS, type BasemapId, type TrackStyle } from '#lib/domain/scene';
  import { smoothPath } from '#lib/domain/smooth';
  import { positionAt } from '#lib/domain/timeline';
  import { BASEMAPS, TERRARIUM_ATTRIBUTION, TERRARIUM_MAX_ZOOM, TERRARIUM_URL } from '#lib/map/basemaps';
  import { attachMeasure } from '#lib/map/measureLayer.svelte';
  import { rings } from '#lib/map/rings';
  import { colorPrefs } from '#lib/state/colorPrefs.svelte';
  import { measure } from '#lib/state/measure.svelte';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { xcPrefs } from '#lib/state/xcPrefs.svelte';
  import { studioTask } from '#lib/task/studioTask.svelte';
  import { pointColor } from '#lib/task/style';
  import { syncThermals } from '#lib/thermals/layers';
  import { thermalOverlayPrefs } from '#lib/thermals/prefs.svelte';
  import { windPoints } from '#lib/ui/chartValues';
  import { varioColor } from '#lib/ui/colors';
  import { colorRuns, trackColorAt } from '#lib/ui/trackColors';
  import { ring } from '#lib/xc/ring';

  let { studio, follow = false }: { studio: StudioState; follow?: boolean } = $props();

  /** Topo is already shaded and satellite shows real relief; hillshade only helps the flat OSM map. */
  const shaded = (id: BasemapId) => id === 'osm';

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
      layout: { visibility: shaded(active) ? 'visible' : 'none' },
      paint: { 'hillshade-exaggeration': 0.35 }
    });
    return { version: 8, sources, layers };
  }

  let container: HTMLDivElement;
  let map: maplibregl.Map | undefined;
  let ready = $state(false);
  let detachMeasure: (() => void) | undefined;

  /** The fix of the selected track closest to a place, when it is within 20 px. */
  function nearFix(click: { lat: number; lon: number }, mm: maplibregl.Map) {
    const sel = studio.selected;
    if (!sel) return null;
    let best = 0;
    let bestDist = Infinity;
    sel.flight.fixes.forEach((f, i) => {
      const d = distance(click, f);
      if (d < bestDist) [best, bestDist] = [i, d];
    });
    const pxPerMetre = 1 / ((156543 * Math.cos((click.lat * Math.PI) / 180)) / 2 ** mm.getZoom());
    return bestDist * pxPerMetre < 20 ? sel.flight.fixes[best] : null;
  }

  function trackData(): FeatureCollection {
    return {
      type: 'FeatureCollection',
      // One line per colour run, so the 2D track follows the colour mode like the 3D one.
      features: studio.flights
        .filter((f) => f.visible)
        .flatMap((f) => {
          const { fixes } = f.flight;
          const selected = f.flight.id === studio.selected?.flight.id;
          const path = smoothPath(fixes, studio.smoothTrack ? 3 : 0);
          return colorRuns(fixes.length, trackColorAt(f, studio.colorBy, true, studio.colorRange)).map((run) => ({
            type: 'Feature' as const,
            properties: { color: run.color, selected },
            geometry: {
              type: 'LineString' as const,
              coordinates: path.points.slice(path.index[run.start], path.index[run.end] + 1).map((x) => [x.lon, x.lat])
            }
          }));
        })
    };
  }

  function pilotData(t: number): FeatureCollection {
    return {
      type: 'FeatureCollection',
      features: studio.flights
        .filter((f) => f.visible)
        .map((f) => {
          const p = positionAt(f.flight.fixes, t);
          return {
            type: 'Feature',
            properties: { color: f.color },
            geometry: { type: 'Point', coordinates: [p.lon, p.lat] }
          };
        })
    };
  }

  function thermalData(): FeatureCollection {
    const sel = studio.selected;
    return {
      type: 'FeatureCollection',
      features: (sel?.climbs.thermals ?? []).map((t) => ({
        type: 'Feature',
        properties: { label: `+${Math.round(t.gain)}`, color: varioColor(t.avgClimb) },
        geometry: { type: 'Point', coordinates: [t.centerLon, t.centerLat] }
      }))
    };
  }

  /** One arrow per climb of the selected pilot, from the climb to where the wind blows to. */
  function windData(): FeatureCollection {
    const sel = colorPrefs.value.windArrows ? studio.selected : undefined;
    const { thermals } = sel?.climbs ?? { thermals: [] };
    return {
      type: 'FeatureCollection',
      features: sel
        ? climbWinds(thermals, sel.flight.fixes, windPoints(sel)).map((w) => ({
            type: 'Feature' as const,
            properties: {},
            geometry: {
              type: 'LineString' as const,
              coordinates: arrowLine({ lat: thermals[w.climb].centerLat, lon: thermals[w.climb].centerLon }, w)
            }
          }))
        : []
    };
  }

  function xcData(): FeatureCollection {
    const xc = xcPrefs.enabled ? studio.selected?.xc : undefined;
    const coords = (pts: { lat: number; lon: number }[]) => pts.map((p) => [p.lon, p.lat]);
    const lines = xc ? [xc.turnpoints, ...(xc.closing ? [ring(xc.closing.center, xc.closing.radius)] : [])] : [];
    return {
      type: 'FeatureCollection',
      features: [
        ...lines.map((pts) => ({
          type: 'Feature' as const,
          properties: {},
          geometry: { type: 'LineString' as const, coordinates: coords(pts) }
        })),
        ...(xc?.turnpoints ?? []).map((p) => ({
          type: 'Feature' as const,
          properties: {},
          geometry: { type: 'Point' as const, coordinates: [p.lon, p.lat] }
        }))
      ]
    };
  }

  /** Task points the visible pilots reached. */
  function tagData(): FeatureCollection {
    return {
      type: 'FeatureCollection',
      features: studio.taskResults.flags.map((f) => ({
        type: 'Feature',
        properties: { color: f.color, name: f.name },
        geometry: { type: 'Point', coordinates: [f.lon, f.lat] }
      }))
    };
  }

  /** Cylinders, goal line and optimised route of the task. */
  function taskData(): { cylinders: FeatureCollection; lines: FeatureCollection } {
    const v = studioTask.value;
    const line = v && goalLine(v.points, v.task);
    const lines = [
      ...(studioTask.route ? [{ kind: 'route', path: studioTask.route.path }] : []),
      ...(line ? [{ kind: 'goal', path: line }] : [])
    ];
    return {
      cylinders: v ? rings(v.points, (p, i) => ({ color: pointColor(p, i, v.points.length) })) : rings([]),
      lines: {
        type: 'FeatureCollection',
        features: lines.map((l) => ({
          type: 'Feature',
          properties: { kind: l.kind },
          geometry: { type: 'LineString', coordinates: l.path.map((p) => [p.lon, p.lat]) }
        }))
      }
    };
  }

  /** Width, outline and glow of the 2D tracks. Curtain has no 2D form and draws solid. */
  function applyTrackStyle(m: maplibregl.Map, style: TrackStyle, width: number) {
    const w = (extra: number, scale = 1): ExpressionSpecification => [
      'case',
      ['get', 'selected'],
      (width + 1) * scale + extra,
      width * scale + extra
    ];
    m.setPaintProperty('tracks', 'line-width', w(0));
    m.setPaintProperty('tracks-casing', 'line-width', w(4));
    m.setPaintProperty('tracks-glow', 'line-width', w(0, 3));
    m.setPaintProperty('tracks-glow', 'line-blur', width * 2);
    // Dasharray is in line widths. Round caps would fill the gaps.
    m.setPaintProperty('tracks', 'line-dasharray', style === 'dashed' ? [4, 2] : undefined);
    m.setLayoutProperty('tracks', 'line-cap', style === 'dashed' ? 'butt' : 'round');
    m.setLayoutProperty('tracks-casing', 'visibility', style === 'outline' ? 'visible' : 'none');
    m.setLayoutProperty('tracks-glow', 'visibility', style === 'glow' ? 'visible' : 'none');
  }

  onMount(() => {
    maplibregl.setWorkerUrl(maplibreWorkerUrl);
    const bounds = new maplibregl.LngLatBounds();
    for (const f of studio.flights) for (const x of f.flight.fixes) bounds.extend([x.lon, x.lat]);

    map = new maplibregl.Map({
      container,
      style: baseStyle(studio.basemap),
      bounds: bounds.isEmpty() ? undefined : bounds,
      fitBoundsOptions: { padding: 30 },
      attributionControl: { compact: true }
    });
    const m = map;

    m.on('load', () => {
      m.addSource('tracks', { type: 'geojson', data: trackData() });
      m.addSource('pilots', { type: 'geojson', data: pilotData(studio.time) });
      m.addSource('thermals', { type: 'geojson', data: thermalData() });
      const round = { 'line-join': 'round', 'line-cap': 'round' } as const;
      const task = taskData();
      m.addSource('task-cylinders', { type: 'geojson', data: task.cylinders });
      m.addSource('task-lines', { type: 'geojson', data: task.lines });
      m.addLayer({
        id: 'task-fill',
        type: 'fill',
        source: 'task-cylinders',
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.12 }
      });
      m.addLayer({
        id: 'task-outline',
        type: 'line',
        source: 'task-cylinders',
        paint: { 'line-color': ['get', 'color'], 'line-width': 1.5 }
      });
      m.addLayer({
        id: 'task-goal',
        type: 'line',
        source: 'task-lines',
        filter: ['==', ['get', 'kind'], 'goal'],
        paint: { 'line-color': '#ff4d4d', 'line-width': 3 }
      });
      m.addLayer({
        id: 'task-route',
        type: 'line',
        source: 'task-lines',
        filter: ['==', ['get', 'kind'], 'route'],
        paint: { 'line-color': '#fff', 'line-width': 2, 'line-dasharray': [3, 2] }
      });
      m.addLayer({
        id: 'tracks-casing',
        type: 'line',
        source: 'tracks',
        layout: round,
        paint: { 'line-color': '#0b0c0f' }
      });
      m.addLayer({
        id: 'tracks-glow',
        type: 'line',
        source: 'tracks',
        paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.45 }
      });
      m.addLayer({
        id: 'tracks',
        type: 'line',
        source: 'tracks',
        layout: round,
        paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.9 }
      });
      applyTrackStyle(m, studio.trackStyle, studio.trackWidth);
      m.addLayer({
        id: 'thermals',
        type: 'circle',
        source: 'thermals',
        paint: { 'circle-radius': 5, 'circle-color': ['get', 'color'], 'circle-opacity': 0.7 }
      });
      m.addSource('wind', { type: 'geojson', data: windData() });
      m.addLayer({
        id: 'wind',
        type: 'line',
        source: 'wind',
        layout: round,
        paint: { 'line-color': '#fff', 'line-width': 2.5 }
      });
      m.addSource('xc', { type: 'geojson', data: xcData() });
      m.addLayer({
        id: 'xc-casing',
        type: 'line',
        source: 'xc',
        filter: ['!=', '$type', 'Point'],
        layout: round,
        paint: { 'line-color': '#0b0c0f', 'line-width': 5 }
      });
      m.addLayer({
        id: 'xc',
        type: 'line',
        source: 'xc',
        filter: ['!=', '$type', 'Point'],
        paint: { 'line-color': '#fff', 'line-width': 2, 'line-dasharray': [2, 2] }
      });
      m.addLayer({
        id: 'xc-points',
        type: 'circle',
        source: 'xc',
        filter: ['==', '$type', 'Point'],
        paint: {
          'circle-radius': 4,
          'circle-color': '#fff',
          'circle-stroke-color': '#0b0c0f',
          'circle-stroke-width': 2
        }
      });
      m.addSource('tags', { type: 'geojson', data: tagData() });
      m.addLayer({
        id: 'tags',
        type: 'circle',
        source: 'tags',
        paint: {
          'circle-radius': 5,
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#fff',
          'circle-stroke-width': 2
        }
      });
      m.addLayer({
        id: 'pilots',
        type: 'circle',
        source: 'pilots',
        paint: {
          'circle-radius': 7,
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#fff',
          'circle-stroke-width': 2
        }
      });
      detachMeasure = attachMeasure(m, measure, (p, mm) => {
        const fix = nearFix(p, mm);
        return fix && { lat: fix.lat, lon: fix.lon, alt: fix.alt + (studio.selected?.altOffset ?? 0) };
      });
      ready = true;
    });

    bindAirspacePopup(m, () => unitPrefs.units);

    // Click near the selected track to jump there in time. With the measure tool on, the click adds a point instead.
    m.on('click', (e) => {
      if (measure.active) return;
      const fix = nearFix({ lat: e.lngLat.lat, lon: e.lngLat.lng }, m);
      if (fix) studio.seek(fix.t);
    });

    const resize = new ResizeObserver(() => m.resize());
    resize.observe(container);
    return () => {
      resize.disconnect();
      detachMeasure?.();
      m.remove();
    };
  });

  $effect(() => {
    const t = studio.time;
    if (!ready || !map) return;
    void (map.getSource('pilots') as GeoJSONSource).setData(pilotData(t));
    const sel = studio.selected;
    if (follow && sel && studio.camera !== 'free') {
      const p = positionAt(sel.flight.fixes, t);
      map.setCenter([p.lon, p.lat]);
    }
  });

  $effect(() => {
    const { trackStyle, trackWidth } = studio;
    if (!ready || !map) return;
    applyTrackStyle(map, trackStyle, trackWidth);
  });

  $effect(() => {
    const { show, classes, maxFloor, opacity, key } = airspacePrefs;
    if (!ready || !map) return;
    syncAirspaces(map, { show, classes, maxFloor, opacity }, key, 'tracks-casing');
  });

  $effect(() => {
    const features = openAirFiles.visibleFeatures;
    const opacity = airspacePrefs.opacity;
    if (!ready || !map) return;
    syncOpenAir(map, features, opacity, 'tracks-casing');
  });

  $effect(() => {
    const draw = thermalOverlayPrefs.draw;
    if (!ready || !map) return;
    syncThermals(map, draw, 'tracks-casing');
  });

  $effect(() => {
    const active = studio.basemap;
    if (!ready || !map) return;
    for (const id of BASEMAP_IDS) map.setLayoutProperty(id, 'visibility', id === active ? 'visible' : 'none');
    map.setLayoutProperty('hillshade', 'visibility', shaded(active) ? 'visible' : 'none');
  });

  $effect(() => {
    void studio.flights;
    void studio.selected;
    void studio.colorBy;
    void studio.colorRange;
    void studio.smoothTrack;
    void colorPrefs.value.windArrows;
    if (!ready || !map) return;
    void (map.getSource('tracks') as GeoJSONSource).setData(trackData());
    void (map.getSource('thermals') as GeoJSONSource).setData(thermalData());
    void (map.getSource('wind') as GeoJSONSource).setData(windData());
  });

  $effect(() => {
    void studio.selected?.xc;
    void xcPrefs.enabled;
    if (!ready || !map) return;
    void (map.getSource('xc') as GeoJSONSource).setData(xcData());
  });
  $effect(() => {
    const data = tagData();
    if (!ready || !map) return;
    void (map.getSource('tags') as GeoJSONSource).setData(data);
  });
  $effect(() => {
    void studioTask.value;
    void studioTask.route;
    if (!ready || !map) return;
    const task = taskData();
    void (map.getSource('task-cylinders') as GeoJSONSource).setData(task.cylinders);
    void (map.getSource('task-lines') as GeoJSONSource).setData(task.lines);
  });
</script>

<div class="map" bind:this={container}></div>

<style>
  .map {
    width: 100%;
    height: 100%;
  }
</style>
