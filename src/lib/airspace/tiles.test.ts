import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { type AirspaceFeature, decodeTile, mergePieces } from './tiles';

describe('decodeTile', () => {
  it('decodes airspace polygons of the sample tile (z8/133/90) to lon/lat', () => {
    const buf = readFileSync(new URL('./fixtures/sample.pbf', import.meta.url));
    const features = decodeTile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), 133, 90, 8);
    expect(features.length).toBeGreaterThan(0);
    for (const f of features) {
      expect(['Polygon', 'MultiPolygon']).toContain(f.geometry.type);
      expect(typeof f.properties.source_id).toBe('string');
      const [lon, lat] = (f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0])[0];
      expect(lon).toBeGreaterThan(5);
      expect(lon).toBeLessThan(11);
      expect(lat).toBeGreaterThan(45);
      expect(lat).toBeLessThan(48.5);
    }
  });
});

describe('mergePieces', () => {
  const piece = (id: string, x0: number, x1: number): AirspaceFeature => ({
    type: 'Feature',
    properties: { source_id: id, name: id } as AirspaceFeature['properties'],
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [x0, 46],
          [x1, 46],
          [x1, 47],
          [x0, 47],
          [x0, 46]
        ]
      ]
    }
  });

  it('unions pieces sharing a source_id across a tile edge into one polygon', () => {
    const out = mergePieces([piece('a', 8, 9), piece('a', 9, 10), piece('b', 8, 9)]);
    expect(out).toHaveLength(2);
    const a = out[0];
    expect(a.geometry.type).toBe('MultiPolygon');
    const polys = a.geometry.coordinates as number[][][][];
    expect(polys).toHaveLength(1);
    const xs = polys[0][0].map((p) => p[0]);
    expect(Math.min(...xs)).toBe(8);
    expect(Math.max(...xs)).toBe(10);
    expect(xs).not.toContain(9);
    expect(a.properties.name).toBe('a');
  });

  it('keeps disjoint pieces as separate polygons of one feature', () => {
    const [a] = mergePieces([piece('a', 8, 9), piece('a', 10, 11)]);
    expect(a.geometry.coordinates).toHaveLength(2);
  });
});
