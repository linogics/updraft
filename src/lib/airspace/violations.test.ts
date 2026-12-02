import { describe, expect, it } from 'vitest';

import type { Crossing } from './crossings';
import type { AirspaceFeature } from './tiles';
import { findViolations } from './violations';

const feat = (props: Record<string, unknown>) =>
  ({
    properties: { icao_class: 'D', lower_limit_unit: 'M', upper_limit_unit: 'M', ...props },
    geometry: { type: 'Polygon', coordinates: [] }
  }) as unknown as AirspaceFeature;
const msl = {
  lower_limit_value: 1000,
  lower_limit_reference_datum: 'MSL',
  upper_limit_value: 2000,
  upper_limit_reference_datum: 'MSL'
};
const cross = (feature: AirspaceFeature, ranges: [number, number][]): Crossing[] => [{ feature, ranges }];
const alts = (...a: number[]) => a.map((alt) => ({ alt }));

describe('findViolations', () => {
  it('reports the span inside the volume', () => {
    const f = feat(msl);
    expect(findViolations(alts(500, 1500, 1800, 2500), undefined, cross(f, [[0, 3]]), 1013.25)).toEqual([
      { feature: f, start: 1, end: 2 }
    ]);
  });

  it('ignores a track above the ceiling or below the floor', () => {
    expect(findViolations(alts(2500, 2600, 500), undefined, cross(feat(msl), [[0, 2]]), 1013.25)).toEqual([]);
  });

  it('only checks fixes inside the crossing range', () => {
    expect(findViolations(alts(1500, 1500, 1500), undefined, cross(feat(msl), [[1, 1]]), 1013.25)).toMatchObject([
      { start: 1, end: 1 }
    ]);
  });

  it('reports two spans of one crossing range', () => {
    const v = findViolations(alts(1500, 500, 1500, 1600), undefined, cross(feat(msl), [[0, 3]]), 1013.25);
    expect(v.map((x) => [x.start, x.end])).toEqual([
      [0, 0],
      [2, 3]
    ]);
  });

  it('uses ground heights for AGL limits', () => {
    const f = feat({
      ...msl,
      lower_limit_value: 100,
      lower_limit_reference_datum: 'GND',
      upper_limit_value: 500,
      upper_limit_reference_datum: 'GND'
    });
    const ground = [1000, 1000, 1000];
    // Heights above ground: 50, 300, 700.
    const v = findViolations(alts(1050, 1300, 1700), ground, cross(f, [[0, 2]]), 1013.25);
    expect(v.map((x) => [x.start, x.end])).toEqual([[1, 1]]);
  });

  it('skips AGL limits until ground loads but counts a GND floor of 0', () => {
    const agl = feat({ ...msl, lower_limit_value: 100, lower_limit_reference_datum: 'GND' });
    expect(findViolations(alts(1500), undefined, cross(agl, [[0, 0]]), 1013.25)).toEqual([]);
    const gnd = feat({ ...msl, lower_limit_value: 0, lower_limit_reference_datum: 'GND' });
    expect(findViolations(alts(1500), undefined, cross(gnd, [[0, 0]]), 1013.25)).toHaveLength(1);
  });

  it('moves flight levels with QNH', () => {
    const f = feat({
      ...msl,
      lower_limit_value: 50,
      lower_limit_unit: 'FL',
      upper_limit_value: 60,
      upper_limit_unit: 'FL'
    });
    // FL50 is 1524 m on ISA, with a lower QNH the level sits lower.
    expect(findViolations(alts(1450), undefined, cross(f, [[0, 0]]), 1013.25)).toEqual([]);
    expect(findViolations(alts(1450), undefined, cross(f, [[0, 0]]), 993.25)).toHaveLength(1);
  });

  it('excludes class G but counts other classes and own files', () => {
    expect(findViolations(alts(1500), undefined, cross(feat({ ...msl, icao_class: 'G' }), [[0, 0]]), 1013.25)).toEqual(
      []
    );
    expect(
      findViolations(alts(1500), undefined, cross(feat({ ...msl, icao_class: 'other' }), [[0, 0]]), 1013.25)
    ).toHaveLength(1);
    expect(
      findViolations(alts(1500), undefined, cross(feat({ ...msl, icao_class: 'G', color: '#f00' }), [[0, 0]]), 1013.25)
    ).toHaveLength(1);
  });

  it('sorts by start over several airspaces', () => {
    const a = feat(msl);
    const b = feat(msl);
    const v = findViolations(
      alts(1500, 1500, 1500),
      undefined,
      [...cross(a, [[2, 2]]), ...cross(b, [[0, 0]])],
      1013.25
    );
    expect(v.map((x) => x.feature)).toEqual([b, a]);
  });
});
