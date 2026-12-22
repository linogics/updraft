import type { LatLon } from '@linogics/updraft-analysis/domain/geo';

import { m } from '#lib/paraglide/messages';

import { xmlEscape } from './formats/common';
import { decodePolyline, encodePolyline } from './polyline';
import { MAX_ROUTE_POINTS } from './route';
import { walkRuns, withWalk } from './walk';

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
export const defaultName = (i: number) => `TP${String(i + 1).padStart(2, '0')}`;
export const nameOf = (p: TaskPoint, i: number): string => p.name || defaultName(i);

// Half of a surrogate pair. It makes encodeURIComponent throw.
// String.isWellFormed is missing in Firefox 114 to 118, which the build still targets.
export const LONE_SURROGATE = /\p{Surrogate}/gu;

// A cut can split a character, so halves go after it.
const clipName = (name: unknown): string =>
  typeof name === 'string' ? name.trim().slice(0, MAX_NAME).replace(LONE_SURROGATE, '').trim() : '';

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

const QR_PREFIX = 'XCTSK:';
// The spec only defines 2 and 3. Takeoff is not written, but `1` is still read as takeoff.
const QR_TYPES_OUT: Partial<Record<TurnpointType, number>> = { sss: 2, ess: 3 };
const QR_TYPES_IN: Record<number, TurnpointType> = { 1: 'takeoff', 2: 'sss', 3: 'ess' };

/** Route as the compact XCTrack task of the QR code, version 2, with the `XCTSK:` prefix. Altitudes are written as 0. */
export function writeTaskQr(points: TaskPoint[], task: TaskMeta = DEFAULT_TASK): string {
  const t = points.map((p, i) => ({
    z: encodePolyline([p.lon * 1e5, p.lat * 1e5, 0, radiusOf(p)]),
    n: nameOf(p, i),
    ...(p.type && QR_TYPES_OUT[p.type] && { t: QR_TYPES_OUT[p.type] })
  }));
  const out: Record<string, unknown> = { taskType: 'CLASSIC', version: 2, t };
  if (task.sss) {
    // `d` is obsolete in the spec, but older devices still read it.
    out.s = {
      g: task.sss.gates.map((g) => `${g}Z`),
      d: task.sss.direction === 'enter' ? 1 : 2,
      t: task.sss.type === 'race' ? 1 : 2
    };
  }

  if (task.goal.type === 'line' || task.goal.deadline) {
    out.g = { t: task.goal.type === 'line' ? 1 : 2, ...(task.goal.deadline && { d: `${task.goal.deadline}Z` }) };
  }

  out.e = 0;

  return QR_PREFIX + JSON.stringify(out);
}

/** Turnpoints of a version 1 file. */
function pointsV1(turnpoints: unknown[]): TaskPoint[] {
  return turnpoints.map((t: unknown, i): TaskPoint => {
    const wp = isObj(t) && isObj(t.waypoint) ? t.waypoint : null;
    const p = parseTaskPoint({ lat: wp?.lat, lon: wp?.lon });
    if (!p || !isObj(t)) throw new Error(m.task_err_point({ n: i + 1 }));

    const name = clipName(wp?.name);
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
}

/** Turnpoints of a version 2 task. */
function pointsV2(turnpoints: unknown[]): TaskPoint[] {
  return turnpoints.map((t: unknown, i): TaskPoint => {
    const z = isObj(t) && typeof t.z === 'string' ? decodePolyline(t.z) : null;
    const p = z && z.length >= 4 ? parseTaskPoint({ lon: z[0] / 1e5, lat: z[1] / 1e5 }) : null;
    if (!p || !isObj(t) || !z) throw new Error(m.task_err_point({ n: i + 1 }));

    const name = clipName(t.n);
    if (name && name !== defaultName(i)) p.name = name;

    if (z[3] >= 1 && Math.min(z[3], MAX_RADIUS) !== DEFAULT_RADIUS) p.radius = Math.min(z[3], MAX_RADIUS);

    const type = typeof t.t === 'number' ? QR_TYPES_IN[t.t] : undefined;
    if (type) p.type = type;

    return p;
  });
}

/** Reads an XCTrack task, as a version 1 file or as a version 2 task with or without the `XCTSK:` prefix. Throws an error with a message for the user. */
export function readXctsk(text: string): { points: TaskPoint[]; task: TaskMeta } {
  let raw: unknown;
  try {
    const t = text.trim();
    raw = JSON.parse(t.startsWith(QR_PREFIX) ? t.slice(QR_PREFIX.length) : t);
  } catch {
    throw new Error(m.task_err_json());
  }

  if (!isObj(raw)) throw new Error(m.task_err_json());

  const v2 = raw.version === 2 || (raw.version === undefined && Array.isArray(raw.t));
  const list = v2 ? raw.t : raw.turnpoints;
  if (!Array.isArray(list)) throw new Error(m.task_err_json());
  if (!v2 && raw.version !== 1) throw new Error(m.task_err_version({ version: String(raw.version) }));
  if (list.length < 2) throw new Error(m.task_err_few());
  if (list.length > MAX_ROUTE_POINTS) throw new Error(m.task_err_many({ max: MAX_ROUTE_POINTS }));

  const points = v2 ? pointsV2(list) : pointsV1(list);
  if (hasDuplicateTypes(points)) throw new Error(m.task_err_types());

  const task: TaskMeta = { sss: null, goal: { type: 'cylinder', deadline: null } };
  const sss = v2 ? raw.s : raw.sss;
  const goal = v2 ? raw.g : raw.goal;
  const gates = v2 ? (isObj(sss) ? sss.g : undefined) : isObj(sss) ? sss.timeGates : undefined;
  if (isObj(sss)) {
    task.sss = {
      type: (v2 ? sss.t === 2 : sss.type === 'ELAPSED-TIME') ? 'elapsed' : 'race',
      direction: (v2 ? sss.d === 2 : sss.direction === 'EXIT') ? 'exit' : 'enter',
      gates: Array.isArray(gates)
        ? gates
            .map(time)
            .filter((g) => g !== null)
            .slice(0, MAX_GATES)
        : []
    };
  }

  if (isObj(goal)) {
    task.goal = {
      type: (v2 ? goal.t === 1 : goal.type === 'LINE') ? 'line' : 'cylinder',
      deadline: time(v2 ? goal.d : goal.deadline)
    };
  }

  return { points, task };
}

/**
 * Route as a GPX file, which most flight instruments and map apps import. With walk legs each flown stretch is a
 * route and each walked one a track of type `hiking`.
 */
export function writeRouteGpx(points: (TaskPoint & { via?: LatLon[] })[], title: string): string {
  const runs = walkRuns(points.map((p, i) => ({ ...p, name: nameOf(p, i) })));
  const pts = (tag: string, list: typeof points) =>
    list.map((p, i) => `<${tag} lat="${p.lat}" lon="${p.lon}"><name>${xmlEscape(nameOf(p, i))}</name></${tag}>`);
  const track = (list: typeof points) =>
    list.flatMap((p, i) => [
      ...(i ? (p.via ?? []) : []).map((v) => `<trkpt lat="${v.lat}" lon="${v.lon}"/>`),
      ...pts('trkpt', [p])
    ]);
  const name = `<name>${xmlEscape(title)}</name>`;
  // The schema wants all routes before the tracks.
  const parts = [
    ...runs.filter((r) => !r.walk).map((r) => ['<rte>' + name, ...pts('rtept', r.points), '</rte>']),
    ...runs
      .filter((r) => r.walk)
      .map((r) => [`<trk>${name}<type>hiking</type><trkseg>`, ...track(r.points), '</trkseg></trk>'])
  ].flat();
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="updraft" xmlns="http://www.topografix.com/GPX/1/1">
${parts.join('\n')}
</gpx>
`;
}

/**
 * The flown stretches of a route, each as its own task. A route without walk legs is returned as it is. The start
 * settings go with the stretch that has the start point, the goal settings with the one that ends the route. Points
 * without a name get their number in the whole route, so they match the map.
 */
export function flights(points: TaskPoint[], task: TaskMeta): { points: TaskPoint[]; task: TaskMeta }[] {
  if (!points.some((p) => p.walk)) return [{ points, task }];

  const named = points.map((p, i) => ({ ...p, name: nameOf(p, i) }));
  return walkRuns(named)
    .filter((r) => !r.walk)
    .map((r) => ({
      points: r.points.map((p) => withWalk(p, false)),
      task: {
        sss: r.points.some((p) => p.type === 'sss') ? task.sss : null,
        goal: r.points.at(-1) === named.at(-1) ? task.goal : DEFAULT_TASK.goal
      }
    }));
}
