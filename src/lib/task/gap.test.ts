import { describe, expect, it } from 'vitest';

import { DEFAULT_GAP, distanceValidity, launchValidity, parseGapParams, timeValidity, weights } from './gap';

describe('parseGapParams', () => {
  it('returns the defaults for anything that is not an object', () => {
    expect(parseGapParams(null)).toEqual(DEFAULT_GAP);
    expect(parseGapParams('x')).toEqual(DEFAULT_GAP);
  });

  it('keeps valid fields and replaces invalid ones', () => {
    const p = parseGapParams({
      nominalDistance: 40,
      minDistance: -1,
      nominalTime: NaN,
      leadingRatio: 30,
      useLeading: 1
    });
    expect(p).toEqual({ ...DEFAULT_GAP, nominalDistance: 40 });
  });

  it('rounds the pilots present to a whole number', () => {
    expect(parseGapParams({ pilotsPresent: 12.4 }).pilotsPresent).toBe(12);
  });
});

describe('launchValidity', () => {
  it('is 1 at the nominal launch and above', () => {
    expect(launchValidity(96, 100)).toBeCloseTo(1, 3);
    expect(launchValidity(100, 100)).toBe(1);
  });

  it('is about 0.1 when 20% of the pilots launch, as the edition says', () => {
    expect(launchValidity(20, 100)).toBeCloseTo(0.115, 2);
  });

  it('is 0 without pilots', () => {
    expect(launchValidity(0, 100)).toBe(0);
    expect(launchValidity(0, 0)).toBe(0);
  });
});

describe('distanceValidity', () => {
  it('is 1 when everybody flies the nominal distance', () => {
    expect(distanceValidity([70, 70, 70], 70, 70, 5)).toBe(1);
  });

  it('is 0 for a field that stays at the minimum distance, and without pilots', () => {
    expect(distanceValidity([5, 5], 5, 70, 5)).toBe(0);
    expect(distanceValidity([], 0, 70, 5)).toBe(0);
  });

  it('follows the formula for a short task', () => {
    // The area is (1.3 * 20 + 0) / 2 = 13, the sum over the minimum is 10 and two pilots fly.
    expect(distanceValidity([15, 5], 15, 25, 5)).toBeCloseTo(10 / 26, 10);
  });

  it('stays at 1 for a task longer than nominal when the field flies far', () => {
    expect(distanceValidity([100, 90, 100], 100, 70, 5)).toBe(1);
  });
});

describe('timeValidity', () => {
  it('is 1 at and above the nominal time', () => {
    expect(timeValidity(1.5, 1.5, 0, 70)).toBeCloseTo(1, 2);
    expect(timeValidity(3, 1.5, 0, 70)).toBeCloseTo(1, 2);
  });

  it('is 0 for a very short best time', () => {
    expect(timeValidity(0.05, 1.5, 0, 70)).toBe(0);
  });

  it('uses the best distance when nobody reached the end of the speed section', () => {
    expect(timeValidity(null, 1.5, 35, 70)).toBeCloseTo(timeValidity(0.75, 1.5, 0, 70), 10);
    expect(timeValidity(null, 1.5, 70, 70)).toBeCloseTo(1, 2);
  });

  it('never goes down when the best time goes up', () => {
    let last = -1;
    for (let t = 0; t <= 1.5; t += 0.05) {
      const v = timeValidity(t, 1.5, 0, 70);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
  });
});

describe('weights', () => {
  it('gives distance 0.9 and all the rest to leading when nobody is in goal', () => {
    const w = weights(0, 0.26, true);
    expect(w.distance).toBeCloseTo(0.9, 10);
    expect(w.leading).toBeCloseTo(0.1, 10);
    expect(w.time).toBeCloseTo(0, 10);
  });

  it('matches the paragliding chart of the edition at 100% in goal', () => {
    const w = weights(1, 0.26, true);
    expect(w.distance).toBeCloseTo(0.361, 3);
    expect(w.leading).toBeCloseTo(0.166, 3);
    expect(w.distance + w.leading + w.time).toBeCloseTo(1, 10);
  });

  it('turns leading off', () => {
    const w = weights(0.5, 0.26, false);
    expect(w.leading).toBe(0);
    expect(w.time).toBeCloseTo(1 - w.distance, 10);
  });
});
