import { describe, expect, it } from 'vitest';

import { covers, loadBox, wrapLon } from './area';

describe('wrapLon', () => {
  it('keeps longitudes in -180 up to 180', () => {
    expect([0, 179.5, 180, 190, -180, -190, 540].map(wrapLon)).toEqual([0, 179.5, -180, -170, -180, 170, -180]);
  });
});

describe('loadBox', () => {
  it('is centered away from the limits', () => {
    expect(loadBox({ lat: 46, lon: 8 }, 1)).toEqual({ south: 45, north: 47, west: 7, east: 9 });
  });

  it('clamps the latitude', () => {
    const b = loadBox({ lat: 89, lon: 0 }, 2);
    expect(b.north).toBe(85);
    expect(b.south).toBe(87);
    expect(loadBox({ lat: -86, lon: 0 }, 2).south).toBe(-85);
  });

  it('wraps the center and cuts at the antimeridian on the side of the center', () => {
    expect(loadBox({ lat: 0, lon: 190 }, 2)).toMatchObject({ west: -170 - 2, east: -170 + 2 });
    expect(loadBox({ lat: 0, lon: 179 }, 2)).toMatchObject({ west: 177, east: 180 });
    expect(loadBox({ lat: 0, lon: -179 }, 2)).toMatchObject({ west: -180, east: -177 });
  });
});

describe('covers', () => {
  const box = loadBox({ lat: 46, lon: 8 }, 2);

  it('keeps the box while the center stays in its middle', () => {
    expect(covers(box, { lat: 46.5, lon: 8.5 }, 2)).toBe(true);
    expect(covers(box, { lat: 47.5, lon: 8 }, 2)).toBe(false);
    expect(covers(undefined, { lat: 46, lon: 8 }, 2)).toBe(false);
  });

  it('does not ask again and again at a limit', () => {
    const edge = loadBox({ lat: 0, lon: 179.5 }, 2);
    expect(covers(edge, { lat: 0, lon: 179.5 }, 2)).toBe(true);
    const pole = loadBox({ lat: 84.5, lon: 0 }, 2);
    expect(covers(pole, { lat: 84.5, lon: 0 }, 2)).toBe(true);
  });
});
