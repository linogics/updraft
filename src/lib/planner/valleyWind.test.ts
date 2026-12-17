import { describe, expect, it } from 'vitest';

import { breezeArrow, breezeStep, ridgeFactor, solarHour, sunHours, valleyBreeze } from './valleyWind';

const seg = {
  depth: 900,
  sunShare: Array.from({ length: 12 }, () => 0.6),
  rise: -200,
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
  it('points up valley toward the start of the line and down valley toward its end', () => {
    const [shaft] = breezeArrow(seg, { regime: 'up', speed: 3 })!;
    expect(shaft[1].lat).toBeLessThan(shaft[0].lat);
    const [back] = breezeArrow(seg, { regime: 'down', speed: 1 })!;
    expect(back[1].lat).toBeGreaterThan(back[0].lat);
  });

  it('draws nothing when calm', () => {
    expect(breezeArrow(seg, { regime: 'calm', speed: 0 })).toBeNull();
  });

  it('steps the speed', () => {
    expect([0, 1.5, 2, 4, 9].map(breezeStep)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('sun at the poles', () => {
  it('has a day of 24 hours in polar summer and none in polar winter', () => {
    const summer = sunHours(80, 6);
    expect(summer.set - summer.rise).toBeCloseTo(24);
    const winter = sunHours(80, 12);
    expect(winter.set - winter.rise).toBeCloseTo(0);
  });
});

describe('arrow direction on an east-west line', () => {
  const eastWest = {
    points: [
      { lat: 46, lon: 8 },
      { lat: 46, lon: 8.1 },
      { lat: 46, lon: 8.2 }
    ]
  };

  it('goes west by day and east by night when the line runs down valley toward the east', () => {
    const [day] = breezeArrow(eastWest, { regime: 'up', speed: 2 })!;
    expect(day[1].lon).toBeLessThan(day[0].lon);
    const [night] = breezeArrow(eastWest, { regime: 'down', speed: 1 })!;
    expect(night[1].lon).toBeGreaterThan(night[0].lon);
  });
});

describe('solar hour', () => {
  it('takes summer time off the clock', () => {
    // Zurich in July is UTC+2 at 8.5 degrees east.
    expect(solarHour(14, 7200, 8.5)).toBeCloseTo(12.567, 2);
    // The same place in January is UTC+1.
    expect(solarHour(14, 3600, 8.5)).toBeCloseTo(13.567, 2);
  });

  it('is far behind the clock in the west of Spain', () => {
    // A Coruña in July is UTC+2 at 8.4 degrees west.
    expect(solarHour(14, 7200, -8.4)).toBeCloseTo(11.44, 2);
  });

  it('stays within 0 up to 24', () => {
    expect(solarHour(0.5, 7200, 0)).toBeCloseTo(22.5);
    expect(solarHour(23.5, -3600, 15)).toBeCloseTo(1.5);
  });
});
