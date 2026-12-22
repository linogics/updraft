import type { LatLon } from '@linogics/updraft-analysis/domain/geo';
import { MAX_ROUTE_POINTS } from '@linogics/updraft-analysis/task/model';
import { DEFAULT_TASK, type TaskPoint } from '@linogics/updraft-analysis/task/model';

import { keepWalk, readWalk, withWalk } from '#lib/domain/walk';
import type { PlanInput, PlansEvent, PlansService, SavedPlanInfo } from '#lib/plugins/api';
import { plansSchema } from '#lib/plugins/coreSchemas';
import { eventsOf } from '#lib/plugins/events.svelte';
import { services } from '#lib/plugins/services';
import { glide } from '#lib/state/glide.svelte';
import type { PlanState } from '#lib/state/plan.svelte';
import { xcPrefs } from '#lib/state/xcPrefs.svelte';
import { flightRepository } from '#lib/storage';

import { defaultPlanName, type SavedPlan } from './saved';
import { savedPlans } from './savedPlans.svelte';

export type { PlansService };

export const PLANS_SERVICE = 'updraft/plans@1';

const MAX_NAME = 200;

const point = (p: LatLon) => Object.freeze({ lat: p.lat, lon: p.lon });

const routePoint = (p: TaskPoint) => Object.freeze(withWalk({ lat: p.lat, lon: p.lon }, p.walk));

function info(p: SavedPlan): SavedPlanInfo {
  return Object.freeze({
    id: p.id,
    name: p.name,
    points: Object.freeze(p.points.map(routePoint)),
    speed: p.speed,
    league: p.league,
    glide: Object.freeze({ ...p.glide }),
    start: p.start && point(p.start),
    note: p.note,
    date: p.date,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt
  });
}

/** Checks the fields that are present. Returns clean copies, or throws a plain error. */
function check(input: unknown): Partial<Omit<PlanInput, 'points'>> & { points?: TaskPoint[] } {
  if (typeof input !== 'object' || input === null) throw new Error('The input must be an object.');

  const { name, points, speed, note, date } = input as Record<string, unknown>;
  const out: ReturnType<typeof check> = {};

  if (name !== undefined) {
    if (typeof name !== 'string' || name.length > MAX_NAME) {
      throw new Error(`Name must be a string of at most ${MAX_NAME} characters.`);
    }

    out.name = name.trim();
  }

  if (points !== undefined) {
    if (!Array.isArray(points)) throw new Error('Route must be an array of points.');
    if (points.length > MAX_ROUTE_POINTS) throw new Error(`Route has more than ${MAX_ROUTE_POINTS} points.`);

    out.points = points.map((p: unknown, i): TaskPoint => {
      const { lat, lon, walk } = (typeof p === 'object' && p !== null ? p : {}) as Record<string, unknown>;
      if (typeof lat !== 'number' || !(lat >= -90 && lat <= 90)) {
        throw new Error(`Point ${i} needs a finite lat between -90 and 90.`);
      }

      if (typeof lon !== 'number' || !(lon >= -180 && lon <= 180)) {
        throw new Error(`Point ${i} needs a finite lon between -180 and 180.`);
      }

      return { lat, lon, ...readWalk(walk, i) };
    });
  }

  if (speed !== undefined) {
    if (typeof speed !== 'number' || !Number.isFinite(speed) || speed <= 0) {
      throw new Error('Speed must be a finite number more than 0.');
    }

    out.speed = speed;
  }

  if (note !== undefined) {
    if (typeof note !== 'string') throw new Error('Note must be a string.');
    out.note = note;
  }

  if (date !== undefined) {
    if (typeof date !== 'string' || (date !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(date))) {
      throw new Error('Date must be empty or YYYY-MM-DD.');
    }

    out.date = date;
  }

  return out;
}

/** Provides `updraft/plans@1` for as long as the planner is open. Returns the unregister function. */
export function providePlansService(plan: PlanState, { commit }: { commit: (next: TaskPoint[]) => void }) {
  const find = async (id: string) => {
    const saved = await flightRepository.getPlan(id);
    if (!saved) throw new Error(`Unknown plan "${id}".`);
    return saved;
  };

  return services.provide(
    PLANS_SERVICE,
    (): PlansService => {
      const on = eventsOf<PlansEvent>(PLANS_SERVICE, {
        list: () => void savedPlans.list,
        open: () => void [plan.openId, plan.dirty]
      });

      return Object.freeze<PlansService>({
        on,
        async list() {
          return Object.freeze((await flightRepository.listPlans()).map(info));
        },
        async get(id) {
          const saved = await flightRepository.getPlan(id);
          return saved ? info(saved) : null;
        },
        current: () => plan.openId,
        dirty: () => plan.dirty,
        async create(input) {
          const v = check(input);
          if (!v.points) throw new Error('Route must be an array of points.');

          const now = Date.now();
          const id = crypto.randomUUID();
          await flightRepository.savePlan({
            id,
            name: v.name || defaultPlanName(),
            points: keepWalk(v.points, []),
            task: DEFAULT_TASK,
            speed: v.speed ?? plan.speed,
            league: xcPrefs.league,
            glide: { ...glide.inputs },
            ...(glide.polar && { polar: glide.polar }),
            start: glide.start,
            note: v.note ?? '',
            date: v.date ?? '',
            createdAt: now,
            updatedAt: now
          });
          await savedPlans.load();

          return id;
        },
        async update(id, patch) {
          const v = check(patch);
          const saved = await find(id);
          const points = v.points ? keepWalk(v.points, saved.points) : saved.points;
          const next: SavedPlan = { ...saved, ...v, points, updatedAt: Date.now() };
          const clean = plan.openId === id && !plan.dirty;

          await flightRepository.savePlan(next);
          if (plan.openId === id) {
            if (v.points) commit(keepWalk(v.points, plan.points));
            if (v.speed !== undefined) plan.speed = v.speed;
            if (v.name !== undefined) plan.name = v.name;
            if (v.note !== undefined) plan.note = v.note;
            if (v.date !== undefined) plan.date = v.date;
            if (clean) plan.baseline = plan.snapshot;
          }

          await savedPlans.load();
        },
        async open(id) {
          if (!savedPlans.open(plan, await find(id))) throw new Error('The user kept the unsaved changes.');
        },
        async save() {
          if (!plan.points.length) throw new Error('The route is empty.');
          await savedPlans.save(plan);

          return plan.openId as string;
        },
        async delete(id) {
          if (!(await savedPlans.remove(plan, await find(id)))) throw new Error('The user did not delete the plan.');
        }
      });
    },
    'updraft',
    plansSchema
  );
}
