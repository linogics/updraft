import type { Airspace, AirspaceLimit, TerrainSample } from '#lib/plugins/api';

/** A ground sample of the whole route. `distance` counts from the route start, `leg` is the leg index. */
export interface RouteSample extends TerrainSample {
  leg: number;
}

/** Index of the sample nearest to a distance along the route in m, null without samples. */
export function sampleAtDistance(samples: readonly RouteSample[], d: number): number | null {
  let best: number | null = null;
  samples.forEach((s, i) => {
    if (best === null || Math.abs(s.distance - d) < Math.abs(samples[best].distance - d)) best = i;
  });
  return best;
}

/**
 * Index of the sample nearest to a screen point, if it is within `maxPx`. `project` gives null off screen.
 * shortcut: measures to the samples, not the line, so zoomed in far the gaps between samples do not hover. Use segment distance if that matters.
 */
export function nearestOnMap(
  samples: readonly RouteSample[],
  project: (p: { lat: number; lon: number }) => { x: number; y: number } | null,
  at: { x: number; y: number },
  maxPx: number
): number | null {
  let best: number | null = null;
  let bestPx = maxPx;
  // Distance to the line between two samples, zoomed in the samples lie far apart on screen.
  let a: { x: number; y: number } | null = null;
  samples.forEach((s, i) => {
    const b = project(s);
    if (b) {
      const dx = a ? a.x - b.x : 0;
      const dy = a ? a.y - b.y : 0;
      const t = Math.max(0, Math.min(1, ((at.x - b.x) * dx + (at.y - b.y) * dy) / (dx * dx + dy * dy || 1)));
      const px = Math.hypot(b.x + t * dx - at.x, b.y + t * dy - at.y);
      if (px <= bestPx) [best, bestPx] = [t > 0.5 ? i - 1 : i, px];
    }

    a = b;
  });
  return best;
}

/** Joins the leg profiles into one route profile. The first sample of a leg repeats the last of the one before and is dropped. */
export function joinLegs(legs: readonly (readonly TerrainSample[])[]): { samples: RouteSample[]; turns: number[] } {
  const samples: RouteSample[] = [];
  const turns: number[] = [0];
  let offset = 0;
  legs.forEach((leg, i) => {
    for (const [k, s] of leg.entries()) {
      if (k === 0 && i > 0) continue;
      samples.push({ ...s, distance: offset + s.distance, leg: i });
    }

    offset += leg.at(-1)?.distance ?? 0;
    turns.push(offset);
  });
  return { samples, turns };
}

type Ring = number[][];

function inRing(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }

  return inside;
}

const boxCache = new WeakMap<Airspace, number[]>();

/** [west, south, east, north] of an airspace, kept per object. */
function extent(a: Airspace): number[] {
  let box = boxCache.get(a);
  if (!box) {
    box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const rings of a.polygons) {
      for (const [x, y] of rings[0] ?? []) {
        box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
      }
    }

    boxCache.set(a, box);
  }

  return box;
}

/** Whether a place is within `pad` degrees of the extent of an airspace. */
function nearBox(a: Airspace, p: { lat: number; lon: number }, pad = 0): boolean {
  const [w, s, e, n] = extent(a);
  const padLon = pad / Math.max(0.1, Math.cos((p.lat * Math.PI) / 180));
  return p.lon >= w - padLon && p.lon <= e + padLon && p.lat >= s - pad && p.lat <= n + pad;
}

/** Whether a place is inside an airspace horizontally. */
export function inside(a: Airspace, p: { lat: number; lon: number }): boolean {
  if (!nearBox(a, p)) return false;
  return a.polygons.some(
    (rings) => inRing(rings[0], p.lon, p.lat) && !rings.slice(1).some((h) => inRing(h, p.lon, p.lat))
  );
}

const M_PER_DEG = 111_320;

/** Distance in m from a place to the outline of an airspace, 0 inside. Flat earth, fine for the 500 m it is used for. */
export function edgeDistance(a: Airspace, p: { lat: number; lon: number }): number {
  if (inside(a, p)) return 0;
  const kx = M_PER_DEG * Math.cos((p.lat * Math.PI) / 180);
  let best = Infinity;
  for (const rings of a.polygons) {
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i++) {
        const ax = (ring[i - 1][0] - p.lon) * kx;
        const ay = (ring[i - 1][1] - p.lat) * M_PER_DEG;
        const bx = (ring[i][0] - p.lon) * kx;
        const by = (ring[i][1] - p.lat) * M_PER_DEG;
        const dx = bx - ax;
        const dy = by - ay;
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
        best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
      }
    }
  }

  return best;
}

export type Height = (limit: AirspaceLimit, ground: number) => number;

/** An airspace over a stretch of the route: from sample `from` to `to`, with floor and ceiling in m MSL per sample. */
export interface Box {
  airspace: Airspace;
  from: number;
  to: number;
  floor: number[];
  ceiling: number[];
}

/** The stretches of the route under each airspace. */
export function airspaceBoxes(samples: readonly RouteSample[], airspaces: readonly Airspace[], height: Height): Box[] {
  const out: Box[] = [];
  for (const airspace of airspaces) {
    let box: Box | null = null;
    for (const [i, s] of samples.entries()) {
      if (!inside(airspace, s)) {
        box = null;
        continue;
      }

      if (!box) {
        box = { airspace, from: i, to: i, floor: [], ceiling: [] };
        out.push(box);
      }

      box.to = i;
      box.floor.push(height(airspace.lower, s.height));
      box.ceiling.push(height(airspace.upper, s.height));
    }
  }

  return out;
}

/** Lowest airspace floor above the ground at each sample, null where there is none. */
export function maxLegal(samples: readonly RouteSample[], boxes: readonly Box[]): (number | null)[] {
  const out: (number | null)[] = samples.map(() => null);
  for (const b of boxes) {
    for (let i = b.from; i <= b.to; i++) {
      const floor = b.floor[i - b.from];
      const now = out[i];
      if (floor > samples[i].height + 1 && (now === null || floor < now)) out[i] = floor;
    }
  }

  return out;
}

/**
 * Height of the glide at each sample, NaN on walk legs. After a walk the pilot launches again, so the glide starts at
 * the ground where the walk ends. `walk` holds one flag per leg.
 */
export function glideLine(
  samples: readonly RouteSample[],
  start: number,
  ratios: readonly number[],
  walk: readonly boolean[] = []
): number[] {
  let h = start;

  return samples.map((s, i) => {
    if (walk[s.leg]) return NaN;

    if (i > 0) {
      const from = samples[i - 1];
      if (walk[from.leg]) h = from.height;
      const r = ratios[s.leg];
      h = r > 0 ? h - (s.distance - from.distance) / r : -Infinity;
    }

    return h;
  });
}

export type LegStatus = 'ok' | 'close' | 'low' | 'walk';

export interface LegCheck {
  /** Height above the ground at the end of the leg in m. */
  arrival: number;
  status: LegStatus;
  /** Names of airspaces the glide enters on this leg. */
  through: string[];
  /** Names of airspaces the glide comes close to without entering. */
  near: string[];
}

export interface Closeness {
  /** Horizontal distance in m. */
  horizontal: number;
  /** Vertical distance in m. */
  vertical: number;
}

/**
 * Checks each leg: arrival height over the ground, and airspaces the glide enters or comes close to. A leg is low
 * when the glide goes below the ground plus margin or into an airspace, close when it arrives within twice the margin.
 * A walk leg is not checked. After a walk the glide starts on the ground, so until it first has the margin only the
 * ground itself counts.
 */
export function checkLegs(
  samples: readonly RouteSample[],
  line: readonly number[],
  legs: number,
  margin: number,
  airspaces: readonly Airspace[],
  height: Height,
  walk: readonly boolean[] = [],
  near: Closeness = { horizontal: 500, vertical: 100 }
): LegCheck[] {
  const out: LegCheck[] = Array.from({ length: legs }, () => ({
    arrival: -Infinity,
    status: 'ok',
    through: [],
    near: []
  }));

  let launching = false;
  for (const [i, s] of samples.entries()) {
    const leg = out[s.leg];
    if (walk[s.leg]) {
      leg.status = 'walk';
      launching = true;
      continue;
    }

    const agl = line[i] - s.height;
    leg.arrival = agl;
    if (agl >= margin) launching = false;
    if (i > 0 && agl < (launching ? 0 : margin)) leg.status = 'low';

    for (const a of airspaces) {
      // Far from the airspace box, it can be neither entered nor close.
      if (!nearBox(a, s, near.horizontal / M_PER_DEG)) continue;
      const label = a.name || a.class;
      const floor = height(a.lower, s.height);
      const ceiling = height(a.upper, s.height);
      const gap = line[i] < floor ? floor - line[i] : line[i] > ceiling ? line[i] - ceiling : 0;
      if (gap > near.vertical || leg.through.includes(label)) continue;
      const d = edgeDistance(a, s);
      if (d === 0 && gap === 0) {
        leg.through.push(label);
        leg.near = leg.near.filter((n) => n !== label);
      } else if (d <= near.horizontal && !leg.near.includes(label)) leg.near.push(label);
    }
  }

  for (const leg of out) {
    if (leg.status === 'walk') continue;
    // A launch that never gets the margin still arrives low. A zero length leg has no arrival of its own.
    const short = Number.isFinite(leg.arrival) && leg.arrival < margin;
    if (leg.through.length || short) leg.status = 'low';
    else if (leg.status === 'ok' && leg.arrival < 2 * margin) leg.status = 'close';
  }

  return out;
}

/** The airspaces over a place, lowest floor first, with floor and ceiling in m MSL. */
export function slice(
  p: { lat: number; lon: number },
  ground: number,
  airspaces: readonly Airspace[],
  height: Height
): { airspace: Airspace; floor: number; ceiling: number }[] {
  return airspaces
    .filter((a) => inside(a, p))
    .map((airspace) => ({
      airspace,
      floor: height(airspace.lower, ground),
      ceiling: height(airspace.upper, ground)
    }))
    .sort((a, b) => a.floor - b.floor);
}

/** Box [west, south, east, north] around the points with a margin in degrees. */
export function bboxOf(points: readonly { lat: number; lon: number }[], pad = 0.05): number[] {
  const lats = points.map((p) => p.lat);
  const lons = points.map((p) => p.lon);
  return [Math.min(...lons) - pad, Math.min(...lats) - pad, Math.max(...lons) + pad, Math.max(...lats) + pad];
}

/** Splits a box into boxes of at most `max` degrees a side. */
export function boxesOf([w, s, e, n]: number[], max = 2.9): number[][] {
  const cols = Math.max(1, Math.ceil((e - w) / max));
  const rows = Math.max(1, Math.ceil((n - s) / max));
  const dx = (e - w) / cols;
  const dy = (n - s) / rows;
  return Array.from({ length: cols * rows }, (_, i) => {
    const x = w + (i % cols) * dx;
    const y = s + Math.floor(i / cols) * dy;
    return [x, y, x + dx, y + dy];
  });
}

/** Airspaces without the copies that neighbouring boxes return twice. */
export function unique(list: readonly Airspace[]): Airspace[] {
  const seen = new Set<string>();
  return list.filter((a) => {
    const key = JSON.stringify([a.name, a.lower, a.upper, a.polygons[0]?.[0]?.slice(0, 3)]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
