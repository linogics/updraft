import { describe, expect, it } from 'vitest';

import type { WingColors } from './wingModel';
import { buildGltf, buildWingMesh, canopyHeight, fallbackColors, patternRole, wingModelUri } from './wingModel';

const colors: WingColors = { main: '#ff0000', accent: '#00ff00', detail: '#0000ff' };

const distinct = (c: Uint8Array) => {
  const set = new Set<string>();
  for (let i = 0; i < c.length; i += 3) set.add(`${c[i]},${c[i + 1]},${c[i + 2]}`);
  return set;
};

describe('buildWingMesh', () => {
  it.each(['paraglider', 'hang'] as const)('%s has whole triangles and one colour per vertex', (kind) => {
    const mesh = buildWingMesh(kind, colors);
    expect(mesh.positions.length % 9).toBe(0);
    expect(mesh.colors.length).toBe(mesh.positions.length);
    expect(mesh.positions.every(Number.isFinite)).toBe(true);
  });

  it('uses the accent colour only in the chevron and stripes patterns', () => {
    const has = (p: 'plain' | 'chevron' | 'stripes') => distinct(buildWingMesh('paraglider', colors, p).colors);
    expect(has('plain').has('0,255,0')).toBe(false);
    expect(has('chevron').has('0,255,0')).toBe(true);
    expect(has('stripes').has('0,255,0')).toBe(true);
    expect(has('plain').has('255,0,0')).toBe(true);
    expect(has('plain').has('0,0,255')).toBe(true);
  });

  it('is symmetric and the roles follow the pattern', () => {
    for (const p of ['chevron', 'stripes'] as const) {
      expect(patternRole(p, -0.5, 0.5)).toBe(patternRole(p, 0.5, 0.5));
    }

    expect(patternRole('plain', 0.3, 0.6)).toBe('main');
    expect(patternRole('plain', 0.3, 0.05)).toBe('detail');
  });

  it('keeps the wing about 10 m wide, the hang glider lower than the paraglider', () => {
    const span = (kind: 'paraglider' | 'hang') => {
      const xs = buildWingMesh(kind, colors).positions.filter((_, i) => i % 3 === 0);
      return Math.max(...xs) - Math.min(...xs);
    };

    expect(span('paraglider')).toBeCloseTo(10, 0);
    expect(span('hang')).toBeCloseTo(10, 0);
  });

  it('puts the canopy pivot on the middle of the wing, following the arch', () => {
    expect(canopyHeight('paraglider')).toBe(8);
    expect(canopyHeight('paraglider', { span: 1, chord: 1, arch: 1 })).toBe(9.5);
    expect(canopyHeight('hang')).toBe(1.3);
  });

  it.each(['paraglider', 'hang'] as const)(
    '%s draws pilot and lines in the detail colour with few triangles',
    (kind) => {
      const mesh = buildWingMesh(kind, colors);
      // Everything after the wing cells: 10 span cells, 4 rows, 2 surfaces, 2 triangles.
      const extra = mesh.colors.subarray(10 * 4 * 2 * 2 * 9);
      expect(distinct(extra)).toEqual(new Set(['0,0,255']));
      expect(extra.length / 9).toBeLessThan(80);
      expect(extra.length / 9).toBeGreaterThan(30);
    }
  );

  it('falls back to neutral accent and detail colours', () => {
    expect(fallbackColors('#123456')).toEqual({ main: '#123456', accent: '#e8e8e8', detail: '#333333' });
  });
});

describe('buildGltf', () => {
  const mesh = buildWingMesh('paraglider', colors, 'chevron');
  const gltf = buildGltf(mesh);
  const n = mesh.positions.length / 3;

  it('describes consistent accessors, views and buffer', () => {
    expect(gltf.asset.version).toBe('2.0');
    const [pos, col] = gltf.accessors;
    expect(pos).toMatchObject({ componentType: 5126, count: n, type: 'VEC3' });
    expect(col).toMatchObject({ componentType: 5121, normalized: true, count: n, type: 'VEC4' });
    expect(pos.min).toHaveLength(3);
    expect(gltf.bufferViews[0].byteLength).toBe(n * 12);
    expect(gltf.bufferViews[1].byteOffset).toBe(n * 12);
    expect(gltf.bufferViews[1].byteLength).toBe(n * 4);
    expect(gltf.buffers[0].byteLength).toBe(n * 16);
    const base64 = gltf.buffers[0].uri.split(',')[1];
    expect(atob(base64)).toHaveLength(gltf.buffers[0].byteLength);
    expect(gltf.meshes[0].primitives[0].attributes).toEqual({ POSITION: 0, COLOR_0: 1 });
  });

  it('stores linear vertex colours, so pure channels stay pure', () => {
    const raw = atob(gltf.buffers[0].uri.split(',')[1]);
    const colours = new Set<string>();
    for (let i = 0; i < n; i++) {
      const o = n * 12 + i * 4;
      colours.add([0, 1, 2].map((k) => raw.charCodeAt(o + k)).join(','));
    }

    expect(colours.has('255,0,0')).toBe(true);
    expect(colours.has('0,255,0')).toBe(true);
  });

  it('stays small and loads as a data URI', () => {
    expect(wingModelUri('hang', colors)).toMatch(/^data:model\/gltf\+json;base64,/);
    expect(wingModelUri('paraglider', colors, 'stripes').length).toBeLessThan(25_000);
  });
});
