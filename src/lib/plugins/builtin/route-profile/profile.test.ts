import { describe, expect, it } from 'vitest';

import type { Airspace, AirspaceLimit } from '#lib/plugins/api';

import {
  airspaceBoxes,
  bboxOf,
  boxesOf,
  checkLegs,
  edgeDistance,
  glideLine,
  joinLegs,
  maxLegal,
  nearestOnMap,
  sampleAtDistance,
  slice,
  unique
} from './profile';

const height = (l: AirspaceLimit, ground: number) => (l.ref === 'GND' ? ground + l.value : l.value);
const square = (name: string, lower: number, upper: number, w = 0.015, e = 0.045): Airspace => ({
  name,
  class: 'C',
  color: '#000',
  lower: { value: lower, ref: 'MSL' },
  upper: { value: upper, ref: 'MSL' },
  polygons: [
    [
      [
        [w, -1],
        [e, -1],
        [e, 1],
        [w, 1],
        [w, -1]
      ]
    ]
  ]
});

// Two legs along the equator, samples every 0.01 degrees (about 1113 m), ground 500 m.
const leg = (from: number) =>
  [0, 1, 2, 3].map((k) => ({ lat: 0, lon: from + k * 0.01, distance: k * 1113, height: 500 }));
const { samples, turns } = joinLegs([leg(0), leg(0.03)]);

describe('joinLegs', () => {
  it('joins legs without the repeated turnpoint and counts the distance on', () => {
    expect(samples).toHaveLength(7);
    expect(turns).toEqual([0, 3339, 6678]);
    expect(samples[4]).toMatchObject({ leg: 1, distance: 4452 });
  });
});

describe('airspace boxes and the legal ceiling', () => {
  const boxes = airspaceBoxes(samples, [square('TMA', 1500, 3000)], height);

  it('finds the stretch under the airspace', () => {
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toMatchObject({ from: 2, to: 4 });
    expect(boxes[0].floor).toEqual([1500, 1500, 1500]);
  });

  it('takes the lowest floor above the ground', () => {
    expect(maxLegal(samples, boxes)).toEqual([null, null, 1500, 1500, 1500, null, null]);
  });
});

describe('glide line and leg check', () => {
  it('sinks by distance over the ratio of each leg', () => {
    const line = glideLine(samples, 2000, [10, 5]);
    expect(line[3]).toBeCloseTo(2000 - 333.9, 1);
    expect(line[6]).toBeCloseTo(2000 - 333.9 - 667.8, 1);
  });

  it('flags legs through airspace, near it and low arrivals', () => {
    const line = glideLine(samples, 2000, [10, 5]);
    const checks = checkLegs(samples, line, 2, 150, [square('TMA', 1700, 3000, 0.034, 0.045)], height);
    expect(checks[0].status).toBe('ok');
    expect(checks[0].near).toEqual(['TMA']);
    expect(checks[1].arrival).toBeCloseTo(498, 0);
    expect(checks[1].status).toBe('ok');

    const through = checkLegs(samples, line, 2, 150, [square('TMA', 1000, 3000)], height);
    expect(through[0].through).toEqual(['TMA']);
    expect(through[0].status).toBe('low');

    const low = checkLegs(samples, glideLine(samples, 1000, [10, 5]), 2, 150, [], height);
    expect(low[1].status).toBe('low');
    expect(checkLegs(samples, glideLine(samples, 800, [1000, 1000]), 2, 150, [], height)[1].status).toBe('close');
  });
});

describe('walk legs', () => {
  it('draws no glide on a walk leg and relaunches from the ground after it', () => {
    const line = glideLine(samples, 2000, [10, 5], [true, false]);
    expect(line.slice(0, 4).every(Number.isNaN)).toBe(true);
    expect(line[4]).toBeCloseTo(500 - 222.6, 1);
  });

  it('does not check a walk leg', () => {
    const spaces = [square('TMA', 0, 3000, 0, 0.02)];
    const checks = checkLegs(samples, glideLine(samples, 600, [10, 10], [true, false]), 2, 150, spaces, height, [
      true,
      false
    ]);
    expect(checks[0]).toMatchObject({ status: 'walk', through: [], near: [] });
    expect(checks[1].status).toBe('low');
  });

  it('allows a launch below the margin while the glide climbs away from falling ground', () => {
    const slope = samples.map((s, i) => ({ ...s, height: i < 4 ? 1500 : 1500 - (i - 3) * 500 }));
    const walk = [true, false];
    const check = (ratio: number) =>
      checkLegs(slope, glideLine(slope, 0, [10, ratio], walk), 2, 150, [], height, walk)[1];
    expect(check(10).status).toBe('ok');
    // A glide into the ground right after the launch is low.
    expect(checkLegs(samples, glideLine(samples, 0, [10, 10], walk), 2, 150, [], height, walk)[1].status).toBe('low');
  });
});

describe('helpers', () => {
  it('measures the distance to an airspace edge', () => {
    expect(edgeDistance(square('A', 0, 1), { lat: 0, lon: 0.03 })).toBe(0);
    expect(edgeDistance(square('A', 0, 1), { lat: 0, lon: 0.01 })).toBeCloseTo(556, -1);
  });

  it('stacks the airspaces over a place by floor', () => {
    const s = slice({ lat: 0, lon: 0.03 }, 500, [square('B', 2000, 3000), square('A', 1000, 2000)], height);
    expect(s.map((x) => x.airspace.name)).toEqual(['A', 'B']);
  });

  it('pads the box', () => {
    expect(bboxOf([{ lat: 1, lon: 2 }], 0.1)).toEqual([1.9, 0.9, 2.1, 1.1]);
  });
});

describe('long routes', () => {
  it('splits a big box and drops the copies', () => {
    const boxes = boxesOf([0, 0, 6, 1]);
    expect(boxes).toHaveLength(3);
    expect(boxes[2]).toEqual([4, 0, 6, 1]);
    const a = square('A', 0, 1);
    expect(unique([a, structuredClone(a), square('B', 0, 1)]).map((x) => x.name)).toEqual(['A', 'B']);
  });

  it('finds the sample at a distance and the one under the pointer on the map', () => {
    const samples = [0, 100, 200, 300].map((d, i) => ({
      lat: 46,
      lon: 8 + i * 0.01,
      height: 500,
      distance: d,
      leg: 0
    }));
    expect(sampleAtDistance(samples, 0)).toBe(0);
    expect(sampleAtDistance(samples, 190)).toBe(2);
    expect(sampleAtDistance(samples, 1000)).toBe(3);
    expect(sampleAtDistance([], 10)).toBeNull();

    // One pixel per 0.001 degree of longitude.
    const project = (p: { lat: number; lon: number }) => ({ x: (p.lon - 8) * 1000, y: 0 });
    expect(nearestOnMap(samples, project, { x: 21, y: 3 }, 12)).toBe(2);
    expect(nearestOnMap(samples, project, { x: 21, y: 40 }, 12)).toBeNull();
    // Zoomed in the samples are far apart, a point on the line between them still counts.
    const zoomed = (s: { lat: number; lon: number }) => ({ x: project(s).x * 100, y: project(s).y * 100 });
    const b = zoomed(samples[2]);
    const a = zoomed(samples[1]);
    const near = { x: a.x + (b.x - a.x) * 0.7, y: a.y + (b.y - a.y) * 0.7 + 3 };
    expect(nearestOnMap(samples, zoomed, near, 12)).toBe(2);
    expect(nearestOnMap(samples, () => null, { x: 0, y: 0 }, 12)).toBeNull();
  });
});
