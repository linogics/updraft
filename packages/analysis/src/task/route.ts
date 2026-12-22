import { distance, type LatLon } from '@linogics/updraft-analysis/domain/geo';

import { radiusOf, type TaskMeta, type TaskPoint } from './model.ts';

interface XY {
  x: number;
  y: number;
}

const M_PER_DEG = 111_320;
const SAMPLES = 72;
const MAX_ROUNDS = 50;
/** Stop when a whole round shortens the path by less than this, metres. */
const EPSILON = 1;

const dist = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);

/** Point of the segment a-b closest to p. */
function nearestOnSegment(p: XY, a: XY, b: XY): XY {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));

  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** Local flat projection around a centre. Exact enough at task sizes. */
function projection(points: LatLon[]) {
  const lat0 = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const lon0 = points.reduce((s, p) => s + p.lon, 0) / points.length;
  const kx = M_PER_DEG * Math.max(Math.cos((lat0 * Math.PI) / 180), 0.01);

  return {
    toXY: (p: LatLon): XY => ({ x: (p.lon - lon0) * kx, y: (p.lat - lat0) * M_PER_DEG }),
    toLatLon: (p: XY): LatLon => ({ lat: lat0 + p.y / M_PER_DEG, lon: lon0 + p.x / kx })
  };
}

/** Point of the disc (c, r) that minimises the way prev -> point -> next. */
function bestOnDisc(c: XY, r: number, prev: XY, next: XY): XY {
  // The straight leg already crosses the cylinder.
  const hit = nearestOnSegment(c, prev, next);
  if (dist(hit, c) <= r) return hit;

  const at = (a: number): XY => ({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
  const cost = (a: number) => {
    const q = at(a);
    return dist(prev, q) + dist(q, next);
  };

  // Coarse scan, then golden-section search in the best cell.
  const step = (2 * Math.PI) / SAMPLES;
  let best = 0;
  for (let i = 1; i < SAMPLES; i++) if (cost(i * step) < cost(best * step)) best = i;

  let lo = (best - 1) * step;
  let hi = (best + 1) * step;
  const phi = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 40; i++) {
    const a = hi - phi * (hi - lo);
    const b = lo + phi * (hi - lo);
    if (cost(a) < cost(b)) hi = b;
    else lo = a;
  }

  return at((lo + hi) / 2);
}

/** Ends of the goal line: perpendicular to the last leg (centre to centre), `2 * radius` long, centred on the goal. Null for a cylinder goal or fewer than 2 points. */
export function goalLine(points: TaskPoint[], task: TaskMeta): [LatLon, LatLon] | null {
  if (task.goal.type !== 'line' || points.length < 2) return null;

  const { toXY, toLatLon } = projection(points);
  const g = toXY(points[points.length - 1]);
  const p = toXY(points[points.length - 2]);
  const len = dist(p, g);
  if (len === 0) return null;

  const r = radiusOf(points[points.length - 1]);
  // Unit vector perpendicular to the leg.
  const nx = -(g.y - p.y) / len;
  const ny = (g.x - p.x) / len;

  return [toLatLon({ x: g.x + nx * r, y: g.y + ny * r }), toLatLon({ x: g.x - nx * r, y: g.y - ny * r })];
}

/**
 * Shortest path from the centre of the first point that touches every following cylinder and ends at the goal.
 * Each inner touch point is moved to the best place on its circle given its neighbours, until a round gains less than a metre.
 */
export function optimiseTaskRoute(points: TaskPoint[], task: TaskMeta): { path: LatLon[]; distance: number } {
  if (points.length < 2) return { path: points.map(({ lat, lon }) => ({ lat, lon })), distance: 0 };

  const { toXY, toLatLon } = projection(points);
  const c = points.map(toXY);
  const r = points.map(radiusOf);
  const last = points.length - 1;
  const q = c.map((p) => ({ ...p }));
  const line = goalLine(points, task);
  const lineXY = line && ([toXY(line[0]), toXY(line[1])] as const);
  const length = () => q.reduce((s, p, i) => (i ? s + dist(q[i - 1], p) : 0), 0);

  let total = length();
  for (let round = 0; round < MAX_ROUNDS; round++) {
    for (let i = 1; i < last; i++) q[i] = bestOnDisc(c[i], r[i], q[i - 1], q[i + 1]);

    if (lineXY) {
      q[last] = nearestOnSegment(q[last - 1], lineXY[0], lineXY[1]);
    } else if (dist(q[last - 1], c[last]) > r[last]) {
      const d = dist(q[last - 1], c[last]);
      q[last] = {
        x: c[last].x + ((q[last - 1].x - c[last].x) / d) * r[last],
        y: c[last].y + ((q[last - 1].y - c[last].y) / d) * r[last]
      };
    } else {
      q[last] = { ...q[last - 1] };
    }

    const next = length();
    const gain = total - next;
    total = next;
    if (gain < EPSILON) break;
  }

  const path = q.map(toLatLon);

  return { path, distance: path.reduce((s, p, i) => (i ? s + distance(path[i - 1], p) : 0), 0) };
}
