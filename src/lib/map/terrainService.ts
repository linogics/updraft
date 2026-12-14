import { samplePoints } from '@linogics/updraft-analysis/domain/measure';

import type { TerrainSample, TerrainService } from '#lib/plugins/api';
import { terrainSchema } from '#lib/plugins/coreSchemas';
import { services } from '#lib/plugins/services';

import { groundSeries } from './groundHeights';

export const TERRAIN_SERVICE = 'updraft/terrain@1';

const MAX_POINTS = 2000;
const MAX_SAMPLES = 500;
const MIN_STEP = 10;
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

/** The ground along the straight line from a to b. */
export async function groundProfile(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
  step = 50
): Promise<TerrainSample[]> {
  const line = samplePoints(a, b, Math.max(MIN_STEP, step), MAX_SAMPLES);
  const heights = await groundSeries(line);
  return line.map((p, i) => ({ ...p, height: heights[i] }));
}

/** Provides `updraft/terrain@1` for the whole app. Returns the unregister function. */
export function provideTerrainService() {
  return services.provide(
    TERRAIN_SERVICE,
    (): TerrainService =>
      Object.freeze<TerrainService>({
        async heights(points) {
          if (!Array.isArray(points)) throw new Error('Points must be an array.');
          if (points.length > MAX_POINTS) throw new Error(`More than ${MAX_POINTS} points.`);
          return [...(await groundSeries(points.map(checkPoint)))];
        },
        profile: async (a, b, step) => groundProfile(checkPoint(a, 0), checkPoint(b, 1), step)
      }),
    'updraft',
    terrainSchema
  );
}
