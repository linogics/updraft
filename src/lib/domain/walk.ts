import { DEFAULT_TASK, nameOf, type TaskMeta, type TaskPoint } from './task';

/** Walking speeds: ascent and descent in m per hour, flat in km/h. */
export interface WalkSpeeds {
  up: number;
  flat: number;
  down: number;
}

export const DEFAULT_WALK_SPEEDS: WalkSpeeds = { up: 400, flat: 4.5, down: 600 };

/** Checks stored speeds. Each one that is no positive number takes its default. */
export function parseWalkSpeeds(raw: unknown): WalkSpeeds {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const pick = (k: keyof WalkSpeeds) => {
    const v = o[k];
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : DEFAULT_WALK_SPEEDS[k];
  };

  return { up: pick('up'), flat: pick('flat'), down: pick('down') };
}

/** Checks the `walk` value of point `i` that a plugin passed. */
export function readWalk(walk: unknown, i: number): { walk?: boolean } {
  if (walk !== undefined && typeof walk !== 'boolean') throw new Error(`Point ${i} needs a boolean walk or none.`);
  return walk === undefined ? {} : { walk };
}

/** Metres of ascent and descent. */
export interface Climb {
  ascent: number;
  descent: number;
}

export function climbOf(samples: readonly { height: number }[]): Climb {
  let ascent = 0;
  let descent = 0;
  for (let i = 1; i < samples.length; i++) {
    const d = samples[i].height - samples[i - 1].height;
    if (d > 0) ascent += d;
    else descent -= d;
  }

  return { ascent, descent };
}

/**
 * Walking time in seconds after DIN 33466. The horizontal time is the distance at the flat speed. The vertical time
 * is the ascent and the descent at their speeds. The result is the larger of the two plus half of the smaller one.
 */
export function walkSeconds(metres: number, { ascent, descent }: Climb, speeds: WalkSpeeds): number {
  const horizontal = metres / 1000 / speeds.flat;
  const vertical = ascent / speeds.up + descent / speeds.down;
  return (Math.max(horizontal, vertical) + Math.min(horizontal, vertical) / 2) * 3600;
}

/** The point with the flag set or removed. A flown leg has no `walk` key. */
export function withWalk(p: TaskPoint, walk: boolean | undefined): TaskPoint {
  const { walk: _, ...rest } = p;
  return walk ? { ...rest, walk: true } : rest;
}

/** Inserts `p` before point `i`. Both halves of a split walk leg are walked. */
export const insertPoint = (points: readonly TaskPoint[], i: number, p: TaskPoint): TaskPoint[] =>
  points.toSpliced(i, 0, withWalk(p, points[i]?.walk));

/** Removes point `i`. The merged leg is walked only when both legs were. The first point never has the flag. */
export function removePoint(points: readonly TaskPoint[], i: number): TaskPoint[] {
  const next = points.toSpliced(i, 1);
  if (next[i]) next[i] = withWalk(next[i], i > 0 && !!points[i].walk && !!points[i + 1].walk);
  return next;
}

/**
 * A new route from outside, such as a plugin. A point without `walk` keeps the flag when `prev` has the same leg, so
 * no flag gets lost on an unchanged leg and a new leg is flown. `false` makes a leg flown.
 */
export function keepWalk(next: readonly TaskPoint[], prev: readonly TaskPoint[]): TaskPoint[] {
  // Rounded like the share URL, so a route read from it still matches.
  const at = (p: TaskPoint) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
  const key = (from: TaskPoint, to: TaskPoint) => `${at(from)},${at(to)}`;
  const walked = new Set(prev.slice(1).flatMap((p, i) => (p.walk ? [key(prev[i], p)] : [])));
  return next.map((p, i) => withWalk(p, i > 0 && (p.walk ?? walked.has(key(next[i - 1], p)))));
}

/** The route as lines of consecutive legs of the same kind, for the map. */
export function walkRuns(points: readonly TaskPoint[]): { walk: boolean; points: TaskPoint[] }[] {
  const runs: { walk: boolean; points: TaskPoint[] }[] = [];
  for (let i = 1; i < points.length; i++) {
    const walk = !!points[i].walk;
    const run = runs.at(-1);
    if (run?.walk === walk) run.points.push(points[i]);
    else runs.push({ walk, points: [points[i - 1], points[i]] });
  }

  return runs;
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
