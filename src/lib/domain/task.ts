import { m } from '#lib/paraglide/messages';

import { xmlEscape } from './formats/common';
import type { LatLon } from './geo';
import { MAX_ROUTE_POINTS } from './route';

/** Cylinder radius of a turnpoint without its own radius, metres. XCTrack's default. */
export const DEFAULT_RADIUS = 400;
export const MAX_RADIUS = 100_000;
export const MAX_NAME = 40;
export const MAX_GATES = 10;

/** `takeoff`, `sss` (start of speed section) or `ess` (end of speed section). No type is a plain turnpoint. The last point is always the goal. */
export type TurnpointType = 'takeoff' | 'sss' | 'ess';
export const TURNPOINT_TYPES: readonly TurnpointType[] = ['takeoff', 'sss', 'ess'];

/** A route point with the task fields of XCTrack. */
export interface TaskPoint extends LatLon {
  name?: string;
  /** Cylinder radius in metres. */
  radius?: number;
  type?: TurnpointType;
}

/** Task settings. Times are UTC as `HH:MM:SS`. */
export interface TaskMeta {
  sss: { type: 'race' | 'elapsed'; direction: 'enter' | 'exit'; gates: string[] } | null;
  goal: { type: 'cylinder' | 'line'; deadline: string | null };
}

export const DEFAULT_TASK: TaskMeta = { sss: null, goal: { type: 'cylinder', deadline: null } };

export const radiusOf = (p: TaskPoint): number => p.radius ?? DEFAULT_RADIUS;
export const defaultName = (i: number) => `TP${String(i + 1).padStart(2, '0')}`;
export const nameOf = (p: TaskPoint, i: number): string => p.name || defaultName(i);

const TIME = /^\d{2}:\d{2}:\d{2}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isTime = (v: unknown): v is string => {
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
  const { lat, lon, name, radius, type } = raw;
  if (typeof lat !== 'number' || typeof lon !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) {
    return null;
  }

  const p: TaskPoint = { lat, lon };
  if (name !== undefined) {
    if (typeof name !== 'string' || name !== name.trim() || name.length > MAX_NAME) return null;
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
    goal: { type: goal.type as 'cylinder' | 'line', deadline: goal.deadline as string | null }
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

const TYPES_OUT = { takeoff: 'TAKEOFF', sss: 'SSS', ess: 'ESS' } as const;
const TYPES_IN: Record<string, TurnpointType> = { TAKEOFF: 'takeoff', SSS: 'sss', ESS: 'ess' };

/** Route as an XCTrack task file (.xctsk, version 1). Writes type, radius and name of each point and the task settings. */
export function writeXctsk(points: TaskPoint[], task: TaskMeta = DEFAULT_TASK): string {
  const turnpoints = points.map((p, i) => ({
    ...(p.type && { type: TYPES_OUT[p.type] }),
    radius: radiusOf(p),
    waypoint: { name: nameOf(p, i), description: '', lat: p.lat, lon: p.lon, altSmoothed: 0 }
  }));
  const out: Record<string, unknown> = { taskType: 'CLASSIC', version: 1, earthModel: 'WGS84', turnpoints };
  if (task.sss) {
    out.sss = {
      type: task.sss.type === 'race' ? 'RACE' : 'ELAPSED-TIME',
      direction: task.sss.direction === 'enter' ? 'ENTER' : 'EXIT',
      timeGates: task.sss.gates.map((g) => `${g}Z`)
    };
  }

  if (task.goal.type === 'line' || task.goal.deadline) {
    out.goal = {
      type: task.goal.type === 'line' ? 'LINE' : 'CYLINDER',
      ...(task.goal.deadline && { deadline: `${task.goal.deadline}Z` })
    };
  }

  return JSON.stringify(out, null, 2);
}

const time = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.replace(/Z$/, '') : '';
  return isTime(s) ? s : null;
};

/** Reads an XCTrack task file (version 1). Throws an error with a message for the user. */
export function readXctsk(text: string): { points: TaskPoint[]; task: TaskMeta } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(m.task_err_json());
  }

  if (!isObj(raw) || !Array.isArray(raw.turnpoints)) throw new Error(m.task_err_json());
  if (raw.version !== 1) throw new Error(m.task_err_version({ version: String(raw.version) }));
  if (raw.turnpoints.length < 2) throw new Error(m.task_err_few());
  if (raw.turnpoints.length > MAX_ROUTE_POINTS) throw new Error(m.task_err_many({ max: MAX_ROUTE_POINTS }));

  const points = raw.turnpoints.map((t: unknown, i): TaskPoint => {
    const wp = isObj(t) && isObj(t.waypoint) ? t.waypoint : null;
    const p = parseTaskPoint({ lat: wp?.lat, lon: wp?.lon });
    if (!p || !isObj(t)) throw new Error(m.task_err_point({ n: i + 1 }));

    const name = typeof wp?.name === 'string' ? wp.name.trim().slice(0, MAX_NAME) : '';
    // A default name and radius are not kept, so a plain route stays plain.
    if (name && name !== defaultName(i)) p.name = name;
    if (typeof t.radius === 'number' && t.radius >= 1) {
      const radius = Math.min(Math.round(t.radius), MAX_RADIUS);
      if (radius !== DEFAULT_RADIUS) p.radius = radius;
    }

    const type = typeof t.type === 'string' ? TYPES_IN[t.type] : undefined;
    if (type) p.type = type;

    return p;
  });
  if (hasDuplicateTypes(points)) throw new Error(m.task_err_types());

  const task: TaskMeta = { sss: null, goal: { type: 'cylinder', deadline: null } };
  const { sss, goal } = raw;
  if (isObj(sss)) {
    task.sss = {
      type: sss.type === 'ELAPSED-TIME' ? 'elapsed' : 'race',
      direction: sss.direction === 'EXIT' ? 'exit' : 'enter',
      gates: Array.isArray(sss.timeGates)
        ? sss.timeGates
            .map(time)
            .filter((g) => g !== null)
            .slice(0, MAX_GATES)
        : []
    };
  }

  if (isObj(goal)) task.goal = { type: goal.type === 'LINE' ? 'line' : 'cylinder', deadline: time(goal.deadline) };

  return { points, task };
}

/** Route as a GPX route, which most flight instruments and map apps import. */
export function writeRouteGpx(points: TaskPoint[], title: string): string {
  const pts = points.map(
    (p, i) => `<rtept lat="${p.lat}" lon="${p.lon}"><name>${xmlEscape(nameOf(p, i))}</name></rtept>`
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="updraft" xmlns="http://www.topografix.com/GPX/1/1">
<rte><name>${xmlEscape(title)}</name>
${pts.join('\n')}
</rte>
</gpx>
`;
}
