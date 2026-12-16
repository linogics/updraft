import { describe, expect, it } from 'vitest';

import { type DecalLayer, DEFAULT_DESIGN, parseDesign } from './design';
import { dragLayer, handlePoints, hitLayer, rotateLayer, scaleLayer, spotPoint } from './handles';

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

describe('scaleLayer', () => {
  it('scales by the change of the distance from the middle', () => {
    expect(scaleLayer(layer, off(50, 50), off(75, 75))).toBe(1.5);
  });

  it('keeps the limits of the design format', () => {
    expect(scaleLayer(layer, off(50, 50), off(900, 900))).toBe(2);
    expect(scaleLayer(layer, off(50, 50), off(0, 0))).toBe(0.05);
    expect(scaleLayer(layer, off(0, 0), off(10, 10))).toBe(1);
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
  it('sits the scale handle on a corner and the rotate handle above, turned with the layer', () => {
    const [x, y] = spotPoint(layer);
    expect(handlePoints(layer, HALF)).toEqual({ scale: [x + 50, y + 50], rotate: [x, y - 80] });
    const turned = handlePoints({ ...layer, rotation: 90 }, HALF);
    expect(turned.rotate[0]).toBeCloseTo(x + 80, 6);
    expect(turned.rotate[1]).toBeCloseTo(y, 6);
  });
});
