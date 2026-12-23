// The task model and its parsers. The app and a server that scores club tasks use the same.
import type { LatLon } from '../domain/geo.ts';

export const MAX_ROUTE_POINTS = 100;
/** Cylinder radius of a turnpoint without its own radius, metres. XCTrack's default. */
export const DEFAULT_RADIUS = 400;
export const MAX_RADIUS = 100_000;
export const MAX_NAME = 40;
export const MAX_GATES = 10;

/** `takeoff`, `sss` (start of speed section) or `ess` (end of speed section). No type is a plain turnpoint. The last point is always the goal. */
export type TurnpointType = 'takeoff' | 'sss' | 'ess';
const TURNPOINT_TYPES: readonly TurnpointType[] = ['takeoff', 'sss', 'ess'];

/** A route point with the task fields of XCTrack. */
export interface TaskPoint extends LatLon {
  name?: string;
  /** Cylinder radius in metres. */
  radius?: number;
  type?: TurnpointType;
  /** The leg that ends at this point is walked. Absent means flown. */
  walk?: boolean;
}

/** Task settings. Times are UTC as `HH:MM:SS`. */
export interface TaskMeta {
  sss: { type: 'race' | 'elapsed'; direction: 'enter' | 'exit'; gates: string[] } | null;
  goal: { type: 'cylinder' | 'line'; deadline: string | null };
}

export const DEFAULT_TASK: TaskMeta = { sss: null, goal: { type: 'cylinder', deadline: null } };

export const radiusOf = (p: TaskPoint): number => p.radius ?? DEFAULT_RADIUS;
// Half of a surrogate pair. It makes encodeURIComponent throw.
// String.isWellFormed is missing in Firefox 114 to 118, which the build still targets.
export const LONE_SURROGATE = /\p{Surrogate}/gu;

const TIME = /^\d{2}:\d{2}:\d{2}$/;
export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export const isTime = (v: unknown): v is string => {
  if (typeof v !== 'string' || !TIME.test(v)) return false;
  const [h, mi, s] = v.split(':').map(Number);
  return h < 24 && mi < 60 && s < 60;
};

/** True when the points hold more than one `sss` or `ess`. */
export const hasDuplicateTypes = (points: TaskPoint[]): boolean =>
  (['sss', 'ess'] as const).some((t) => points.filter((p) => p.type === t).length > 1);

/** Checks a stored point. Returns a clean copy, or null when any field is invalid. Absent optional fields stay absent. */
export function parseTaskPoint(raw: unknown): TaskPoint | null {
  if (!isObj(raw)) return null;
  const { lat, lon, name, radius, type, walk } = raw;
  if (typeof lat !== 'number' || typeof lon !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) {
    return null;
  }

  const p: TaskPoint = { lat, lon };
  if (name !== undefined) {
    if (
      typeof name !== 'string' ||
      name !== name.trim() ||
      name.length > MAX_NAME ||
      name.search(LONE_SURROGATE) >= 0
    ) {
      return null;
    }

    if (name) p.name = name;
  }

  if (radius !== undefined) {
    if (typeof radius !== 'number' || !Number.isInteger(radius) || radius < 1 || radius > MAX_RADIUS) return null;
    p.radius = radius;
  }

  if (type !== undefined) {
    if (!TURNPOINT_TYPES.includes(type as TurnpointType)) return null;
    p.type = type as TurnpointType;
  }

  if (walk !== undefined) {
    if (typeof walk !== 'boolean') return null;
    if (walk) p.walk = true;
  }

  return p;
}

/** Checks stored task settings. Returns a clean copy, or null when invalid. */
export function parseTaskMeta(raw: unknown): TaskMeta | null {
  if (!isObj(raw) || !isObj(raw.goal)) return null;
  const { sss, goal } = raw;
  if (!['cylinder', 'line'].includes(goal.type as string)) return null;
  if (goal.deadline !== null && !isTime(goal.deadline)) return null;
  const out: TaskMeta = {
    sss: null,
    goal: { type: goal.type as 'cylinder' | 'line', deadline: goal.deadline }
  };
  if (sss === null) return out;

  if (!isObj(sss) || !['race', 'elapsed'].includes(sss.type as string)) return null;
  if (!['enter', 'exit'].includes(sss.direction as string)) return null;
  if (!Array.isArray(sss.gates) || sss.gates.length > MAX_GATES || !sss.gates.every(isTime)) return null;
  out.sss = {
    type: sss.type as 'race' | 'elapsed',
    direction: sss.direction as 'enter' | 'exit',
    gates: [...sss.gates]
  };

  return out;
}

const DAY = 86_400_000;

/** Epoch ms of an `HH:MM:SS` UTC time on the UTC day of `dayMs`. */
export function timeOnDay(time: string, dayMs: number): number {
  const [h, m, s] = time.split(':').map(Number);

  return Math.floor(dayMs / DAY) * DAY + ((h * 60 + m) * 60 + s) * 1000;
}

/** The first moment at or after `from` that shows the `HH:MM:SS` UTC time. */
function timeFrom(time: string, from: number): number {
  const t = timeOnDay(time, from);
  return t < from ? t + DAY : t;
}

// A flying day can cross midnight UTC, so gates and deadline go by takeoff and not by a UTC day.

/** Start gates as epoch ms, each the one nearest to takeoff, of two as near the earlier one. */
export const gateTimes = (task: TaskMeta, takeoffMs: number): number[] =>
  (task.sss?.gates ?? []).map((g) => timeFrom(g, takeoffMs - DAY / 2));

/**
 * Goal deadline as epoch ms, the first one from 6 hours before takeoff on, so a late takeoff does not get the deadline
 * of the next day. Null without a deadline.
 */
export const deadlineTime = (task: TaskMeta, takeoffMs: number): number | null =>
  task.goal.deadline ? timeFrom(task.goal.deadline, takeoffMs - DAY / 4) : null;
