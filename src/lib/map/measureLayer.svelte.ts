import type { LatLon } from '@linogics/updraft-analysis/domain/geo';
import { measureSegment } from '@linogics/updraft-analysis/domain/measure';
import type { GeoJSONSource } from 'maplibre-gl';
import * as maplibregl from 'maplibre-gl';

import { m } from '#lib/paraglide/messages';
import type { MeasureState } from '#lib/state/measure.svelte';
import { unitPrefs } from '#lib/state/units.svelte';
import { formatDistance } from '#lib/ui/units';

/** A place with an altitude in m MSL, for a click that snaps to a track. */
export type Snap = (p: LatLon, map: maplibregl.Map) => (LatLon & { alt: number }) | null;

const SOURCE = 'measure';

function lineOf(points: readonly LatLon[]): GeoJSON.Feature {
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates: points.map((p) => [p.lon, p.lat]) }
  };
}

/**
 * Draws the measure points and lines on a loaded MapLibre map and adds points on click while the tool is on.
 * Points are draggable markers. Returns the function that removes everything.
 */
export function attachMeasure(map: maplibregl.Map, state: MeasureState, snap?: Snap): () => void {
  map.addSource(SOURCE, { type: 'geojson', data: lineOf([]) });
  map.addLayer({
    id: 'measure-casing',
    type: 'line',
    source: SOURCE,
    paint: { 'line-color': '#0b0c0f', 'line-width': 5 }
  });
  map.addLayer({
    id: 'measure-line',
    type: 'line',
    source: SOURCE,
    paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [2, 1] }
  });

  let markers: maplibregl.Marker[] = [];
  // HTML markers, the planner style has no fonts for a symbol layer.
  let labels: maplibregl.Marker[] = [];
  const draw = (points: readonly LatLon[]) => {
    void (map.getSource(SOURCE) as GeoJSONSource).setData(lineOf(points));
    for (const mk of labels) mk.remove();
    labels = points.slice(1).map((b, i) => {
      const a = points[i];
      const el = document.createElement('div');
      el.className = 'measure-leg';
      const { distance } = measureSegment({ ...a, height: null }, { ...b, height: null });
      el.textContent = formatDistance(distance, unitPrefs.units);
      return new maplibregl.Marker({ element: el }).setLngLat([(a.lon + b.lon) / 2, (a.lat + b.lat) / 2]).addTo(map);
    });
  };

  const onclick = (e: maplibregl.MapMouseEvent) => {
    if (!state.active) return;
    const p = { lat: e.lngLat.lat, lon: e.lngLat.lng };
    const snapped = snap?.(p, map);
    state.add(snapped ?? p, snapped?.alt ?? null);
  };

  map.on('click', onclick);

  const stop = $effect.root(() => {
    $effect(() => {
      const canvas = map.getCanvas();
      canvas.style.cursor = state.active ? 'crosshair' : '';
      map.setLayoutProperty('measure-line', 'visibility', state.active ? 'visible' : 'none');
      map.setLayoutProperty('measure-casing', 'visibility', state.active ? 'visible' : 'none');
    });

    $effect(() => {
      const points = state.active ? state.points.map((p) => ({ lat: p.lat, lon: p.lon })) : [];
      const selected = state.selected;
      draw(points);
      for (const mk of markers) mk.remove();
      markers = points.map((p, i) => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'measure-pt' + (i === selected ? ' sel' : '');
        el.textContent = String(i + 1);
        el.ariaLabel = m.measure_point({ n: i + 1 });
        el.onclick = (e) => {
          e.stopPropagation();
          state.selected = i;
        };

        const mk = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([p.lon, p.lat]).addTo(map);
        const at = () => ({ lat: mk.getLngLat().lat, lon: mk.getLngLat().lng });
        // Update the line while dragging, commit only on drag end.
        mk.on('drag', () => draw(points.map((q, j) => (j === i ? at() : q))));
        mk.on('dragend', () => state.move(i, at()));
        return mk;
      });
    });
  });

  return () => {
    stop();
    map.off('click', onclick);
    for (const mk of [...markers, ...labels]) mk.remove();
    markers = [];
    labels = [];
  };
}
