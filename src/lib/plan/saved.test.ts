import { MAX_ROUTE_POINTS } from '@linogics/updraft-analysis/task/model';
import { DEFAULT_TASK } from '@linogics/updraft-analysis/task/model';
import { describe, expect, it } from 'vitest';

import { parseSavedPlan, routeLength, type SavedPlan } from './saved';

const plan = (): SavedPlan => ({
  id: 'a',
  name: 'Alps',
  points: [
    { lat: 47, lon: 8 },
    { lat: 47.1, lon: 8.2 }
  ],
  task: DEFAULT_TASK,
  speed: 25,
  league: 'xcontest',
  glide: { altitude: 3000, ld: 30, airspeed: 10, windSpeed: 2, windFrom: 270, margin: 150 },
  start: { lat: 47, lon: 8 },
  note: 'n',
  date: '2026-07-01',
  createdAt: 1,
  updatedAt: 2
});

describe('parseSavedPlan', () => {
  const polar = { vMinSink: 8, minSink: 1, vBestGlide: 10, bestGlide: 8, vTop: 20 };

  it('keeps a valid polar, loads an old plan without one and rejects a broken one', () => {
    expect(parseSavedPlan({ ...plan(), polar })).toEqual({ ...plan(), polar });
    const stalling = { ...polar, vStall: 6 };
    expect(parseSavedPlan({ ...plan(), polar: stalling })).toEqual({ ...plan(), polar: stalling });
    expect(parseSavedPlan(plan())).not.toHaveProperty('polar');
    expect(parseSavedPlan({ ...plan(), polar: null })).not.toHaveProperty('polar');
    expect(parseSavedPlan({ ...plan(), polar: { ...polar, vTop: 5 } })).toBeNull();
    expect(parseSavedPlan({ ...plan(), polar: 'x' })).toBeNull();
  });

  it('accepts a valid plan and drops unknown fields', () => {
    expect(parseSavedPlan({ ...plan(), extra: 1 })).toEqual(plan());
    expect(parseSavedPlan({ ...plan(), start: null, date: '' })).toMatchObject({ start: null, date: '' });
  });

  it('keeps task fields and falls back to the default task', () => {
    const rich = {
      ...plan(),
      points: [
        { lat: 1, lon: 2, name: 'A', radius: 1000, type: 'sss' as const },
        { lat: 1, lon: 3 }
      ],
      task: {
        sss: { type: 'race' as const, direction: 'enter' as const, gates: ['11:00:00'] },
        goal: { type: 'line' as const, deadline: '19:00:00' }
      }
    };
    expect(parseSavedPlan(rich)).toEqual(rich);
    const { task: _, ...old } = plan();
    expect(parseSavedPlan(old)).toEqual(plan());
  });

  it.each([
    ['not an object', 'x'],
    ['empty id', { ...plan(), id: '' }],
    ['bad point', { ...plan(), points: [{ lat: 91, lon: 0 }] }],
    ['point not a number', { ...plan(), points: [{ lat: '1', lon: 0 }] }],
    [
      'too many points',
      { ...plan(), points: Array.from({ length: MAX_ROUTE_POINTS + 1 }, () => ({ lat: 0, lon: 0 })) }
    ],
    ['bad start', { ...plan(), start: { lat: 0 } }],
    [
      'bad radius',
      {
        ...plan(),
        points: [
          { lat: 1, lon: 2, radius: 0 },
          { lat: 1, lon: 3 }
        ]
      }
    ],
    [
      'bad type',
      {
        ...plan(),
        points: [
          { lat: 1, lon: 2, type: 'goal' },
          { lat: 1, lon: 3 }
        ]
      }
    ],
    [
      'two starts',
      {
        ...plan(),
        points: [
          { lat: 1, lon: 2, type: 'sss' },
          { lat: 1, lon: 3, type: 'sss' }
        ]
      }
    ],
    ['bad task', { ...plan(), task: { sss: null, goal: { type: 'x', deadline: null } } }],
    ['zero speed', { ...plan(), speed: 0 }],
    ['missing glide field', { ...plan(), glide: { ...plan().glide, ld: undefined } }],
    ['infinite glide field', { ...plan(), glide: { ...plan().glide, margin: Infinity } }],
    ['bad date', { ...plan(), date: '1.7.2026' }],
    ['note not a string', { ...plan(), note: 1 }],
    ['bad time', { ...plan(), updatedAt: NaN }]
  ])('rejects %s', (_, raw) => {
    expect(parseSavedPlan(raw)).toBeNull();
  });
});

describe('routeLength', () => {
  it('sums the legs', () => {
    expect(routeLength([])).toBe(0);
    expect(routeLength(plan().points)).toBeGreaterThan(10_000);
  });
});
