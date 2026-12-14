import { VectorTile } from '@mapbox/vector-tile';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { PbfReader } from 'pbf';
import { union } from 'polyclip-ts';

import type { AirspaceProps } from './model';

export type AirspaceFeature = Feature<Polygon | MultiPolygon, AirspaceProps>;

export const TILE_URL = 'https://api.tiles.openaip.net/api/data/openaip/{z}/{x}/{y}.pbf';

/** Decodes the `airspaces` layer of one tile to GeoJSON in lon/lat. */
export function decodeTile(buf: ArrayBuffer, x: number, y: number, z: number): AirspaceFeature[] {
  const layer = new VectorTile(new PbfReader(buf)).layers.airspaces;
  if (!layer) return [];
  const out: AirspaceFeature[] = [];
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    if (f.type === 3) out.push(f.toGeoJSON(x, y, z) as AirspaceFeature);
  }

  return out;
}

const tileX = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
const tileY = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

/** Unions the tile pieces of each airspace (same source_id) into one feature, keeping the first piece's properties. */
export function mergePieces(features: AirspaceFeature[]): AirspaceFeature[] {
  const groups = new Map<string, AirspaceFeature[]>();
  for (const f of features) {
    const g = groups.get(String(f.properties.source_id));
    if (g) g.push(f);
    else groups.set(String(f.properties.source_id), [f]);
  }

  return [...groups.values()].flatMap((g) => {
    if (g.length === 1) return g;
    const [first, ...rest] = g.map((f) =>
      f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
    );

    try {
      const merged = union(first as Parameters<typeof union>[0], ...(rest as Parameters<typeof union>[0][]));

      return [{ ...g[0], geometry: { type: 'MultiPolygon', coordinates: merged } }];
    } catch {
      // A degenerate ring can make the union throw. Seams beat losing the airspace.
      return g;
    }
  });
}

/** Decoded tiles by key and tile, shared by every caller. Loads in flight are shared too. */
const cache = new Map<string, Promise<AirspaceFeature[]>>();
const MAX_CACHED = 256;

function tile(key: string, x: number, y: number, z: number): Promise<AirspaceFeature[]> {
  const id = `${key}|${z}/${x}/${y}`;
  const hit = cache.get(id);
  if (hit) {
    // Newest use last, so the oldest entry goes first.
    cache.delete(id);
    cache.set(id, hit);
    return hit;
  }

  const job = fetch(
    `${TILE_URL.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))}?apiKey=${encodeURIComponent(key)}`
  ).then(async (r) => {
    if (r.status === 404 || r.status === 204) return [];
    if (!r.ok) throw new Error(`openAIP tile ${z}/${x}/${y}: HTTP ${r.status}`);
    return decodeTile(await r.arrayBuffer(), x, y, z);
  });
  // A failed tile loads again next time.
  job.catch(() => cache.get(id) === job && cache.delete(id));
  cache.set(id, job);
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  return job;
}

/**
 * Airspaces of the tiles covering bbox [west, south, east, north]. Tiles are cached, so a repeated or overlapping
 * box loads only its new tiles.
 */
export async function loadAirspaces(
  bbox: [number, number, number, number],
  key: string,
  zoom = 9
): Promise<AirspaceFeature[]> {
  const [w, s, e, n] = bbox;
  const jobs: Promise<AirspaceFeature[]>[] = [];
  for (let x = tileX(w, zoom); x <= tileX(e, zoom); x++) {
    for (let y = tileY(n, zoom); y <= tileY(s, zoom); y++) {
      jobs.push(tile(key, x, y, zoom));
    }
  }

  return mergePieces((await Promise.all(jobs)).flat());
}
