import { describe, expect, it } from 'vitest';

import { DEFAULT_GAP } from './gap';
import { parseStudioTask } from './studioTask.svelte';

const task = {
  sss: { type: 'race' as const, direction: 'enter' as const, gates: ['11:00:00', '12:30:15'] },
  goal: { type: 'cylinder' as const, deadline: '17:00:00' }
};

describe('parseStudioTask', () => {
  const points = [
    { lat: 47, lon: 8 },
    { lat: 47.1, lon: 8.1, radius: 1000, type: 'ess' }
  ];

  it('accepts a valid value', () => {
    expect(parseStudioTask({ name: 'x', points, task })?.points).toHaveLength(2);
  });

  it('takes the GAP defaults when the parameters are missing and keeps valid ones', () => {
    expect(parseStudioTask({ name: 'x', points, task })?.gap).toEqual(DEFAULT_GAP);
    expect(parseStudioTask({ name: 'x', points, task, gap: { nominalTime: 60, minDistance: -3 } })?.gap).toEqual({
      ...DEFAULT_GAP,
      nominalTime: 60
    });
  });

  it('rejects invalid values', () => {
    expect(parseStudioTask(null)).toBeNull();
    expect(parseStudioTask({ name: 'x', points: [points[0]], task })).toBeNull();
    expect(parseStudioTask({ name: 'x', points: [points[0], { lat: 99, lon: 0 }], task })).toBeNull();
    expect(parseStudioTask({ name: 'x', points, task: { sss: null } })).toBeNull();
    expect(parseStudioTask({ name: 1, points, task })).toBeNull();
  });
});
