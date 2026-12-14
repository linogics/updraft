import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AirspaceService } from '#lib/plugins/api';
import { services } from '#lib/plugins/services';

import { AIRSPACE_SERVICE, provideAirspaceService } from './airspaceService.svelte';

const own = vi.hoisted(() => ({
  type: 'Feature',
  properties: {
    name: 'MINE',
    color: '#f00',
    lower_limit_value: 0,
    lower_limit_unit: 'M',
    lower_limit_reference_datum: 'GND',
    upper_limit_value: 2000,
    upper_limit_unit: 'M',
    upper_limit_reference_datum: 'MSL'
  },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [8, 46],
        [8.1, 46],
        [8.1, 46.1],
        [8, 46]
      ]
    ]
  }
}));

vi.mock('./openairFiles.svelte', () => ({ openAirFiles: { visibleFeatures: [own] } }));
vi.mock('./prefs.svelte', () => ({ airspacePrefs: { show: false, key: '', classes: [], maxFloor: 0 } }));

describe('updraft/airspace@1', () => {
  afterEach(() => services.unregisterOwner('updraft'));

  it('gives the own airspaces in the box as plain data', async () => {
    provideAirspaceService();
    const a = services.use<AirspaceService>(AIRSPACE_SERVICE);
    const [f] = await a.features([7.9, 45.9, 8.2, 46.2]);
    expect(f).toMatchObject({
      name: 'MINE',
      color: '#f00',
      lower: { ref: 'GND', value: 0 },
      upper: { ref: 'MSL', value: 2000 }
    });
    expect(await a.features([9, 46, 9.1, 46.1])).toEqual([]);
    expect(a.height(f.lower, 700)).toBe(700);
  });

  it('puts flight levels lower on a low pressure day', () => {
    provideAirspaceService();
    const a = services.use<AirspaceService>(AIRSPACE_SERVICE);
    const fl = { ref: 'STD', value: 3048 } as const;
    const std = a.height(fl, 0);
    expect(a.height(fl, 0, 1013.25)).toBeCloseTo(std);
    expect(a.height(fl, 0, 990)).toBeLessThan(std - 150);
    // Out of range falls back to the standard pressure, the schema refuses NaN.
    expect(a.height(fl, 0, 500)).toBeCloseTo(std);
    expect(() => a.height(fl, 0, NaN)).toThrow('qnh');
  });

  it('refuses boxes that are wrong or too big', async () => {
    provideAirspaceService();
    const a = services.use<AirspaceService>(AIRSPACE_SERVICE);
    await expect(a.features([0, 0, 5, 1])).rejects.toThrow('3 degrees');
    await expect(a.features([1, 0, 0, 1])).rejects.toThrow('west');
  });
});
