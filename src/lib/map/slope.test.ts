import { describe, expect, it } from 'vitest';

import { slopeOf } from './slope';

describe('slopeOf', () => {
  it('faces east when the ground falls to the east', () => {
    // 100 m drop over 100 m: 45 degrees.
    const g = slopeOf(1000, 1000, 950, 1050);
    expect(g.slope).toBeCloseTo(45, 5);
    expect(g.aspect).toBeCloseTo(90, 5);
  });

  it('faces north when the ground falls to the north', () => {
    expect(slopeOf(990, 1010, 1000, 1000).aspect).toBeCloseTo(0, 5);
  });

  it('is flat for level ground', () => {
    expect(slopeOf(1000, 1000, 1000, 1000).slope).toBe(0);
  });
});
