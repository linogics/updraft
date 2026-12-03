import { describe, expect, it } from 'vitest';

import type { Fix } from './model.ts';
import { detectTakeoffLanding } from './takeoffLanding.ts';

const rep = (v: boolean, n: number) => Array<boolean>(n).fill(v);

// 1 s steps, 10 m/s north when moving, standing otherwise.
const track = (moves: boolean[]): Fix[] => {
  let lat = 47;
  return moves.map((m, i) => {
    if (i && m) lat += 10 / 111_195;
    return { t: i * 1000, lat, lon: 8, alt: 1000 };
  });
};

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
