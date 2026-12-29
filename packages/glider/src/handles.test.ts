import { describe, expect, it } from 'vitest';

import { type DecalLayer, DEFAULT_DESIGN, parseDesign } from './design';
import { dragLayer, handlePoints, hitLayer, resizeLayer, rotateLayer, spotPoint } from './handles';

const layer: DecalLayer = {
  type: 'decal',
  id: 'star',
  surface: 'top',
  u: 0.25,
  v: 0.5,
  scale: 1,
  rotation: 0,
  color: '#ffffff',
  mirror: false
};
const HALF = { w: 50, h: 50 };

/** The spot at a pixel offset from the middle of the layer. */
const off = (dx: number, dy: number, mirrored = false) => ({
  surface: 'top' as const,
  u: (mirrored ? 1 - layer.u : layer.u) + dx / 512,
  v: layer.v + dy / (512 * 0.9)
});

const valid = (patch: object) => parseDesign({ ...DEFAULT_DESIGN, layers: [{ ...layer, ...patch }] }) !== null;

describe('hitLayer', () => {
  it('hits inside the scaled and rotated box, on the same surface only', () => {
    expect(hitLayer(layer, off(45, 0), HALF)).toBe('layer');
    expect(hitLayer(layer, off(60, 0), HALF)).toBeNull();
    expect(hitLayer({ ...layer, scale: 2 }, off(60, 0), HALF)).toBe('layer');
    expect(hitLayer({ ...layer, scaleY: 2 }, off(0, 60), HALF)).toBe('layer');
    expect(hitLayer({ ...layer, scaleY: 2 }, off(60, 0), HALF)).toBeNull();
    expect(hitLayer({ ...layer, rotation: 45 }, off(60, 0), HALF)).toBe('layer');
    expect(hitLayer(layer, { ...off(0, 0), surface: 'bottom' }, HALF)).toBeNull();
  });

  it('hits the mirrored copy of a mirrored layer', () => {
    expect(hitLayer(layer, off(0, 0, true), HALF)).toBeNull();
    expect(hitLayer({ ...layer, mirror: true }, off(0, 0, true), HALF)).toBe('mirror');
  });
});

describe('dragLayer', () => {
  it('moves by the pointer delta, so the grab point stays under the pointer', () => {
    expect(dragLayer(layer, off(20, 0), off(71.2, 46.08))).toEqual({ surface: 'top', u: 0.35, v: 0.6 });
  });

  it('runs the other way when the mirrored copy is dragged', () => {
    expect(dragLayer(layer, off(0, 0, true), off(51.2, 0, true), true).u).toBe(0.15);
  });

  it('stays on the wing and follows the pointer to the other surface', () => {
    const out = dragLayer(layer, off(0, 0), { surface: 'bottom', u: -1, v: 2 });
    expect(out).toEqual({ surface: 'bottom', u: 0, v: 1 });
    expect(valid(out)).toBe(true);
  });
});

describe('resizeLayer', () => {
  const resize = (l: DecalLayer, corner: 0 | 1 | 2 | 3, dx: number, dy: number, keep = false) =>
    resizeLayer(l, HALF, corner, off(0, 0), off(dx, dy), keep);

  it('stretches freely and leaves the opposite corner in place', () => {
    for (const rotation of [0, 30, -120]) {
      for (const corner of [0, 1, 2, 3] as const) {
        const start = { ...layer, rotation };
        const out = { ...start, ...resize(start, corner, 14, -9) };
        const [was, is] = [handlePoints(start, HALF).corners, handlePoints(out, HALF).corners];
        const stays = (corner + 2) % 4;
        for (const n of [0, 1]) {
          expect(Math.abs(is[stays][n] - was[stays][n])).toBeLessThan(0.2);
          expect(Math.abs(is[corner][n] - was[corner][n] - [14, -9][n])).toBeLessThan(0.2);
        }
      }
    }
  });

  it('keeps the aspect ratio on demand', () => {
    const out = resize({ ...layer, scale: 1, scaleY: 0.5 }, 2, 40, 0, true);
    expect(out.scale).toBeGreaterThan(1);
    expect(out.scale / out.scaleY).toBeCloseTo(2, 2);
  });

  it('keeps the limits of the design format, also past the opposite corner', () => {
    for (const keep of [false, true]) {
      for (const d of [-9000, 9000]) {
        const out = resize({ ...layer, scaleY: 0.5 }, 2, d, d, keep);
        expect(valid(out)).toBe(true);
      }
    }

    expect(resize(layer, 2, -9000, 0)).toMatchObject({ scale: 0.02, scaleY: 1 });
  });
});

describe('rotateLayer', () => {
  it('turns with the pointer around the middle, within -180 to 180', () => {
    expect(rotateLayer(layer, off(0, -50), off(50, 0))).toBe(90);
    expect(rotateLayer({ ...layer, rotation: 170 }, off(0, -50), off(50, 0))).toBe(-100);
  });

  it('turns the stored angle the other way for the mirrored copy', () => {
    expect(rotateLayer(layer, off(0, -50, true), off(50, 0, true), true)).toBe(-90);
  });
});

describe('handlePoints', () => {
  it('sits on the corners of the stretched box and above it, turned with the layer', () => {
    const [x, y] = spotPoint(layer);
    const { corners, top } = handlePoints({ ...layer, scaleY: 0.5 }, HALF);
    expect(corners).toEqual([
      [x - 50, y - 25],
      [x + 50, y - 25],
      [x + 50, y + 25],
      [x - 50, y + 25]
    ]);
    expect(top).toEqual([x, y - 25]);
    const turned = handlePoints({ ...layer, rotation: 90 }, HALF);
    expect(turned.top[0]).toBeCloseTo(x + 50, 6);
    expect(turned.top[1]).toBeCloseTo(y, 6);
  });
});
