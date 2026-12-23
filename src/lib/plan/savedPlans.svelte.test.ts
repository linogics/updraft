import { DEFAULT_TASK } from '@linogics/updraft-analysis/task/model';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PlanState } from '#lib/state/plan.svelte';
import { xcPrefs } from '#lib/state/xcPrefs.svelte';

import { savedPlans } from './savedPlans.svelte';

vi.mock('#lib/storage', () => ({ flightRepository: {} }));

const points = [
  { lat: 1, lon: 2 },
  { lat: 1, lon: 3 }
];
const task = { sss: null, goal: { type: 'line' as const, deadline: null } };
const route = { name: 'Club ridge', points, task, speed: 41, league: 'FFVL' };

describe('openPending', () => {
  let plan: PlanState;

  beforeEach(() => {
    plan = new PlanState();
    xcPrefs.set('XContest');
    savedPlans.pending = null;
  });

  it('applies the route with its task, speed and league', () => {
    savedPlans.pending = route;
    savedPlans.openPending(plan);

    expect([plan.name, plan.points, plan.task, plan.speed]).toEqual(['Club ridge', points, task, 41]);
    expect(xcPrefs.league).toBe('FFVL');
  });

  it('applies a route once', () => {
    savedPlans.pending = route;
    savedPlans.openPending(plan);
    plan.commit([], DEFAULT_TASK);
    savedPlans.openPending(plan);

    expect(plan.points).toEqual([]);
  });

  it('turns an open saved plan into a new draft', () => {
    Object.assign(plan, { openId: 'mine', baseline: plan.snapshot, note: 'private', date: '2026-07-01' });
    savedPlans.pending = route;
    savedPlans.openPending(plan);

    expect([plan.openId, plan.baseline, plan.note, plan.date]).toEqual([null, null, '', '']);
  });
});
