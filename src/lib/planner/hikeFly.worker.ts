import { groundSeries } from '#lib/map/groundHeights';
import { SyncApi } from '#lib/sync/api/http';

import { type Outcome, type Terrain, type Trip, TripSearch } from './hikeFly';
import { loadTiles } from './paths';

/** Degrees around the points that the search may use. */
const PAD = 0.12;
const MAX_CELLS = 200;
/** Grid spacing in degrees, about 110 m. Zoom 10 tiles have pixels of about that size. */
const GRID = 0.001;
const ZOOM = 10;

// The worker stays for the whole visit of the page, so a second run only loads what is new.
let api: { url: string; client: SyncApi } | undefined;
let terrain: { key: string; grid: Terrain } | undefined;

async function loadTerrain(box: { south: number; west: number; north: number; east: number }): Promise<Terrain> {
  const key = JSON.stringify(box);
  if (terrain?.key === key) return terrain.grid;

  const dLon = GRID / Math.cos((((box.south + box.north) / 2) * Math.PI) / 180);
  const rows = Math.ceil((box.north - box.south) / GRID) + 1;
  const cols = Math.ceil((box.east - box.west) / dLon) + 1;
  const at = Array.from({ length: rows * cols }, (_, i) => ({
    lat: box.south + Math.floor(i / cols) * GRID,
    lon: box.west + (i % cols) * dLon
  }));
  const grid = { south: box.south, west: box.west, dLat: GRID, dLon, rows, cols, h: await groundSeries(at, ZOOM) };
  terrain = { key, grid };
  return grid;
}

async function solve(url: string, trip: Trip): Promise<{ fastest: Outcome; safest: Outcome }> {
  if (api?.url !== url) api = { url, client: new SyncApi({ url }) };
  const { client } = api;
  const all = (failure: 'too-far') => ({ fastest: { failure }, safest: { failure } });

  const lats = trip.points.map((p) => p.lat);
  const lons = trip.points.map((p) => p.lon);
  // Whole tiles, so a point that moves a little needs no new terrain.
  const down = (v: number) => Math.floor((v - PAD) * 10) / 10;
  const up = (v: number) => Math.ceil((v + PAD) * 10) / 10;
  const box = {
    south: down(Math.min(...lats)),
    north: up(Math.max(...lats)),
    west: down(Math.min(...lons)),
    east: up(Math.max(...lons))
  };
  // The upper edges belong to the next tiles.
  const tiles = await loadTiles(client, { ...box, north: box.north - 1e-6, east: box.east - 1e-6 }, MAX_CELLS);
  if (!tiles) return all('too-far');

  const around = 0.13;
  const [{ zones }, grid] = await Promise.all([
    client.getXcZones({
      south: box.south - around,
      north: box.north + around,
      west: box.west - around,
      east: box.east + around
    }),
    loadTerrain(box)
  ]);
  const search = new TripSearch({ tiles: tiles.filter((t) => t !== null), zones, terrain: grid }, trip);
  return { fastest: search.run('fastest'), safest: search.run('safest') };
}

self.onmessage = async (e: MessageEvent<{ id: number; url: string; trip: Trip }>) => {
  const { id, url, trip } = e.data;
  try {
    self.postMessage({ id, result: await solve(url, trip) });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
