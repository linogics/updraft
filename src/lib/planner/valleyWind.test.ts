import { describe, expect, it } from 'vitest';

import { breezeArrow, breezeStep, ridgeFactor, sunHours, upToEnd, valleyBreeze } from './valleyWind';

const seg = {
  depth: 900,
  sunShare: Array.from({ length: 12 }, () => 0.6),
  rise: 200,
  points: [
    { lat: 46, lon: 8 },
    { lat: 46.01, lon: 8 },
    { lat: 46.02, lon: 8 }
  ]
};

describe('sun hours', () => {
  it('has long summer days and short winter days', () => {
    const jun = sunHours(46, 6);
    const dec = sunHours(46, 12);
    expect(jun.set - jun.rise).toBeGreaterThan(15);
    expect(dec.set - dec.rise).toBeLessThan(9);
    expect(jun.rise + jun.set).toBeCloseTo(24);
  });
});

describe('valley breeze', () => {
  it('moves up valley in the afternoon and down valley at night', () => {
    expect(valleyBreeze(seg, 7, 14, 0)).toMatchObject({ regime: 'up' });
    expect(valleyBreeze(seg, 7, 14, 0).speed).toBeGreaterThan(2);
    expect(valleyBreeze(seg, 7, 1, 0)).toMatchObject({ regime: 'down' });
  });

  it('waits for the sun to break the cold pool', () => {
    const rise = sunHours(46, 7).rise;
    expect(valleyBreeze(seg, 7, rise + 0.3, 0).regime).not.toBe('up');
    expect(valleyBreeze(seg, 7, rise + 4, 0).regime).toBe('up');
  });

  it('starts later in a deep shaded valley', () => {
    const shaded = { ...seg, depth: 1400, sunShare: Array.from({ length: 12 }, () => 0.1) };
    const hour = sunHours(46, 7).rise + 2.2;
    expect(valleyBreeze(seg, 7, hour, 0).regime).toBe('up');
    expect(valleyBreeze(shaded, 7, hour, 0).regime).not.toBe('up');
  });

  it('is calm in the evening change', () => {
    expect(valleyBreeze(seg, 7, sunHours(46, 7).set + 0.2, 0)).toEqual({ regime: 'calm', speed: 0 });
  });

  it('fades with a strong ridge wind', () => {
    expect(ridgeFactor(3)).toBe(1);
    expect(ridgeFactor(8)).toBeCloseTo(0.5);
    expect(ridgeFactor(15)).toBe(0);
    expect(valleyBreeze(seg, 7, 14, 15)).toEqual({ regime: 'calm', speed: 0 });
  });
});

describe('arrow and colors', () => {
  it('points up valley toward the end when the segment rises', () => {
    expect(upToEnd(seg)).toBe(true);
    const [shaft] = breezeArrow(seg, { regime: 'up', speed: 3 })!;
    expect(shaft[1].lat).toBeGreaterThan(shaft[0].lat);
    const [back] = breezeArrow(seg, { regime: 'down', speed: 1 })!;
    expect(back[1].lat).toBeLessThan(back[0].lat);
    const [flipped] = breezeArrow({ ...seg, rise: -5 }, { regime: 'up', speed: 3 })!;
    expect(flipped[1].lat).toBeLessThan(flipped[0].lat);
  });

  it('draws nothing when calm', () => {
    expect(breezeArrow(seg, { regime: 'calm', speed: 0 })).toBeNull();
  });

  it('steps the speed', () => {
    expect([0, 1.5, 2, 4, 9].map(breezeStep)).toEqual([0, 1, 2, 3, 4]);
  });
});
