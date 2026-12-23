import { destination } from '@linogics/updraft-analysis/domain/geo';
import type { Fix } from '@linogics/updraft-analysis/domain/model';
import { DEFAULT_TASK } from '@linogics/updraft-analysis/task/model';
import type { TaskFlightResult } from '@linogics/updraft-analysis/task/scoring';
import { beforeEach, describe, expect, it } from 'vitest';

import type { LoadedFlight } from '#lib/state/studio.svelte';

import { DEFAULT_GAP } from './gap';
import { compareResults, TaskResults } from './results.svelte';
import { studioTask } from './studioTask.svelte';

const ORIGIN = { lat: 47.5, lon: 11.1 };
const T0 = Date.UTC(2026, 6, 15, 10);
const track = (to: number): Fix[] =>
  Array.from({ length: 101 }, (_, i) => ({
    t: T0 + i * 10_000,
    ...destination(ORIGIN, 90, (to * i) / 100),
    alt: 1000
  }));
const flight = (id: string, to: number) =>
  ({ source: { fixes: track(to) }, flight: { id } }) as unknown as LoadedFlight;
const result = (o: Partial<TaskFlightResult>): TaskFlightResult => ({
  started: true,
  startTime: 0,
  gate: null,
  tags: [],
  essTime: null,
  goalTime: null,
  inGoal: false,
  speedTime: null,
  distance: 0,
  lastTag: -1,
  ...o
});

describe('compareResults', () => {
  it('puts goal first by speed time, then goal time, then distance, then not started', () => {
    const slow = result({ inGoal: true, speedTime: 200, goalTime: 5 });
    const fast = result({ inGoal: true, speedTime: 100, goalTime: 9 });
    const tie = result({ inGoal: true, speedTime: 100, goalTime: 7 });
    const far = result({ distance: 5000 });
    const near = result({ distance: 1000 });
    const none = result({ started: false });
    const sorted = [none, near, slow, far, fast, tie].sort(compareResults);
    expect(sorted).toEqual([tie, fast, slow, far, near, none]);
  });

  it('ranks goals without an ESS by goal time', () => {
    const a = result({ inGoal: true, goalTime: 20 });
    const b = result({ inGoal: true, goalTime: 10 });
    expect([a, b].sort(compareResults)).toEqual([b, a]);
  });
});

describe('TaskResults', () => {
  beforeEach(() => studioTask.clear());

  it('is empty without a task', () => {
    const r = new TaskResults(() => [flight('a', 9000)]);
    expect(r.ranking).toEqual([]);
    expect(r.resultOf('a')).toBeUndefined();
  });

  it('scores each flight and ranks them', () => {
    const task = {
      name: 't',
      points: [
        { ...ORIGIN, radius: 400 },
        { ...destination(ORIGIN, 90, 4000), radius: 400 }
      ],
      task: DEFAULT_TASK
    };
    studioTask.set(task);
    const r = new TaskResults(() => [flight('short', 2000), flight('goal', 5000)]);
    expect(r.ranking.map((x) => [x.id, x.rank])).toEqual([
      ['goal', 1],
      ['short', 2]
    ]);
    expect(r.resultOf('goal')?.inGoal).toBe(true);
  });

  it('keeps a result until the task changes', () => {
    const f = flight('a', 5000);
    studioTask.set({ name: 't', points: [{ ...ORIGIN }, { ...destination(ORIGIN, 90, 4000) }], task: DEFAULT_TASK });
    const r = new TaskResults(() => [f]);
    const first = r.resultOf('a');
    expect(r.resultOf('a')).toBe(first);
  });

  it('scores GAP points, ranks by them and does not score the flights again when only the parameters change', () => {
    studioTask.set({
      name: 't',
      points: [
        { ...ORIGIN, radius: 400 },
        { ...destination(ORIGIN, 90, 4000), radius: 400 }
      ],
      task: DEFAULT_TASK,
      gap: { ...DEFAULT_GAP, minDistance: 0.5, nominalDistance: 2 }
    });
    const flights = [flight('short', 2000), flight('goal', 5000)];
    const r = new TaskResults(() => flights);
    const first = r.resultOf('goal');
    const before = r.gap!.pilots.find((p) => p.id === 'goal')!.total;
    expect(before).toBeGreaterThan(r.gap!.pilots.find((p) => p.id === 'short')!.total);
    expect(r.ranking.map((x) => x.id)).toEqual(['goal', 'short']);
    expect(r.ranking[0].points).toBe(before);

    studioTask.setGap({ ...studioTask.gap, nominalDistance: 3 });
    expect(r.resultOf('goal')).toBe(first);
    expect(r.gap!.nominalDistance).toBe(3000);
  });
});
