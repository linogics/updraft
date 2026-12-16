import * as Cesium from 'cesium';
import { describe, expect, it } from 'vitest';

import { wingMatrix } from './wingLayer';

const at = Cesium.Cartesian3.fromDegrees(8, 46, 1000);
/** A point of the model frame, x forward, y left, z up, in the world. */
const world = (m: Cesium.Matrix4, x: number, y: number, z: number) =>
  Cesium.Matrix4.multiplyByPoint(m, new Cesium.Cartesian3(x, y, z), new Cesium.Cartesian3());
const matrix = (bank: number, pitch = 0, scale = 1) =>
  wingMatrix(at, { heading: 90, bank, pitch }, 8, scale, new Cesium.Matrix4());

describe('wingMatrix', () => {
  it.each([1, 20])('banks about the canopy at scale %i, so the pilot swings and the canopy stays', (scale) => {
    // Cesium applies model.scale after the matrix, so points are given scaled.
    const level = matrix(0, 0, scale);
    const banked = matrix(40, 0, scale);
    const canopy = (m: Cesium.Matrix4) => world(m, 0, 0, 8 * scale);
    expect(Cesium.Cartesian3.distance(canopy(level), canopy(banked))).toBeLessThan(1e-6);
    expect(Cesium.Cartesian3.distance(world(banked, 0, 0, 0), at)).toBeCloseTo(
      2 * 8 * scale * Math.sin((20 * Math.PI) / 180),
      4
    );
  });

  it('keeps the pilot on the track when level, and pitches the nose up for a positive pitch', () => {
    const m = matrix(0, 20);
    expect(Cesium.Cartesian3.distance(world(m, 0, 0, 0), at)).toBeLessThan(1e-6);
    expect(Cesium.Cartographic.fromCartesian(world(m, 10, 0, 0)).height).toBeGreaterThan(1003);
  });
});
