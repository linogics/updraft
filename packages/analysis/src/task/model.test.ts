import { describe, expect, it } from 'vitest';

import { deadlineTime, DEFAULT_TASK, gateTimes, parseTaskMeta, parseTaskPoint, timeOnDay } from './model.ts';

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

  it('takes the gate nearest to takeoff, over midnight UTC too', () => {
    const at = (gate: string, takeoff: number) =>
      gateTimes({ ...task, sss: { ...task.sss, gates: [gate] } }, takeoff)[0];

    expect(at('02:00:00', Date.UTC(2026, 5, 1, 23, 50))).toBe(Date.UTC(2026, 5, 2, 2));
    expect(at('23:00:00', Date.UTC(2026, 5, 2, 0, 10))).toBe(Date.UTC(2026, 5, 1, 23));
    // Exactly 12 hours away both ways, the earlier one.
    expect(at('01:45:00', DAY)).toBe(Date.UTC(2026, 5, 1, 1, 45));
  });

  it('takes the first deadline from 6 hours before takeoff on', () => {
    expect(deadlineTime(task, Date.UTC(2026, 5, 1, 20))).toBe(Date.UTC(2026, 5, 1, 17));
    expect(deadlineTime(task, Date.UTC(2026, 5, 1, 23))).toBe(Date.UTC(2026, 5, 1, 17));
    expect(deadlineTime(task, Date.UTC(2026, 5, 1, 23, 0, 1))).toBe(Date.UTC(2026, 5, 2, 17));
  });

  it('has no gates or deadline without them', () => {
    expect(gateTimes(DEFAULT_TASK, DAY)).toEqual([]);
    expect(deadlineTime(DEFAULT_TASK, DAY)).toBeNull();
    expect(deadlineTime(task, DAY)).toBe(Date.UTC(2026, 5, 1, 17));
  });
});

describe('stored task data', () => {
  it('checks points', () => {
    expect(parseTaskPoint({ lat: 1, lon: 2 })).toEqual({ lat: 1, lon: 2 });
    expect(parseTaskPoint({ lat: 1, lon: 2, name: 'A', radius: 5, type: 'ess', x: 1 })).toEqual({
      lat: 1,
      lon: 2,
      name: 'A',
      radius: 5,
      type: 'ess'
    });

    for (const bad of [
      { radius: 0 },
      { radius: 1.5 },
      { radius: 1e6 },
      { type: 'goal' },
      { name: 1 },
      { name: ' a' },
      { name: '\ud800' },
      { name: 'a\udc00b' }
    ]) {
      expect(parseTaskPoint({ lat: 1, lon: 2, ...bad })).toBeNull();
    }
  });

  it('checks settings', () => {
    expect(parseTaskMeta(DEFAULT_TASK)).toEqual(DEFAULT_TASK);
    expect(parseTaskMeta({ sss: null, goal: { type: 'line', deadline: '25:00:00' } })).toBeNull();
    expect(parseTaskMeta({ sss: { type: 'race', direction: 'up', gates: [] }, goal: DEFAULT_TASK.goal })).toBeNull();
  });
});
