import { destination } from '@linogics/updraft-analysis/domain/geo';
import type { Fix } from '@linogics/updraft-analysis/domain/model';
import { scoreTaskFlight } from '@linogics/updraft-analysis/task/scoring';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { StudioState } from '#lib/state/studio.svelte';

import { SWITCH_MS, TaskLive } from './live.svelte';
import { studioTask } from './studioTask.svelte';

const ORIGIN = { lat: 47.5, lon: 11.1 };
const T0 = Date.UTC(2026, 6, 15, 10);
const track = (speed: number): Fix[] =>
  Array.from({ length: 1001 }, (_, s) => ({ t: T0 + s * 1000, ...destination(ORIGIN, 90, s * speed), alt: 1000 }));
const points = [
  { ...ORIGIN, type: 'takeoff' as const, radius: 400 },
  { ...ORIGIN, type: 'sss' as const, radius: 1000 },
  { ...destination(ORIGIN, 90, 20_000), radius: 400 }
];
const task = {
  sss: { type: 'elapsed' as const, direction: 'exit' as const, gates: [] },
  goal: { type: 'cylinder' as const, deadline: null }
};

function setup(speeds: number[]) {
  const flights = speeds.map((v, i) => {
    const fixes = track(v);
    return { flight: { id: `p${i}` }, source: { fixes, pilot: `p${i}` }, timeOffset: 0 };
  });
  const results = new Map(flights.map((f) => [f.flight.id, scoreTaskFlight(f.source.fixes, points, task, T0)]));
  const studio = {
    flights,
    time: T0,
    playing: false,
    speed: 1,
    selectedId: 'p0',
    get selected() {
      return flights.find((f) => f.flight.id === this.selectedId);
    },
    taskResults: { results }
  };

  return { studio, live: new TaskLive(() => studio as unknown as StudioState) };
}

describe('TaskLive follow', () => {
  beforeEach(() => studioTask.set({ name: 't', points, task }));

  it('selects the leader at once after a seek', () => {
    const { studio, live } = setup([5, 15]);
    studio.time = T0 + 600_000;
    live.setFollow(true);
    expect(live.rows[0].id).toBe('p1');
    expect(studio.selectedId).toBe('p1');
  });

  it('waits for a new leader to stay ahead while playing', () => {
    const { studio, live } = setup([5, 15]);
    studio.playing = true;
    studio.speed = 1000;
    vi.spyOn(performance, 'now').mockReturnValue(1e6);
    studio.time = T0 + 300_000;
    live.setFollow(true);
    studio.selectedId = 'p0';

    // One second of playback later the new leader is noticed, but not yet followed.
    vi.spyOn(performance, 'now').mockReturnValue(1e6 + 500);
    studio.time += 1000;
    live.schedule();
    expect(studio.selectedId).toBe('p0');

    vi.spyOn(performance, 'now').mockReturnValue(1e6 + 1000);
    studio.time += SWITCH_MS;
    live.schedule();
    expect(studio.selectedId).toBe('p1');
  });

  it('turns off without a task', () => {
    const { live } = setup([5]);
    live.setFollow(true);
    studioTask.clear();
    live.setFollow(true);
    expect(live.follow).toBe(false);
  });
});
