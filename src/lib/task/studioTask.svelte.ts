import { MAX_ROUTE_POINTS } from '#lib/domain/route';
import { parseTaskMeta, parseTaskPoint, type TaskMeta, type TaskPoint } from '#lib/domain/task';
import { optimiseTaskRoute } from '#lib/domain/taskRoute';

import { DEFAULT_GAP, type GapParams, parseGapParams } from './gap';

const KEY = 'updraft.studioTask';
const DAY = 86_400_000;

export interface StudioTaskValue {
  name: string;
  points: TaskPoint[];
  task: TaskMeta;
  /** GAP parameters, the defaults when missing. */
  gap?: GapParams;
}

/** Epoch ms of an `HH:MM:SS` UTC time on the UTC day of `dayMs`. */
export function timeOnDay(time: string, dayMs: number): number {
  const [h, m, s] = time.split(':').map(Number);

  return Math.floor(dayMs / DAY) * DAY + ((h * 60 + m) * 60 + s) * 1000;
}

/** Start gates as epoch ms on the UTC day of `dayMs`. */
export const gateTimes = (task: TaskMeta, dayMs: number): number[] =>
  (task.sss?.gates ?? []).map((g) => timeOnDay(g, dayMs));

/** Goal deadline as epoch ms on the UTC day of `dayMs`, null without a deadline. */
export const deadlineTime = (task: TaskMeta, dayMs: number): number | null =>
  task.goal.deadline ? timeOnDay(task.goal.deadline, dayMs) : null;

/** Checks a stored value. Null when anything is invalid. */
export function parseStudioTask(raw: unknown): StudioTaskValue | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { name, points, task } = raw as Record<string, unknown>;
  if (typeof name !== 'string' || !Array.isArray(points) || points.length < 2 || points.length > MAX_ROUTE_POINTS) {
    return null;
  }

  const pts = points.map(parseTaskPoint);
  const meta = parseTaskMeta(task);

  return meta && pts.every((p) => p !== null)
    ? { name, points: pts, task: meta, gap: parseGapParams((raw as Record<string, unknown>).gap) }
    : null;
}

function load(): StudioTaskValue | null {
  try {
    return parseStudioTask(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return null;
  }
}

/** The task drawn in the studio, kept in this browser. */
class StudioTask {
  value = $state.raw<StudioTaskValue | null>(typeof localStorage === 'undefined' ? null : load());

  /** Shortest path through the cylinders, null without a task. */
  readonly route = $derived(this.value ? optimiseTaskRoute(this.value.points, this.value.task) : null);

  /** GAP parameters of the task. */
  readonly gap = $derived(this.value?.gap ?? DEFAULT_GAP);

  /** Changes the GAP parameters and keeps the points and the task meta as they are. */
  setGap(gap: GapParams) {
    if (this.value) this.set({ ...this.value, gap });
  }

  set(v: StudioTaskValue | null) {
    this.value = v;
    try {
      if (v) localStorage.setItem(KEY, JSON.stringify(v));
      else localStorage.removeItem(KEY);
    } catch {
      // Not persisted, the task still applies for this session.
    }
  }

  clear() {
    this.set(null);
  }
}

export const studioTask = new StudioTask();
