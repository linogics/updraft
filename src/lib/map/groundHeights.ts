import type { LatLon } from '@linogics/updraft-analysis/domain/geo';

import { resampleTerrarium } from '../domain/terrarium';
import { TERRARIUM_URL } from './basemaps';

/** Zoom of the ground lookup: 256 px tiles of ~10 m in the Alps. Same level as takeoff alignment. */
export const GROUND_ZOOM = 13;
const TILE = 256;

/** Tile and pixel (within the tile) under a lat/lon, Web Mercator. */
export function locate(lat: number, lon: number, z: number): { x: number; y: number; px: number; py: number } {
  const n = 2 ** z;
  const rad = (lat * Math.PI) / 180;
  const fx = ((lon + 180) / 360) * n;
  const fy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  return { x, y, px: (fx - x) * TILE, py: (fy - y) * TILE };
}

/** Neighbour tiles for samples in the last pixel column or row. Missing ones fall back to clamping. */
export interface Neighbours {
  right?: Float32Array;
  below?: Float32Array;
  corner?: Float32Array;
}

/** Bilinear sample of a row-major size x size heightmap at pixel (x, y), x and y in [0, size). */
export function sampleBilinear(map: Float32Array, size: number, x: number, y: number, next: Neighbours = {}): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  // Pixel (x0 + dx, y0 + dy), read from the neighbour tile when it crosses the edge.
  const at = (dx: number, dy: number) => {
    const ox = x0 + dx;
    const oy = y0 + dy;
    const tile = ox < size ? (oy < size ? map : next.below) : oy < size ? next.right : next.corner;
    if (!tile) return map[Math.min(oy, size - 1) * size + Math.min(ox, size - 1)];
    return tile[(oy % size) * size + (ox % size)];
  };

  const top = at(0, 0) * (1 - fx) + at(1, 0) * fx;
  const bottom = at(0, 1) * (1 - fx) + at(1, 1) * fx;
  return top * (1 - fy) + bottom * fy;
}

async function fetchTile(x: number, y: number, z: number): Promise<Float32Array> {
  const url = TERRARIUM_URL.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Terrarium tile ${z}/${x}/${y}: HTTP ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return resampleTerrarium(data, canvas.width, TILE);
}

/**
 * Ground height in metres MSL under each fix, same order as the input. Rejects when tiles cannot load.
 * Tiles are not kept after the call (256 KB each), the browser HTTP cache covers repeat loads.
 */
export async function groundSeries(fixes: LatLon[], zoom = GROUND_ZOOM): Promise<Float32Array> {
  const n = 2 ** zoom;
  const at = fixes.map((f) => locate(f.lat, f.lon, zoom));
  const own = new Set(at.map((p) => `${p.x}/${p.y}`));
  // Neighbours are only wanted for fixes in the last pixel column or row. Tile x wraps at the antimeridian.
  const needed = new Map<string, { x: number; y: number }>(at.map((p) => [`${p.x}/${p.y}`, p]));
  const want = (x: number, y: number) => needed.set(`${x % n}/${y}`, { x: x % n, y });
  for (const p of at) {
    const r = p.px >= TILE - 1;
    const b = p.py >= TILE - 1;
    if (r) want(p.x + 1, p.y);
    if (b) want(p.x, p.y + 1);
    if (r && b) want(p.x + 1, p.y + 1);
  }

  const loaded = new Map(
    await Promise.all(
      [...needed].map(async ([key, p]) => {
        // Own tiles must load, a failed neighbour only falls back to clamping.
        const tile = own.has(key)
          ? await fetchTile(p.x, p.y, zoom)
          : await fetchTile(p.x, p.y, zoom).catch(() => undefined);
        return [key, tile] as const;
      })
    )
  );
  return Float32Array.from(at, (p) =>
    sampleBilinear(loaded.get(`${p.x}/${p.y}`)!, TILE, p.px, p.py, {
      right: loaded.get(`${(p.x + 1) % n}/${p.y}`),
      below: loaded.get(`${p.x}/${p.y + 1}`),
      corner: loaded.get(`${(p.x + 1) % n}/${p.y + 1}`)
    })
  );
}
