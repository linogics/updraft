import { describe, expect, it } from 'vitest';

import { profile } from './profile';
import { monthFlight } from './testData';

describe('profile', () => {
  it('is empty without flights', () => {
    const p = profile([]);
    expect(p.circles).toBe(0);
    expect(p.bank).toBeNull();
    expect(p.leftShare).toBeNull();
    expect(p.enough).toBe(false);
  });

  it('adds the flights up', () => {
    const a = monthFlight('2026-05-01', {
      circles: 10,
      bank: { sum: 250, n: 10 },
      radius: { sum: 300, n: 10 },
      centring: { sum: 2, n: 8 },
      leftS: 150,
      rightS: 50,
      circleS: 200,
      climbM: 200,
      bands: [
        { n: 0, s: 0, climbM: 0 },
        { n: 10, s: 200, climbM: 200 },
        { n: 0, s: 0, climbM: 0 },
        { n: 0, s: 0, climbM: 0 }
      ]
    });
    const p = profile([a, a]);
    expect(p.circles).toBe(20);
    expect(p.enough).toBe(true);
    expect(p.bank).toBe(25);
    expect(p.radius).toBe(30);
    expect(p.centring).toBe(0.25);
    expect(p.leftShare).toBe(0.75);
    expect(p.climb).toBe(1);
    expect(p.bands.map((b) => b.climb)).toEqual([null, 1, null, null]);
  });
});
