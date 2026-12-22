import { MAX_ROUTE_POINTS } from '@linogics/updraft-analysis/task/model';
import { DEFAULT_TASK } from '@linogics/updraft-analysis/task/model';
import { describe, expect, it } from 'vitest';

import { decodeRoute, decodeTask, decodeWalk, densify, encodeRoute, encodeTask, encodeWalk } from './route';

describe('route codec', () => {
  it('round trips with 5 decimals', () => {
    const pts = [
      { lat: 46.12345, lon: 7.12345 },
      { lat: -33.5, lon: -70.25 }
    ];
    expect(encodeRoute(pts)).toBe('46.12345,7.12345~-33.50000,-70.25000');
    expect(decodeRoute(encodeRoute(pts))).toEqual(pts);
  });
  it('ignores invalid input', () => {
    expect(decodeRoute(null)).toEqual([]);
    expect(decodeRoute('')).toEqual([]);
    expect(decodeRoute('a,b~91,0~0,181~1,2,x~1,2,3,bad~1,2,3,,,x~,5~46.2,7.3')).toEqual([{ lat: 46.2, lon: 7.3 }]);
  });
  it('round trips task fields and keeps defaults out of the link', () => {
    const pts = [
      { lat: 46.1, lon: 7.2, name: 'A, ~b', type: 'takeoff' as const, radius: 1000 },
      { lat: 46.2, lon: 7.3, radius: 400 },
      { lat: 46.3, lon: 7.4, name: 'Goal' }
    ];
    expect(encodeRoute(pts)).toBe('46.10000,7.20000,1000,takeoff,A%2C%20%7Eb~46.20000,7.30000~46.30000,7.40000,,,Goal');
    expect(decodeRoute(encodeRoute(pts))).toEqual([pts[0], { lat: 46.2, lon: 7.3 }, pts[2]]);
  });
  it('skips points with bad task fields', () => {
    expect(decodeRoute('1,2,0~1,2,5,goal~1,2,5,sss,%E0%A4%A')).toEqual([]);
  });
  it('caps the point count', () => {
    const raw = Array.from({ length: 150 }, () => '1,2').join('~');
    expect(decodeRoute(raw)).toHaveLength(MAX_ROUTE_POINTS);
  });
});

describe('walk codec', () => {
  const pts = [
    { lat: 1, lon: 1 },
    { lat: 1, lon: 2, walk: true },
    { lat: 1, lon: 3 },
    { lat: 1, lon: 4, walk: true }
  ];

  it('round trips next to the route', () => {
    expect(encodeWalk(pts)).toBe('1,3');
    expect(decodeWalk(decodeRoute(encodeRoute(pts)), '1,3')).toEqual(pts);
  });
  it('flies every leg on an empty value and ignores bad indexes', () => {
    expect(encodeWalk(decodeWalk(pts, ''))).toBe('');
    expect(encodeWalk(decodeWalk(pts, '0,x,9,-1,1.5,2'))).toBe('2');
  });
});

describe('densify', () => {
  it('keeps every point and adds steps per leg', () => {
    const pts = [
      { lat: 0, lon: 0 },
      { lat: 1, lon: 2 },
      { lat: 2, lon: 2 }
    ];
    const out = densify(pts, 4);
    expect(out).toHaveLength(9);
    expect(out[0]).toEqual(pts[0]);
    expect(out[4]).toEqual(pts[1]);
    expect(out[8]).toEqual(pts[2]);
    expect(out[2]).toEqual({ lat: 0.5, lon: 1 });
  });

  it('leaves a single point alone', () => {
    expect(densify([{ lat: 1, lon: 1 }])).toEqual([{ lat: 1, lon: 1 }]);
  });
});

describe('task codec', () => {
  it('leaves the default out', () => {
    expect(encodeTask(DEFAULT_TASK)).toBeNull();
    expect(decodeTask(null)).toEqual(DEFAULT_TASK);
    expect(decodeTask('{bad')).toEqual(DEFAULT_TASK);
  });
  it('round trips', () => {
    const t = {
      sss: { type: 'race' as const, direction: 'enter' as const, gates: ['11:00:00'] },
      goal: { type: 'line' as const, deadline: null }
    };
    expect(decodeTask(encodeTask(t))).toEqual(t);
  });
});
