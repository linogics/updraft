import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { services } from '#lib/plugins/services';
import { PlanState } from '#lib/state/plan.svelte';

import { PLANS_SERVICE, type PlansService, providePlansService } from './plansService.svelte';
import type { SavedPlan } from './saved';

const store = vi.hoisted(() => new Map<string, unknown>());

vi.mock('#lib/storage', () => ({
  flightRepository: {
    listPlans: async () => ([...store.values()] as SavedPlan[]).sort((a, b) => b.updatedAt - a.updatedAt),
    getPlan: async (id: string) => store.get(id),
    savePlan: async (p: SavedPlan) => void store.set(p.id, structuredClone(p)),
    deletePlan: async (id: string) => void store.delete(id)
  }
}));

const route = [
  { lat: 1, lon: 2 },
  { lat: 1, lon: 3 }
];

describe('updraft/plans@1', () => {
  let plan: PlanState;
  let s: PlansService;
  const ask = vi.fn<(msg?: string) => boolean>();

  beforeEach(() => {
    store.clear();
    ask.mockReset().mockReturnValue(true);
    vi.stubGlobal('confirm', ask);
    plan = new PlanState();
    providePlansService(plan, { commit: (n) => plan.commit(n) });
    s = services.use<PlansService>(PLANS_SERVICE);
  });

  afterEach(() => {
    services.unregisterOwner('updraft');
    vi.unstubAllGlobals();
  });

  it('creates, lists and gets frozen copies without opening', async () => {
    const id = await s.create({ name: ' Alps ', points: route, note: 'n', date: '2026-07-01' });
    const got = await s.get(id);
    expect(got).toMatchObject({ id, name: 'Alps', points: route, note: 'n', date: '2026-07-01' });
    expect(Object.isFrozen(got)).toBe(true);
    expect(Object.isFrozen(got?.points[0])).toBe(true);
    expect(await s.list()).toHaveLength(1);
    expect(await s.get('nope')).toBeNull();
    expect(s.current()).toBeNull();
  });

  it('updates a plan and the open planner without making it dirty', async () => {
    const id = await s.create({ name: 'A', points: route });
    await s.open(id);
    await s.update(id, { name: 'B', speed: 45, points: [route[0]] });
    expect(plan.name).toBe('B');
    expect(plan.speed).toBe(45);
    expect(plan.points).toEqual([route[0]]);
    expect(s.dirty()).toBe(false);
    expect((await s.get(id))?.name).toBe('B');
    await expect(s.update('nope', { name: 'x' })).rejects.toThrow('Unknown plan "nope".');
  });

  it('saves walk legs and keeps them on unchanged legs', async () => {
    const walked = [route[0], { ...route[1], walk: true }];
    const id = await s.create({ name: 'A', points: walked });
    expect((await s.get(id))?.points).toStrictEqual(walked);
    await s.update(id, { points: route });
    expect((await s.get(id))?.points).toStrictEqual(walked);
    await s.open(id);
    await s.update(id, { points: [...route, route[0]] });
    expect(plan.points).toStrictEqual([...walked, route[0]]);
    expect(s.dirty()).toBe(false);
    await s.update(id, { points: [route[0], { ...route[1], walk: false }] });
    expect((await s.get(id))?.points).toStrictEqual(route);
  });

  it('opens and asks when the open plan is dirty', async () => {
    const a = await s.create({ name: 'A', points: route });
    const b = await s.create({ name: 'B', points: [route[0]] });
    await s.open(a);
    expect(ask).not.toHaveBeenCalled();
    expect(s.current()).toBe(a);

    plan.note = 'edited';
    expect(s.dirty()).toBe(true);
    ask.mockReturnValue(false);
    await expect(s.open(b)).rejects.toThrow('The user kept the unsaved changes.');
    expect(s.current()).toBe(a);

    ask.mockReturnValue(true);
    await s.open(b);
    expect(s.current()).toBe(b);
    await expect(s.open('nope')).rejects.toThrow('Unknown plan "nope".');
  });

  it('saves the planner and refuses an empty route', async () => {
    await expect(s.save()).rejects.toThrow('The route is empty.');
    plan.commit(route);
    const id = await s.save();
    expect(s.current()).toBe(id);
    expect(await s.get(id)).toMatchObject({ points: route });
  });

  it('deletes only when the user agrees', async () => {
    const id = await s.create({ name: 'A', points: route });
    ask.mockReturnValue(false);
    await expect(s.delete(id)).rejects.toThrow('The user did not delete the plan.');
    expect(await s.get(id)).not.toBeNull();

    ask.mockReturnValue(true);
    await s.delete(id);
    expect(await s.get(id)).toBeNull();
    await expect(s.delete(id)).rejects.toThrow('Unknown plan');
  });

  it('rejects bad input', async () => {
    const bad: unknown[] = [
      null,
      { name: 'a' },
      { name: 1, points: [] },
      { name: 'x'.repeat(201), points: [] },
      { name: 'a', points: 'x' },
      { name: 'a', points: Array.from({ length: 101 }, () => ({ lat: 0, lon: 0 })) },
      { name: 'a', points: [{ lat: 91, lon: 0 }] },
      { name: 'a', points: [{ lat: 0, lon: NaN }] },
      { name: 'a', points: [], speed: 0 },
      { name: 'a', points: [], speed: Infinity },
      { name: 'a', points: [], note: 1 },
      { name: 'a', points: [], date: '1.7.2026' }
    ];
    for (const b of bad) await expect((async () => s.create(b as never))()).rejects.toThrow(Error);
    expect(await s.list()).toHaveLength(0);
  });

  it('has events and refuses unknown ones', () => {
    for (const e of ['list', 'open'] as const) s.on(e, () => {})();
    expect(() => s.on('x' as 'list', () => {})).toThrow('Unknown event "x" of updraft/plans@1.');
  });
});
