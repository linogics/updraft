import { describe, expect, it } from 'vitest';

import type { Fix } from './model';
import { cutTrack, detectTakeoffLanding, mergeTracks, removeSpikes } from './trackEdit';

const rep = (v: boolean, n: number) => Array<boolean>(n).fill(v);

// 1 s steps, 10 m/s north when moving, standing otherwise.
const track = (moves: boolean[]): Fix[] => {
  let lat = 47;
  return moves.map((m, i) => {
    if (i && m) lat += 10 / 111_195;
    return { t: i * 1000, lat, lon: 8, alt: 1000 };
  });
};

describe('removeSpikes', () => {
  it('drops a position jump and counts it', () => {
    const f = track([true, true, true, true]);
    f[2] = { ...f[2], lat: f[2].lat + 1 };
    const r = removeSpikes(f);
    expect(r.removed).toBe(1);
    expect(r.fixes).toHaveLength(3);
  });
  it('drops an altitude jump', () => {
    const f = track([true, true, true]);
    f[1] = { ...f[1], alt: 5000 };
    expect(removeSpikes(f).removed).toBe(1);
  });
  it('keeps a clean track', () => {
    expect(removeSpikes(track([true, true, true])).removed).toBe(0);
  });
});

describe('detectTakeoffLanding', () => {
  it('finds the moving part', () => {
    const f = track([...rep(false, 40), ...rep(true, 100), ...rep(false, 40)]);
    const { start, end } = detectTakeoffLanding(f);
    expect(start).toBeGreaterThanOrEqual(38);
    expect(start).toBeLessThanOrEqual(41);
    expect(end).toBeGreaterThanOrEqual(138);
    expect(end).toBeLessThanOrEqual(140);
  });
  it('falls back to the whole track', () => {
    expect(detectTakeoffLanding(track(rep(false, 50)))).toEqual({ start: 0, end: 49 });
  });
});

describe('cutTrack', () => {
  const f = track(rep(true, 10));
  it('trims', () => {
    expect(cutTrack(f, 2, 7, [])).toEqual([f.slice(2, 8)]);
  });
  it('splits and shares the split fix', () => {
    const parts = cutTrack(f, 1, 8, [5, 3]);
    expect(parts.map((p) => [p[0].t / 1000, p[p.length - 1].t / 1000])).toEqual([
      [1, 3],
      [3, 5],
      [5, 8]
    ]);
  });
  it('ignores splits outside the range', () => {
    expect(cutTrack(f, 2, 7, [0, 2, 7, 9])).toHaveLength(1);
  });
});

describe('mergeTracks', () => {
  const at = (...ts: number[]): Fix[] => ts.map((t) => ({ t: t * 1000, lat: 47, lon: 8, alt: 1000 }));

  it('sorts tracks by time and reports the gap', () => {
    const r = mergeTracks([at(100, 101), at(0, 1)]);
    expect(r.fixes.map((f) => f.t / 1000)).toEqual([0, 1, 100, 101]);
    expect(r.overlap).toBe(false);
    expect(r.maxGapMs).toBe(99_000);
  });
  it('keeps the earlier track in an overlap', () => {
    const early = at(0, 10, 20).map((f) => ({ ...f, alt: 1 }));
    const late = at(15, 25, 30).map((f) => ({ ...f, alt: 2 }));
    const r = mergeTracks([late, early]);
    expect(r.overlap).toBe(true);
    expect(r.fixes.map((f) => [f.t / 1000, f.alt])).toEqual([
      [0, 1],
      [10, 1],
      [20, 1],
      [25, 2],
      [30, 2]
    ]);
  });
  it('handles a single track and no tracks', () => {
    expect(mergeTracks([at(0, 1)])).toMatchObject({ overlap: false, maxGapMs: 0 });
    expect(mergeTracks([]).fixes).toEqual([]);
  });
});
