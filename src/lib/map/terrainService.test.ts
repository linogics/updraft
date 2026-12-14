import { afterEach, describe, expect, it, vi } from 'vitest';

import type { TerrainService } from '#lib/plugins/api';
import { services } from '#lib/plugins/services';

import { provideTerrainService, TERRAIN_SERVICE } from './terrainService';

vi.mock('./groundHeights', async (real) => ({
  ...(await real<typeof import('./groundHeights')>()),
  groundSeries: async (pts: { lat: number }[]) => Float32Array.from(pts, (p) => p.lat * 10)
}));

describe('updraft/terrain@1', () => {
  afterEach(() => services.unregisterOwner('updraft'));

  it('gives the heights in order and a profile with distances', async () => {
    provideTerrainService();
    const t = services.use<TerrainService>(TERRAIN_SERVICE);
    expect(
      await t.heights([
        { lat: 1, lon: 0 },
        { lat: 2, lon: 0 }
      ])
    ).toEqual([10, 20]);
    const p = await t.profile({ lat: 46, lon: 8 }, { lat: 46.01, lon: 8 }, 100);
    expect(p[0]).toMatchObject({ distance: 0, height: 460 });
    expect(p.length).toBeGreaterThan(10);
  });

  it('refuses bad points and too many points', async () => {
    provideTerrainService();
    const t = services.use<TerrainService>(TERRAIN_SERVICE);
    await expect(t.heights([{ lat: 95, lon: 0 }])).rejects.toThrow('Point 0');
    expect(() => t.profile({ lat: 1, lon: 1 }, { lat: 2, lon: 2 }, Number.NaN)).toThrow('step');
    await expect(t.heights(Array(2001).fill({ lat: 0, lon: 0 }))).rejects.toThrow('2000');
  });

  it('refuses points that spread over too many tiles', async () => {
    provideTerrainService();
    const t = services.use<TerrainService>(TERRAIN_SERVICE);
    // One point per degree of longitude, each in its own tile.
    const far = Array.from({ length: 200 }, (_, i) => ({ lat: 46, lon: i - 100 }));
    await expect(t.heights(far)).rejects.toThrow('tiles');
    await expect(t.profile({ lat: 46, lon: -100 }, { lat: 46, lon: 100 })).rejects.toThrow('tiles');
    const near = Array.from({ length: 200 }, (_, i) => ({ lat: 46, lon: 8 + i * 1e-4 }));
    expect(await t.heights(near)).toHaveLength(200);
  });
});
