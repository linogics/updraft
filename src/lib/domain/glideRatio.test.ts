import type { Fix } from '@linogics/updraft-analysis/domain/model';
import { describe, expect, it } from 'vitest';

import { glideRatioSeries } from './glideRatio';

// One fix per second heading north, 0.001 deg lat is about 111.2 m.
const M_PER_DEG = 111_195;
function track(n: number, speed: number, sink: number): Fix[] {
  return Array.from({ length: n }, (_, i) => ({
    t: i * 1000,
    lat: (i * speed) / M_PER_DEG,
    lon: 0,
    alt: 2000 - i * sink
  }));
}

describe('glideRatioSeries', () => {
  it('is distance over height lost in straight glide', () => {
    const fixes = track(60, 10, 1);
    const g = glideRatioSeries(fixes, [{ kind: 'gliding', start: 0, end: 59 }]);
    expect(g[30]).toBeCloseTo(10, 1);
    // The window is cut at the phase border but still long enough.
    expect(g[0]).toBeCloseTo(10, 1);
  });

  it('gives NaN in thermalling phases', () => {
    const fixes = track(60, 10, 1);
    const g = glideRatioSeries(fixes, [
      { kind: 'gliding', start: 0, end: 29 },
      { kind: 'thermalling', start: 30, end: 59 }
    ]);
    expect(Number.isNaN(g[45])).toBe(true);
    expect(Number.isNaN(g[29])).toBe(false);
  });

  it('counts straight parts of a searching phase', () => {
    const fixes = track(60, 10, 1);
    const g = glideRatioSeries(fixes, [{ kind: 'searching', start: 0, end: 59 }]);
    expect(g[30]).toBeCloseTo(10, 1);
  });

  it('gives NaN where a searching phase turns', () => {
    // Zigzag: 5 s east, 5 s west, so the window covers little ground for its path.
    const fixes = Array.from({ length: 60 }, (_, i) => ({
      t: i * 1000,
      lat: 0,
      lon: (Math.floor(i / 5) % 2 ? 5 - (i % 5) : i % 5) * (10 / M_PER_DEG),
      alt: 2000 - i
    }));
    const g = glideRatioSeries(fixes, [{ kind: 'searching', start: 0, end: 59 }]);
    expect(g.every(Number.isNaN)).toBe(true);
  });

  it('does not mix fixes of a neighbouring phase into the window', () => {
    const fixes = track(60, 10, 1);
    for (let i = 30; i < 60; i++) fixes[i].alt = fixes[29].alt + (i - 29) * 5;
    const g = glideRatioSeries(fixes, [
      { kind: 'gliding', start: 0, end: 29 },
      { kind: 'thermalling', start: 30, end: 59 }
    ]);
    expect(g[29]).toBeCloseTo(10, 1);
  });

  it('gives NaN when no height is lost', () => {
    const fixes = track(60, 10, -1);
    const g = glideRatioSeries(fixes, [{ kind: 'gliding', start: 0, end: 59 }]);
    expect(g.every(Number.isNaN)).toBe(true);
  });

  it('gives NaN for a phase much shorter than the window', () => {
    const fixes = track(60, 10, 1);
    const g = glideRatioSeries(fixes, [{ kind: 'gliding', start: 0, end: 3 }]);
    expect(g.every(Number.isNaN)).toBe(true);
  });

  it('gives NaN where a searching phase does not move', () => {
    const fixes = track(60, 0, 1);
    const g = glideRatioSeries(fixes, [{ kind: 'searching', start: 0, end: 59 }]);
    expect(g.every(Number.isNaN)).toBe(true);
  });
});
