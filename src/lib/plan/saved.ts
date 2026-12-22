import { distance, type LatLon } from '@linogics/updraft-analysis/domain/geo';
import { MAX_ROUTE_POINTS } from '@linogics/updraft-analysis/task/model';
import {
  DEFAULT_TASK,
  hasDuplicateTypes,
  parseTaskMeta,
  parseTaskPoint,
  type TaskMeta,
  type TaskPoint
} from '@linogics/updraft-analysis/task/model';

import { parsePolar } from '#lib/gliders/glider';
import type { Polar } from '#lib/gliders/polar';
import { m } from '#lib/paraglide/messages';
import type { GlideInputs } from '#lib/state/glide.svelte';

/** A route the user saved, with the settings it was planned with. */
export interface SavedPlan {
  id: string;
  name: string;
  points: TaskPoint[];
  task: TaskMeta;
  /** km/h */
  speed: number;
  /** League id. */
  league: string;
  glide: GlideInputs;
  /** Polar of the glider chosen for the glide inputs. Absent in older plans and when the inputs were typed. */
  polar?: Polar;
  /** The reach start point of the glide panel. */
  start: LatLon | null;
  note: string;
  /** Planned flight date as YYYY-MM-DD, empty when not set. */
  date: string;
  /** Epoch ms. */
  createdAt: number;
  updatedAt: number;
}

const GLIDE_KEYS = ['altitude', 'ld', 'airspeed', 'windSpeed', 'windFrom', 'margin'] as const;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function parsePoint(raw: unknown): LatLon | null {
  if (!isObj(raw) || !isNum(raw.lat) || !isNum(raw.lon)) return null;
  if (Math.abs(raw.lat) > 90 || Math.abs(raw.lon) > 180) return null;
  return { lat: raw.lat, lon: raw.lon };
}

/** Checks stored or received data. Returns a clean copy, or null when any field is invalid. */
export function parseSavedPlan(raw: unknown): SavedPlan | null {
  if (!isObj(raw) || !Array.isArray(raw.points) || raw.points.length > MAX_ROUTE_POINTS || !isObj(raw.glide)) {
    return null;
  }

  const points = raw.points.map(parseTaskPoint);
  if (points.some((p) => !p) || hasDuplicateTypes(points as TaskPoint[])) return null;

  const task = raw.task === undefined ? DEFAULT_TASK : parseTaskMeta(raw.task);
  if (!task) return null;

  const start = raw.start === null ? null : parsePoint(raw.start);
  if (raw.start !== null && !start) return null;

  const glide = {} as GlideInputs;
  for (const k of GLIDE_KEYS) {
    const v = raw.glide[k];
    if (!isNum(v)) return null;
    glide[k] = v;
  }

  const polar = raw.polar === undefined || raw.polar === null ? undefined : parsePolar(raw.polar);
  if (raw.polar !== undefined && raw.polar !== null && !polar) return null;

  const { id, name, speed, league, note, date, createdAt, updatedAt } = raw;
  if (typeof id !== 'string' || !id || typeof name !== 'string' || typeof league !== 'string') return null;

  if (typeof note !== 'string' || typeof date !== 'string' || (date !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(date))) {
    return null;
  }

  if (!isNum(speed) || speed <= 0 || !isNum(createdAt) || !isNum(updatedAt)) return null;
  return {
    id,
    name,
    points: points as TaskPoint[],
    task,
    speed,
    league,
    glide,
    ...(polar && { polar }),
    start,
    note,
    date,
    createdAt,
    updatedAt
  };
}

/** Length of the route in metres. */
export const routeLength = (points: LatLon[]): number =>
  points.slice(1).reduce((sum, p, i) => sum + distance(points[i], p), 0);

/** Name of a plan saved without one, with the date of today. */
export const defaultPlanName = () => m.plans_default_name({ date: new Date().toISOString().slice(0, 10) });
