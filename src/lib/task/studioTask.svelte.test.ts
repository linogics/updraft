import { describe, expect, it } from 'vitest';

import { DEFAULT_TASK } from '#lib/domain/task';

import { DEFAULT_GAP } from './gap';
import { deadlineTime, gateTimes, parseStudioTask, timeOnDay } from './studioTask.svelte';

const DAY = Date.UTC(2026, 5, 1, 13, 45);
const task = {
  sss: { type: 'race' as const, direction: 'enter' as const, gates: ['11:00:00', '12:30:15'] },
  goal: { type: 'cylinder' as const, deadline: '17:00:00' }
};

describe('task times', () => {
  it('puts a time on the UTC day of the given moment', () => {
    expect(timeOnDay('00:00:01', DAY)).toBe(Date.UTC(2026, 5, 1, 0, 0, 1));
    expect(gateTimes(task, DAY)).toEqual([Date.UTC(2026, 5, 1, 11), Date.UTC(2026, 5, 1, 12, 30, 15)]);
  });

  it('has no gates or deadline without them', () => {
    expect(gateTimes(DEFAULT_TASK, DAY)).toEqual([]);
    expect(deadlineTime(DEFAULT_TASK, DAY)).toBeNull();
    expect(deadlineTime(task, DAY)).toBe(Date.UTC(2026, 5, 1, 17));
  });
});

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
