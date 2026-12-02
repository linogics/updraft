import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, VectorTileSource } from 'maplibre-gl';
import * as maplibregl from 'maplibre-gl';

import type { Units } from '#lib/ui/units';

import { AIRSPACE_CLASSES, airspaceLabel, type AirspaceProps, CLASS_COLORS } from './model';
import type { AirspacePrefsValue } from './prefs';
import { type AirspaceFeature, TILE_URL } from './tiles';

const SOURCE = 'airspaces';
export const FILL = 'airspaces-fill';
const LINE = 'airspaces-line';
const OWN_SOURCE = 'openair';
const OWN_FILL = 'openair-fill';
const OWN_LINE = 'openair-line';

const cls: ExpressionSpecification = ['get', 'icao_class'];
const letters = AIRSPACE_CLASSES.filter((c) => c !== 'other').map((c) => c.toLowerCase());

const colorExpr = [
  'match',
  cls,
  ...letters.flatMap((l) => [l, CLASS_COLORS[l.toUpperCase() as keyof typeof CLASS_COLORS]]),
  CLASS_COLORS.other
] as ExpressionSpecification;

function filter(p: AirspacePrefsValue): FilterSpecification {
  const num = (name: string): ExpressionSpecification => ['to-number', ['get', name], 0];
  // Floor in metres, GND counts as 0. Unknown units are treated as metres like the model does.
  const floor: ExpressionSpecification = [
    'case',
    ['==', ['get', 'lower_limit_reference_datum'], 'GND'],
    0,
    ['==', ['get', 'lower_limit_unit'], 'FL'],
    ['*', num('lower_limit_value'), 30.48],
    ['==', ['get', 'lower_limit_unit'], 'FT'],
    ['*', num('lower_limit_value'), 0.3048],
    num('lower_limit_value')
  ];
  const shown = p.classes.filter((c) => c !== 'other').map((c) => c.toLowerCase());
  const hidden = letters.filter((l) => !shown.includes(l));
  const classes: ExpressionSpecification = p.classes.includes('other')
    ? ['!', ['in', cls, ['literal', hidden]]]
    : ['in', cls, ['literal', shown]];
  return ['all', classes, ['<=', floor, p.maxFloor]];
}

/**
 * Adds, updates or removes the airspace layers to match the prefs. Safe to call on every change.
 * `before` keeps the flight layers above the airspaces.
 */
export function syncAirspaces(map: maplibregl.Map, p: AirspacePrefsValue, key: string, before: string) {
  const tiles = `${TILE_URL}?apiKey=${encodeURIComponent(key)}`;
  if (!p.show || !key) {
    for (const id of [LINE, FILL]) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(SOURCE)) map.removeSource(SOURCE);
    return;
  }

  const src = map.getSource<VectorTileSource>(SOURCE);
  if (!src) {
    map.addSource(SOURCE, { type: 'vector', tiles: [tiles], minzoom: 0, maxzoom: 14, attribution: '© openAIP' });
    map.addLayer({ id: FILL, type: 'fill', source: SOURCE, 'source-layer': 'airspaces', paint: {} }, before);
    map.addLayer(
      { id: LINE, type: 'line', source: SOURCE, 'source-layer': 'airspaces', paint: { 'line-width': 1 } },
      before
    );
  } else if (src.tiles?.[0] !== tiles) src.setTiles([tiles]);
  const f = filter(p);
  map.setFilter(FILL, f);
  map.setFilter(LINE, f);
  map.setPaintProperty(FILL, 'fill-color', colorExpr);
  map.setPaintProperty(FILL, 'fill-opacity', p.opacity);
  map.setPaintProperty(LINE, 'line-color', colorExpr);
  map.setPaintProperty(LINE, 'line-opacity', Math.min(1, p.opacity * 3));
}

/** Click shows every airspace under the point. Pieces cut by tile edges share a source_id and appear once. */
export function bindAirspacePopup(map: maplibregl.Map, units: () => Units) {
  map.on('click', (e) => {
    const layers = [FILL, OWN_FILL].filter((id) => map.getLayer(id));
    if (!layers.length) return;
    const seen = new Set<unknown>();
    const lines: string[] = [];
    for (const f of map.queryRenderedFeatures(e.point, { layers })) {
      const props: AirspaceProps = f.properties;
      const id = props.source_id ?? props.name;
      if (seen.has(id)) continue;
      seen.add(id);
      lines.push(airspaceLabel(props, units()));
    }

    if (!lines.length) return;
    const el = document.createElement('div');
    for (const l of lines) el.append(Object.assign(document.createElement('div'), { textContent: l }));
    new maplibregl.Popup({ maxWidth: '320px' }).setLngLat(e.lngLat).setDOMContent(el).addTo(map);
  });
}

/** Draws the own OpenAir features (each with a `color` property) below `before`. An empty list removes the layers. */
export function syncOpenAir(map: maplibregl.Map, features: AirspaceFeature[], opacity: number, before: string) {
  if (!features.length) {
    for (const id of [OWN_LINE, OWN_FILL]) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(OWN_SOURCE)) map.removeSource(OWN_SOURCE);
    return;
  }

  const data: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features };
  const src = map.getSource<GeoJSONSource>(OWN_SOURCE);
  if (src) void src.setData(data);
  else {
    map.addSource(OWN_SOURCE, { type: 'geojson', data });
    map.addLayer({ id: OWN_FILL, type: 'fill', source: OWN_SOURCE, paint: {} }, before);
    map.addLayer({ id: OWN_LINE, type: 'line', source: OWN_SOURCE, paint: { 'line-width': 1 } }, before);
  }

  map.setPaintProperty(OWN_FILL, 'fill-color', ['get', 'color']);
  map.setPaintProperty(OWN_FILL, 'fill-opacity', opacity);
  map.setPaintProperty(OWN_LINE, 'line-color', ['get', 'color']);
  map.setPaintProperty(OWN_LINE, 'line-opacity', Math.min(1, opacity * 3));
}
