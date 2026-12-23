import { newScan } from '@linogics/updraft-analysis/task/scoring';

import type { StudioState } from '#lib/state/studio.svelte';

import { type LiveMemo, liveRanking, type LiveStanding, liveStanding } from './live';
import { studioTask } from './studioTask.svelte';

export interface LiveRow extends LiveStanding {
  /** Flight id. */
  id: string;
}

/** Playback time a new leader must stay ahead before "Follow leader" switches to it, ms. */
export const SWITCH_MS = 10_000;
/** Shortest wall time between two updates while playing, ms. */
const THROTTLE_MS = 250;

/**
 * Live standing of every pilot at the playback time, best first.
 * Call `schedule` whenever the time, the results or the task change.
 * While playing it computes at most about 4 times per second, on a seek or while paused at once.
 */
export class TaskLive {
  rows = $state.raw<LiveRow[]>([]);
  /** Select the leader while playing. Not stored. */
  follow = $state(false);

  private memos = new WeakMap<object, LiveMemo>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastRun = -Infinity;
  private lastCall = 0;
  private lastTime = 0;
  private challenger: { id: string; since: number } | null = null;

  constructor(private getStudio: () => StudioState) {}

  private get studio() {
    return this.getStudio();
  }

  schedule() {
    const { time, playing, speed } = this.studio;
    const now = performance.now();
    // A jump much bigger than the playback speed explains is a seek.
    const seek = !playing || Math.abs(time - this.lastTime) > 2 * speed * (now - this.lastCall) + 1000;
    this.lastTime = time;
    this.lastCall = now;

    if (seek || now - this.lastRun >= THROTTLE_MS) {
      this.run(seek);
    } else {
      this.timer ??= setTimeout(() => this.run(false), THROTTLE_MS - (now - this.lastRun));
    }
  }

  /** Switches the follow mode. Following starts with the current leader at once. */
  setFollow(on: boolean) {
    this.follow = on;
    this.challenger = null;
    this.lastTime = this.studio.time;
    this.lastCall = performance.now();
    if (on) this.run(true);
  }

  dispose() {
    clearTimeout(this.timer);
    this.follow = false;
  }

  private run(jump: boolean) {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.lastRun = performance.now();

    const task = studioTask.value;
    const route = studioTask.route;
    const results = this.studio.taskResults.results;
    if (!task || !route) {
      this.rows = [];
      this.follow = false;
      return;
    }

    const rows: LiveRow[] = [];
    for (const f of this.studio.flights) {
      const result = results.get(f.flight.id);
      if (!result) continue;

      let memo = this.memos.get(f.source);
      if (!memo) {
        memo = { at: -2, fromFix: -1, scan: newScan(0) };
        this.memos.set(f.source, memo);
      }

      const standing = liveStanding(f.source.fixes, result, route, task.points, this.studio.time - f.timeOffset, memo);
      rows.push({ id: f.flight.id, ...standing });
    }

    this.rows = liveRanking(rows);
    if (this.follow) this.followLeader(jump);
  }

  private followLeader(jump: boolean) {
    const lead = this.rows[0];
    if (!lead || lead.status === 'not-started' || lead.status === 'before-takeoff') return;

    const { studio } = this;
    if (lead.id === studio.selected?.flight.id) {
      this.challenger = null;
    } else if (jump) {
      studio.selectedId = lead.id;
      this.challenger = null;
    } else if (this.challenger?.id !== lead.id) {
      this.challenger = { id: lead.id, since: studio.time };
    } else if (studio.time - this.challenger.since >= SWITCH_MS) {
      studio.selectedId = lead.id;
      this.challenger = null;
    }
  }
}
