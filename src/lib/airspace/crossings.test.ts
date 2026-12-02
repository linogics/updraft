import { describe, expect, it } from 'vitest';

import { findCrossings } from './crossings';
import { AIRSPACE_CLASSES } from './model';
import type { AirspaceFeature } from './tiles';

const prefs = { classes: [...AIRSPACE_CLASSES], maxFloor: 1e9 };
const sq = (x0: number, y0: number, x1: number, y1: number) => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0]
];
const feat = (coordinates: number[][][] | number[][][][], type = 'Polygon', props = {}): AirspaceFeature =>
  ({
    type: 'Feature',
    properties: { icao_class: 'D', lower_limit_value: 0, ...props },
    geometry: { type, coordinates }
  }) as AirspaceFeature;
const track = (lons: number[]) => lons.map((lon) => ({ lon, lat: 0.5 }));

describe('findCrossings', () => {
  const box = feat([sq(0, 0, 1, 1)]);

  it('finds one inside range', () => {
    expect(findCrossings(track([-1, 0.2, 0.5, 2]), [box], prefs)[0].ranges).toEqual([[1, 2]]);
  });

  it('skips the openAIP filters for own features with a colour', () => {
    const own = feat([sq(0, 0, 1, 1)], 'Polygon', { color: '#f00', icao_class: 'G' });
    const only = { classes: ['A' as const], maxFloor: 0 };
    expect(findCrossings(track([0.5]), [own], only)).toHaveLength(1);
    expect(
      findCrossings(track([0.5]), [{ ...own, properties: { ...own.properties, color: undefined } }], only)
    ).toEqual([]);
  });

  it('ignores a track outside', () => {
    expect(findCrossings(track([2, 3]), [box], prefs)).toEqual([]);
  });

  it('treats holes as outside', () => {
    const holed = feat([sq(0, 0, 1, 1), sq(0.4, 0.4, 0.6, 0.6)]);
    expect(findCrossings(track([0.2, 0.5, 0.8]), [holed], prefs)[0].ranges).toEqual([
      [0, 0],
      [2, 2]
    ]);
  });

  it('returns two separate entries', () => {
    expect(findCrossings(track([0.5, 2, 0.5, 0.6]), [box], prefs)[0].ranges).toEqual([
      [0, 0],
      [2, 3]
    ]);
  });

  it('handles MultiPolygon', () => {
    const multi = feat([[sq(0, 0, 1, 1)], [sq(5, 0, 6, 1)]], 'MultiPolygon');
    expect(findCrossings(track([0.5, 3, 5.5]), [multi], prefs)[0].ranges).toEqual([
      [0, 0],
      [2, 2]
    ]);
  });

  it('skips hidden classes and fir', () => {
    const t = track([0.5]);
    expect(findCrossings(t, [box], { ...prefs, classes: ['A'] })).toEqual([]);
    expect(findCrossings(t, [feat([sq(0, 0, 1, 1)], 'Polygon', { type: 'fir' })], prefs)).toEqual([]);
  });
});
