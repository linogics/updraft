import { distance } from '@linogics/updraft-analysis/domain/geo';
import { describe, expect, it } from 'vitest';

import { parseOpenAir } from './openair';

const SAMPLE = [
  '* Sample file',
  'AC R',
  'AN Polygon Zone',
  'AY RESTRICTED',
  'AF 123.450',
  'AG Munich Info',
  'AL GND',
  'AH FL95',
  'DP 48:00:00 N 011:00:00 E',
  'DP 48:00:00 N 012:00:00 E',
  'DP 48:30:00 N 012:00:00 E',
  '',
  'AC D',
  'AN Arc Zone',
  'AL 1000ft AGL',
  'AH 3500 ft MSL',
  'V X=47:00:00 N 010:00:00 E',
  'DP 47:00:00 N 010:10:00 E',
  'DA 5, 90, 180',
  'V D=-',
  'DA 5, 180, 90',
  '',
  'AC C',
  'AN Between Zone',
  'AL 1500m',
  'AH 2000 m MSL',
  'V X=46:00:00 N 009:00:00 E',
  'DB 46:05:00 N 009:00:00 E, 46:00:00 N 009:07:00 E',
  'DP 45:50:00 N 009:00:00 E',
  '',
  'AC Q',
  'AN Circle',
  'AL SFC',
  'AH UNL',
  'V X=45:30.5 N 8:15.25 W',
  'DC 3',
  '',
  'AC P',
  'AN Broken',
  'AL GND',
  'AH FL 65',
  'DP 48:00:00 N xx E',
  'DP 48:00:00 N 012:00:00 E',
  'DP 48:30:00 N 012:00:00 E',
  '',
  'AC E',
  'AN Last',
  'AL 3500FT AMSL',
  'AH 1000ft SFC',
  'DP 40.5 N 10.5 E',
  'DP 40.5 N 11 E',
  'DP 41 S 11 W'
];

const run = (eol: string) => parseOpenAir(SAMPLE.join(eol));

describe('parseOpenAir', () => {
  const { features, errors } = run('\n');
  const by = (name: string) => features.find((f) => f.properties.name === name)!;

  it('keeps valid airspaces and reports the broken one with its line', () => {
    expect(features.map((f) => f.properties.name)).toEqual([
      'Polygon Zone',
      'Arc Zone',
      'Between Zone',
      'Circle',
      'Last'
    ]);
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(SAMPLE.indexOf('DP 48:00:00 N xx E') + 1);
    expect(errors[0].message).toContain('coordinate');
  });

  it('gives the same result with CRLF line endings', () => {
    expect(run('\r\n')).toEqual({ features, errors });
  });

  it('maps polygon fields and closes the ring', () => {
    const p = by('Polygon Zone').properties;
    expect(p).toMatchObject({
      icao_class: null,
      type: 'restricted',
      frequency: '123.450',
      station: 'Munich Info',
      lower_limit_value: 0,
      lower_limit_reference_datum: 'GND',
      upper_limit_value: 95,
      upper_limit_unit: 'FL',
      upper_limit_reference_datum: 'STD'
    });
    const ring = (by('Polygon Zone').geometry as GeoJSON.Polygon).coordinates[0];
    expect(ring).toEqual([
      [11, 48],
      [12, 48],
      [12, 48.5],
      [11, 48]
    ]);
  });

  it('parses limit forms', () => {
    expect(by('Arc Zone').properties).toMatchObject({
      icao_class: 'D',
      type: 'other',
      lower_limit_value: 1000,
      lower_limit_unit: 'FT',
      lower_limit_reference_datum: 'GND',
      upper_limit_value: 3500,
      upper_limit_reference_datum: 'MSL'
    });
    expect(by('Between Zone').properties).toMatchObject({
      lower_limit_value: 1500,
      lower_limit_unit: 'M',
      upper_limit_value: 2000,
      upper_limit_reference_datum: 'MSL'
    });
    expect(by('Circle').properties).toMatchObject({ type: 'danger', upper_limit_value: 999, upper_limit_unit: 'FL' });
    expect(by('Last').properties).toMatchObject({
      lower_limit_value: 3500,
      lower_limit_reference_datum: 'MSL',
      upper_limit_reference_datum: 'GND'
    });
  });

  it('draws DA arcs in both directions around the centre', () => {
    const ring = (by('Arc Zone').geometry as GeoJSON.Polygon).coordinates[0];
    const c = { lat: 47, lon: 10 };
    for (const [lon, lat] of ring.slice(1, -1)) expect(distance(c, { lat, lon })).toBeCloseTo(5 * 1852, -2);
    // 90 to 180 clockwise (east to south), then 180 back to 90 counter clockwise: same arc twice.
    expect(ring.length).toBeGreaterThan(40);
    expect(Math.min(...ring.map((p) => p[1]))).toBeLessThan(47 - 0.07);
  });

  it('draws DB arcs between the given points', () => {
    const ring = (by('Between Zone').geometry as GeoJSON.Polygon).coordinates[0];
    expect(ring[0]).toEqual([9, 46 + 5 / 60]);
    expect(ring[ring.length - 3]).toEqual([9 + 7 / 60, 46]);
  });

  it('draws circles with a NM radius and fractional minutes', () => {
    const ring = (by('Circle').geometry as GeoJSON.Polygon).coordinates[0];
    const c = { lat: 45 + 30.5 / 60, lon: -(8 + 15.25 / 60) };
    expect(ring).toHaveLength(181);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    for (const [lon, lat] of ring) expect(distance(c, { lat, lon })).toBeCloseTo(3 * 1852, -2);
  });

  it('reads decimal and southern/western coordinates', () => {
    const ring = (by('Last').geometry as GeoJSON.Polygon).coordinates[0];
    expect(ring[2]).toEqual([-11, -41]);
  });

  it('reports missing limits, few points and arcs without a centre', () => {
    const { features: f, errors: e } = parseOpenAir(
      [
        'AC A',
        'AN x',
        'DP 1 N 1 E',
        'DP 1 N 2 E',
        'DP 2 N 2 E',
        'AC A',
        'AL GND',
        'AH GND',
        'DP 1 N 1 E',
        'AC A',
        'AL GND',
        'AH GND',
        'DA 1, 0, 90'
      ].join('\n')
    );
    expect(f).toEqual([]);
    expect(e.map((x) => x.message)).toEqual(['missing AL or AH', 'fewer than 3 points', 'DA without V X=']);
  });

  it('rejects bad limits and out of range coordinates', () => {
    const { errors: e } = parseOpenAir(['AC A', 'AL up high', 'AH 95:00:00 N 1 E', 'DP 95:00:00 N 1 E'].join('\n'));
    expect(e.map((x) => x.line)).toEqual([2, 3, 4]);
  });
});
