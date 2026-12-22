import type { LatLon } from '@linogics/updraft-analysis/domain/geo';
import {
  DEFAULT_RADIUS,
  DEFAULT_TASK,
  MAX_ROUTE_POINTS,
  parseTaskMeta,
  parseTaskPoint,
  type TaskMeta,
  type TaskPoint
} from '@linogics/updraft-analysis/task/model';

import { withWalk } from './walk';

export const DEFAULT_SPEED = 20;

/**
 * Route as points joined by `~`. A point is `lat,lon[,radius[,type[,name]]]` with 5 decimals. Trailing fields are
 * left out when they hold the default, so a plain route stays `lat,lon~lat,lon`. The name is URI encoded.
 */
export function encodeRoute(pts: TaskPoint[]): string {
  return pts
    .map((p) => {
      const f = [
        p.lat.toFixed(5),
        p.lon.toFixed(5),
        p.radius && p.radius !== DEFAULT_RADIUS ? String(p.radius) : '',
        p.type ?? '',
        p.name ? encodeURIComponent(p.name).replaceAll('~', '%7E') : ''
      ];
      while (f.length > 2 && f.at(-1) === '') f.pop();
      return f.join(',');
    })
    .join('~');
}

const decodeName = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};

/** Parses an encoded route. Invalid points are skipped and the result is capped at 100 points. */
export function decodeRoute(raw: string | null): TaskPoint[] {
  const out: TaskPoint[] = [];
  for (const part of (raw ?? '').split('~')) {
    const f = part.split(',');
    if (f.length < 2 || f.length > 5 || f[0].trim() === '' || f[1].trim() === '') continue;

    const cand: Record<string, unknown> = { lat: Number(f[0]), lon: Number(f[1]) };
    if (f[2]) cand.radius = Number(f[2]);
    if (f[3]) cand.type = f[3];
    if (f[4]) cand.name = decodeName(f[4]);
    const p = parseTaskPoint(cand);
    if (!p) continue;

    out.push(p);
    if (out.length === MAX_ROUTE_POINTS) break;
  }

  return out;
}

/** Indexes of the points whose leg is walked, for example `2,5`. Empty when every leg is flown. */
export const encodeWalk = (pts: readonly TaskPoint[]): string => pts.flatMap((p, i) => (p.walk ? [i] : [])).join(',');

/** Marks the walk legs of `encodeWalk` output and flies every other leg. */
export function decodeWalk(pts: readonly TaskPoint[], raw: string): TaskPoint[] {
  const walked = new Set(raw.split(',').filter(Boolean).map(Number));
  return pts.map((p, i) => withWalk(p, i > 0 && walked.has(i)));
}

/** Task settings as compact JSON for the URL, or null when they are the default. */
export const encodeTask = (task: TaskMeta): string | null =>
  JSON.stringify(task) === JSON.stringify(DEFAULT_TASK) ? null : JSON.stringify(task);

/** Parses `encodeTask` output. Anything invalid gives the default. */
export function decodeTask(raw: string | null): TaskMeta {
  try {
    return (raw && parseTaskMeta(JSON.parse(raw))) || DEFAULT_TASK;
  } catch {
    return DEFAULT_TASK;
  }
}

/** Splits each leg into `steps` straight parts. The scorer needs at least 5 fixes and picks turnpoints from them. */
export function densify(points: LatLon[], steps = 10): LatLon[] {
  const out: LatLon[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]];
    for (let k = 0; k < steps; k++) {
      out.push({ lat: a.lat + ((b.lat - a.lat) * k) / steps, lon: a.lon + ((b.lon - a.lon) * k) / steps });
    }
  }

  if (points.length) out.push(points[points.length - 1]);
  return out;
}
