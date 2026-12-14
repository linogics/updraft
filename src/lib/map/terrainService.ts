import { samplePoints } from '@linogics/updraft-analysis/domain/measure';

import type { TerrainSample, TerrainService } from '#lib/plugins/api';
import { terrainSchema } from '#lib/plugins/coreSchemas';
import { services } from '#lib/plugins/services';

import { GROUND_ZOOM, groundSeries, locate } from './groundHeights';

export const TERRAIN_SERVICE = 'updraft/terrain@1';

const MAX_POINTS = 2000;
const MAX_SAMPLES = 500;
const MIN_STEP = 10;
/** Terrain tiles one plugin call may load, so a call cannot start hundreds of requests. */
const MAX_TILES = 128;
/** Web Mercator tiles end here. */
const MAX_LAT = 85;

function checkPoint(p: unknown, i: number) {
  const { lat, lon } = (typeof p === 'object' && p !== null ? p : {}) as Record<string, unknown>;
  if (
    typeof lat !== 'number' ||
    !(lat >= -MAX_LAT && lat <= MAX_LAT) ||
    typeof lon !== 'number' ||
    !(lon >= -180 && lon < 180)
  ) {
    throw new Error(`Point ${i} needs a finite lat between -85 and 85 and lon from -180 to below 180.`);
  }

  return { lat, lon };
}

function checkTiles<T extends { lat: number; lon: number }>(points: T[]): T[] {
  const tiles = new Set(
    points.map((p) => {
      const t = locate(p.lat, p.lon, GROUND_ZOOM);
      return `${t.x}/${t.y}`;
    })
  );
  if (tiles.size > MAX_TILES) throw new Error(`The points cover more than ${MAX_TILES} terrain tiles.`);
  return points;
}

const profileLine = (a: { lat: number; lon: number }, b: { lat: number; lon: number }, step: number) =>
  samplePoints(a, b, Math.max(MIN_STEP, step), MAX_SAMPLES);

async function withHeights(line: ReturnType<typeof samplePoints>): Promise<TerrainSample[]> {
  const heights = await groundSeries(line);
  return line.map((p, i) => ({ ...p, height: heights[i] }));
}

/** The ground along the straight line from a to b. */
export const groundProfile = (a: { lat: number; lon: number }, b: { lat: number; lon: number }, step = 50) =>
  withHeights(profileLine(a, b, step));

/** Provides `updraft/terrain@1` for the whole app. Returns the unregister function. */
export function provideTerrainService() {
  return services.provide(
    TERRAIN_SERVICE,
    (): TerrainService =>
      Object.freeze<TerrainService>({
        async heights(points) {
          if (!Array.isArray(points)) throw new Error('Points must be an array.');
          if (points.length > MAX_POINTS) throw new Error(`More than ${MAX_POINTS} points.`);
          return [...(await groundSeries(checkTiles(points.map(checkPoint))))];
        },
        profile: async (a, b, step = 50) =>
          withHeights(checkTiles(profileLine(checkPoint(a, 0), checkPoint(b, 1), step)))
      }),
    'updraft',
    terrainSchema
  );
}
