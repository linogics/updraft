import { distance, type LatLon } from '@linogics/updraft-analysis/domain/geo';
import type { TaskPoint } from '@linogics/updraft-analysis/task/model';

import { groundGlide, groundSpeed } from '#lib/domain/glide';
import { type Climb, walkSeconds, type WalkSpeeds } from '#lib/domain/walk';
import { paramsOnTrack, type Polar } from '#lib/gliders/polar';
import type { PathTile, XcZone, ZoneHour } from '#lib/sync/api/http';

import { Heap, PathNetwork } from './paths';
import { sunHours } from './valleyWind';
import { bandFactor, hourState, LEVELS, MAX_STORM, type PilotLevel } from './xcZones';

const HOUR = 3_600_000;
/** Time to unpack and launch, and to pack after a landing. */
const PACK = 15 * 60_000;
/** Sink rate in m/s to lose the height that is left over a landing place. */
const SPIRAL = 3;
/** Steepest ground to land on, as rise over run, about 10 degrees. */
const FLAT = 0.176;
/** Distance between two terrain checks along a glide, in metres. */
const STEP = 200;
/** The clearance grows from zero over this distance after a launch and shrinks over it before a landing. */
const RAMP = 1000;
/** Half the side of a forecast zone in degrees, with a little room for rounding. */
const HALF_ZONE = 0.126;
/** Farthest landing place that counts as a reserve, in metres. */
const RESERVE = 8000;

export type Style = 'fastest' | 'safest';

/** `difficulty` is the hardest path on the SAC scale. `dusk` is the hours before sunset of the last landing. */
const STYLES: Record<Style, { storm: number; clearance: number; difficulty: number; dusk: number; reserve: boolean }> =
  {
    fastest: { storm: MAX_STORM, clearance: 1, difficulty: 4, dusk: 0, reserve: false },
    safest: { storm: 20, clearance: 2, difficulty: 2, dusk: 1, reserve: true }
  };

/** Ground heights on a regular grid, row by row from the south west corner. */
export interface Terrain {
  south: number;
  west: number;
  /** Degrees between two rows and between two columns. */
  dLat: number;
  dLon: number;
  rows: number;
  cols: number;
  h: Float32Array;
}

export interface World {
  tiles: PathTile[];
  zones: XcZone[];
  terrain: Terrain;
}

export interface Trip {
  /** Start, the points to pass in order, and goal. */
  points: LatLon[];
  /** Takeoffs of the pilot next to those of the network. */
  takeoffs: LatLon[];
  /** The time between the night rests in ms, one entry per day. */
  awake: { from: number; to: number }[];
  polar: Polar;
  speeds: WalkSpeeds;
  level: PilotLevel;
  /** Clearance over the terrain in metres. */
  margin: number;
}

export interface TripLeg {
  walk: boolean;
  from: number;
  to: number;
  line: LatLon[];
  distance: number;
  /** The route points of the leg after its first one. */
  stops: TaskPoint[];
  /** Launch and climb places of a flight. */
  climbs: LatLon[];
}

export interface TripPlan {
  legs: TripLeg[];
  arrival: number;
  /** The walked part. `seconds` is the time that the Legs panel shows for the same way. */
  walk: { distance: number; climb: Climb; seconds: number };
  flown: number;
  nights: LatLon[];
}

export type Failure = 'too-far' | 'no-paths' | 'no-weather' | 'start' | 'none';
export type Outcome = { plan: TripPlan } | { failure: Failure };

/** The days as times between the night rests, `rest` as `HH:mm` clock times. */
export function awakeOn(days: readonly string[], rest: { from: string; to: string }, offset: number, now: number) {
  const at = (day: string, clock: string) => Date.parse(`${day}T${clock}:00Z`) - offset * 1000;
  return days
    .map((d) => ({
      from: Math.max(now, at(d, rest.to)),
      // A rest that starts after midnight belongs to the evening before.
      to: at(d, rest.from) + (rest.from <= rest.to ? 24 * HOUR : 0)
    }))
    .filter((d) => d.to > d.from);
}

/** The time after `ms` of walking from `t`, with a pause in the night rests. Null when the days are over. */
export function walkOn(awake: Trip['awake'], t: number, ms: number): number | null {
  for (const w of awake) {
    if (t >= w.to) continue;
    t = Math.max(t, w.from);
    if (t + ms <= w.to) return t + ms;
    ms -= w.to - t;
  }

  return null;
}

/** Terrain and glides in metres on a flat map around the middle of the grid. */
class Ground {
  private readonly ky = 111_195;
  private readonly kx: number;

  constructor(private readonly t: Terrain) {
    this.kx = this.ky * Math.cos(((t.south + (t.rows * t.dLat) / 2) * Math.PI) / 180);
  }

  xy(p: LatLon): { x: number; y: number } {
    return { x: (p.lon - this.t.west) * this.kx, y: (p.lat - this.t.south) * this.ky };
  }

  /** Bilinear height in metres, no height outside of the grid. */
  at(x: number, y: number): number {
    const { rows, cols, h, dLat, dLon } = this.t;
    const [c, r] = [x / this.kx / dLon, y / this.ky / dLat];
    const [c0, r0] = [Math.floor(c), Math.floor(r)];
    if (!(c0 >= 0 && r0 >= 0 && c0 < cols - 1 && r0 < rows - 1)) return Infinity;
    const [fc, fr] = [c - c0, r - r0];
    const i = r0 * cols + c0;
    return (h[i] * (1 - fc) + h[i + 1] * fc) * (1 - fr) + (h[i + cols] * (1 - fc) + h[i + cols + 1] * fc) * fr;
  }

  flat(x: number, y: number): boolean {
    const d = 100;
    const across = this.at(x + d, y) - this.at(x - d, y);
    const along = this.at(x, y + d) - this.at(x, y - d);
    return Math.hypot(across, along) / (2 * d) < FLAT;
  }
}

/** A place in the air or on the ground, on the flat map. */
interface Spot {
  x: number;
  y: number;
  height: number;
  node: number;
}

interface Place extends Spot {
  name: string;
  /** The forecast by hours from the start of the trip. */
  hours: (ZoneHour | undefined)[];
  /** Same value for places in the same zone. */
  zone: number;
}

/** The parts of a trip that both plans share. */
export class TripSearch {
  private readonly net: PathNetwork;
  private readonly ground: Ground;
  private readonly passes: Spot[];
  private readonly start: number;
  private readonly goal: number;
  private readonly places: Place[] = [];
  private readonly placesAt = new Map<number, number[]>();
  private readonly landings: Spot[] = [];
  /** The start of hour 0. */
  private readonly t0: number;
  private readonly slots: number;
  /** The ground height of the zone of each place, ceilings count from there. */
  private readonly ceilings: number[] = [];
  readonly failure: Failure | null;

  constructor(
    world: World,
    private readonly trip: Trip
  ) {
    const { awake, points } = trip;
    this.net = new PathNetwork(world.tiles);
    this.ground = new Ground(world.terrain);
    this.t0 = awake.length ? Math.floor(awake[0].from / HOUR) * HOUR : 0;
    this.slots = awake.length ? Math.ceil((awake[awake.length - 1].to - this.t0) / HOUR) : 0;

    const inNet = world.tiles.some((t) => t.edges.length);
    const spot = (p: LatLon) => {
      const { x, y } = this.ground.xy(p);
      const height = this.ground.at(x, y);
      const { node, joined } = this.net.attach(p, (q) => {
        const at = this.ground.xy(q);
        return this.ground.at(at.x, at.y);
      });
      return { x, y, height, node, joined };
    };

    const own = points.map(spot);
    this.start = own[0].node;
    this.goal = own[own.length - 1].node;
    this.passes = own.slice(1, -1);

    const hours = world.zones.map((z) => {
      const list: (ZoneHour | undefined)[] = Array.from({ length: this.slots });
      for (const h of z.hours) {
        const s = Math.round((h.t - this.t0) / HOUR);
        if (s >= 0 && s < this.slots) list[s] = h;
      }

      return list;
    });
    this.failure = !inNet
      ? 'no-paths'
      : !hours.some((l) => l.some((h) => h))
        ? 'no-weather'
        : own[0].joined
          ? null
          : 'start';
    if (this.failure) return;

    const sites = [
      ...this.net.places,
      ...trip.takeoffs.flatMap((p) => {
        const { x, y } = this.ground.xy(p);
        if (!Number.isFinite(this.ground.at(x, y))) return [];
        const s = spot(p);
        return s.joined ? [{ node: s.node, name: '' }] : [];
      })
    ];

    for (const { node, name } of sites) {
      const n = this.net.nodes[node];
      const zone = world.zones.findIndex(
        (z) => Math.abs(z.lat - n.lat) <= HALF_ZONE && Math.abs(z.lon - n.lon) <= HALF_ZONE
      );
      if (zone < 0) continue;
      const i = this.places.push({ ...this.ground.xy(n), height: n.height, node, name, zone, hours: hours[zone] }) - 1;
      this.ceilings.push(world.zones[zone].elevation);
      this.placesAt.set(node, [...(this.placesAt.get(node) ?? []), i]);
    }

    // One landing place per square kilometre is enough, the rest of the way is on foot.
    const taken = new Set<string>();
    const land = (node: number) => {
      const n = this.net.nodes[node];
      const { x, y } = this.ground.xy(n);
      const key = `${Math.floor(x / 1000)}/${Math.floor(y / 1000)}`;
      if ((node !== this.goal && taken.has(key)) || !this.ground.flat(x, y)) return;
      taken.add(key);
      this.landings.push({ x, y, height: this.ground.at(x, y), node });
    };

    land(this.goal);
    for (let i = 0; i < this.net.nodes.length; i++) if (i !== this.goal && this.net.touching[i].length) land(i);
  }

  /**
   * The plan with the earliest arrival. A Dijkstra search over the nodes of the paths and over each climb place in each
   * hour, once per number of passed points. A pilot at a climb place is always at the top of the climb, so the height
   * is no part of a state.
   * shortcut: a climb place is a summit or a takeoff, and its climb and ceiling are those of a 25 km forecast zone, use
   * measured thermals when the server has them.
   */
  run(style: Style): Outcome {
    if (this.failure) return { failure: this.failure };

    const { net, trip, places, landings, passes, slots, t0 } = this;
    const rules = STYLES[style];
    const level = style === 'safest' ? 'relaxed' : trip.level;
    const margin = trip.margin * rules.clearance;
    const N = net.nodes.length;
    const size = N + places.length * slots;

    const slotOf = (t: number) => Math.floor((t - t0) / HOUR);
    const hourAt = (p: Place, s: number) => p.hours[s];
    const calm = (h: ZoneHour | undefined) =>
      !!h && h.storm < rules.storm && h.wind < LEVELS[level].maxWind && !hourState(h, level).warnings.includes('rain');

    const flyable = (p: Place, s: number) => {
      const h = hourAt(p, s);
      return !!h && calm(h) && hourState(h, level).flyable;
    };

    /** Whether a pilot may be in the air at `t`. */
    const daylight = (t: number, node: number) => {
      const { lat, lon } = net.nodes[node];
      const solar = t / HOUR + lon / 15;
      const { rise, set } = sunHours(lat, new Date(t + (lon / 15) * HOUR).getUTCMonth() + 1);
      const h = ((solar % 24) + 24) % 24;
      return h >= rise && h <= set - rules.dusk;
    };

    const topOf = (i: number, s: number) =>
      Math.max(places[i].height, this.ceilings[i] + (hourAt(places[i], s)?.ceiling ?? 0));

    /** Metres per metre of height and speed over ground in 10 degree steps, per zone and hour. */
    const winds = new Map<number, { g: number; v: number }[]>();
    const glideOn = (p: Place, s: number, dx: number, dy: number) => {
      const key = p.zone * slots + s;
      const list = winds.get(key) ?? [];
      winds.set(key, list);
      const i = Math.round(((Math.atan2(dx, dy) * 18) / Math.PI + 36) % 36) % 36;
      if (!list[i]) {
        const h = hourAt(p, s)!;
        const params = paramsOnTrack(trip.polar, i * 10, {
          ld: trip.polar.bestGlide,
          airspeed: trip.polar.vBestGlide,
          windSpeed: h.wind,
          windFrom: h.windDir,
          margin: 0
        });
        list[i] = { g: groundGlide(i * 10, params), v: groundSpeed(i * 10, params) };
      }

      return list[i];
    };

    /** Whether a glide from `h` stays `keep` metres over the ground. */
    const clear = (a: Spot, h: number, b: Spot, g: number, keep: number, launch: boolean, land: boolean) => {
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const d = Math.hypot(dx, dy);
      const n = Math.ceil(d / STEP);
      for (let i = 1; i < n; i++) {
        const f = i / n;
        const ramp = Math.min(1, launch ? (f * d) / RAMP : 1, land ? ((1 - f) * d) / RAMP : 1);
        if (h - (f * d) / g < this.ground.at(a.x + dx * f, a.y + dy * f) + keep * ramp) return false;
      }

      return true;
    };

    // The lowest height over a place that is known to reach a landing place, per hour.
    const reserves = new Map<number, number>();
    const hasReserve = (i: number, s: number, h: number) => {
      if (!rules.reserve) return true;
      const key = i * slots + s;
      if (h >= (reserves.get(key) ?? Infinity)) return true;
      const p = places[i];
      const ok = landings.some((l) => {
        const [dx, dy] = [l.x - p.x, l.y - p.y];
        const d = Math.hypot(dx, dy);
        if (d > RESERVE) return false;
        const { g } = glideOn(p, s, dx, dy);
        return g > 0 && h - d / g >= l.height && clear(p, h, l, g, trip.margin, true, true);
      });
      if (ok) reserves.set(key, h);
      return ok;
    };

    interface Hop {
      from: number;
      via: LatLon[];
    }

    interface Layer {
      time: Float64Array;
      prev: Float64Array;
      edge: Int32Array;
    }

    const layers: Layer[] = [];
    const layer = (k: number) =>
      (layers[k] ??= {
        time: new Float64Array(size).fill(Infinity),
        prev: new Float64Array(size).fill(-1),
        edge: new Int32Array(size).fill(-1)
      });
    const hops = new Map<number, Hop>();
    const heap = new Heap<number>();
    const better = (k: number, i: number, t: number) => t < layer(k).time[i];
    const reach = (k: number, i: number, t: number, prev: number, edge: number, hop?: Hop) => {
      if (!better(k, i, t)) return;
      const l = layer(k);
      const code = k * size + i;
      l.time[i] = t;
      l.prev[i] = prev;
      l.edge[i] = edge;
      if (hop) hops.set(code, hop);
      else hops.delete(code);
      heap.push(t, code);
    };

    /** Climbs from `h` at a place and reaches its state in the air. `from` is the launch or the end of the last climb. */
    const climb = (k: number, i: number, h: number, t: number, prev: number, hop: Hop) => {
      const p = places[i];
      const s = slotOf(t);
      if (!flyable(p, s) || !daylight(t, p.node)) return;
      const now = hourAt(p, s)!;
      const rate = now.thermal * LEVELS[level].climb * bandFactor(now.ceiling);
      const end = t + (Math.max(0, topOf(i, s) - h) / rate) * 1000;
      const s2 = slotOf(end);
      if ((s2 !== s && !flyable(p, s2)) || !daylight(end, p.node)) return;
      if (!better(k, N + i * slots + s2, end) || !hasReserve(i, s, h)) return;
      reach(k, N + i * slots + s2, end, prev, -1, hop);
    };

    /** All glides from a point. The wind is that of the last climb. */
    const glide = (at: Spot, h: number, t: number, k: number, prev: number, hop: Hop, last: Place, launch: boolean) => {
      const s = slotOf(hop.from);
      const go = (b: Spot, spare: number) => {
        const [dx, dy] = [b.x - at.x, b.y - at.y];
        const d = Math.hypot(dx, dy);
        // A cheap bound first, no wing glides 40 metres per metre of height.
        if (d < 1 || d > (h - b.height - spare) * 40) return null;
        const { g, v } = glideOn(last, s, dx, dy);
        const height = h - d / g;
        return g > 0 && v > 0 && height >= b.height + spare ? { g, height, t: t + (d / v) * 1000 } : null;
      };

      places.forEach((p, i) => {
        if (launch && p === last) return;
        const r = go(p, margin);
        if (!r) return;
        const s2 = slotOf(r.t);
        // The climb there ends later than the arrival, so this is a safe bound.
        if (s2 >= slots || !better(k, N + i * slots + s2, r.t)) return;
        if (flyable(p, s2) && clear(at, h, p, r.g, margin, launch, false)) climb(k, i, r.height, r.t, prev, hop);
      });

      for (const l of landings) {
        const r = go(l, 0);
        if (!r) continue;
        const down = r.t + ((r.height - l.height) / SPIRAL) * 1000;
        if (!better(k, l.node, down + PACK) || !daylight(down, l.node) || !calm(hourAt(last, slotOf(down)))) continue;
        if (clear(at, h, l, r.g, margin, launch, true)) reach(k, l.node, down + PACK, prev, -1, hop);
      }

      const pass = passes[k];
      if (!pass) return;
      const r = go(pass, margin);
      if (!r || !clear(at, h, pass, r.g, margin, launch, false)) return;
      const { lat, lon } = net.nodes[pass.node];
      glide(pass, r.height, r.t, k + 1, prev, { ...hop, via: [...hop.via, { lat, lon }] }, last, false);
    };

    const begin = walkOn(trip.awake, trip.awake[0].from, 0)!;
    reach(0, this.start, begin, -1, -1);
    for (let top = heap.pop(); top; top = heap.pop()) {
      const { key: t, value: code } = top;
      const k = Math.floor(code / size);
      const i = code % size;
      if (t > layer(k).time[i]) continue;

      if (i >= N) {
        const place = Math.floor((i - N) / slots);
        const s = (i - N) % slots;
        const p = places[place];
        // Waiting in the lift for the next hour can open a glide that is too long now.
        if (flyable(p, s + 1) && daylight(t0 + (s + 1) * HOUR, p.node)) {
          reach(k, i + 1, t0 + (s + 1) * HOUR, code, -1, { from: t, via: [] });
        }

        glide(p, topOf(place, s), t, k, code, { from: t, via: [] }, p, true);
        continue;
      }

      if (k === passes.length && i === this.goal) return { plan: this.trace(layers, hops, code, size) };
      if (passes[k]?.node === i) reach(k + 1, i, t, code, -1);

      for (const e of net.touching[i]) {
        const edge = net.edges[e];
        if (edge.difficulty > rules.difficulty) continue;
        const back = edge.to === i;
        const ms = walkSeconds(edge.distance, net.climb(e, back), trip.speeds) * 1000;
        const end = walkOn(trip.awake, t, ms);
        if (end !== null) reach(k, back ? edge.from : edge.to, end, code, e);
      }

      for (const place of this.placesAt.get(i) ?? []) {
        for (let s = slotOf(t + PACK); s < slots; s++) {
          const at = Math.max(t + PACK, t0 + s * HOUR);
          if (walkOn(trip.awake, at, 0) === at) {
            climb(k, place, places[place].height, at, code, { from: at, via: [] });
          }
        }
      }
    }

    return { failure: 'none' };
  }

  /** The legs of the way that ends at `end`. */
  private trace(
    layers: { time: Float64Array; prev: Float64Array; edge: Int32Array }[],
    hops: Map<number, { from: number; via: LatLon[] }>,
    end: number,
    size: number
  ): TripPlan {
    const { net, trip, places, slots } = this;
    const N = net.nodes.length;
    const steps: { code: number; i: number; t: number; edge: number }[] = [];
    for (let code = end; code >= 0; code = layers[Math.floor(code / size)].prev[code % size]) {
      const l = layers[Math.floor(code / size)];
      steps.unshift({ code, i: code % size, t: l.time[code % size], edge: l.edge[code % size] });
    }

    const at = (node: number): LatLon => ({ lat: net.nodes[node].lat, lon: net.nodes[node].lon });
    const legs: (TripLeg & { climb: Climb })[] = [];
    const none = { ascent: 0, descent: 0 };
    let place = -1;
    let layerOf = 0;
    for (let j = 1; j < steps.length; j++) {
      const [a, b] = [steps[j - 1], steps[j]];
      const k = Math.floor(b.code / size);
      let leg = legs.at(-1);

      if (b.edge >= 0) {
        if (!leg?.walk) {
          leg = { walk: true, from: a.t, to: b.t, line: [at(a.i)], distance: 0, stops: [], climbs: [], climb: none };
          legs.push(leg);
        }

        const back = net.edges[b.edge].from === b.i;
        const line = net.line(b.edge);
        const { ascent, descent } = net.climb(b.edge, back);
        leg.line.push(...(back ? line.reverse() : line).slice(1));
        leg.distance += net.edges[b.edge].distance;
        leg.climb = { ascent: leg.climb.ascent + ascent, descent: leg.climb.descent + descent };
        leg.to = b.t;
      } else if (b.i >= N || a.i >= N) {
        const hop = hops.get(b.code)!;
        if (a.i < N) {
          leg = {
            walk: false,
            from: hop.from,
            to: b.t,
            line: [at(a.i)],
            distance: 0,
            stops: [],
            climbs: [],
            climb: none
          };
          leg.climbs.push(at(a.i));
          legs.push(leg);
        }

        leg = leg!;
        const next = b.i >= N ? Math.floor((b.i - N) / slots) : -1;
        const stops: TaskPoint[] = [...hop.via];
        if (next < 0) stops.push(at(b.i));
        else if (a.i >= N && next !== place) {
          const p = at(places[next].node);
          stops.push(places[next].name ? { ...p, name: places[next].name } : p);
          leg.climbs.push(p);
        }

        leg.line.push(...stops.map(({ lat, lon }) => ({ lat, lon })));
        leg.stops.push(...stops);
        // The time after a landing includes the packing.
        leg.to = next < 0 ? b.t - PACK : b.t;
        place = next;
      } else if (k > layerOf && leg?.walk) {
        // A point to pass on foot.
        leg.stops.push(at(b.i));
      }

      layerOf = k;
    }

    const walk = { distance: 0, climb: none, seconds: 0 };
    let flown = 0;
    let arrival = steps[steps.length - 1].t;
    for (const leg of legs) {
      if (!leg.walk) {
        for (let i = 1; i < leg.line.length; i++) leg.distance += distance(leg.line[i - 1], leg.line[i]);
        flown += leg.distance;
        continue;
      }

      const last = leg.line[leg.line.length - 1];
      const stop = leg.stops.at(-1);
      if (stop?.lat !== last.lat || stop.lon !== last.lon) leg.stops.push(last);
      leg.stops = leg.stops.map((p) => ({ ...p, walk: true }));
      // The times of the edges only pick the way, they add up to more than the time of the whole stretch.
      const seconds = walkSeconds(leg.distance, leg.climb, trip.speeds);
      leg.to = walkOn(trip.awake, leg.from, seconds * 1000) ?? leg.to;
      walk.distance += leg.distance;
      walk.climb = {
        ascent: walk.climb.ascent + leg.climb.ascent,
        descent: walk.climb.descent + leg.climb.descent
      };
      walk.seconds += seconds;
    }

    const last = legs.at(-1);
    if (last) arrival = last.to;
    const onGround = steps.filter((s) => s.i < N);
    const nights = trip.awake
      .filter((w) => w.to < arrival)
      .map((w) => at(onGround.findLast((s) => s.t <= w.to)?.i ?? this.start));

    return {
      legs: legs.map(({ climb: _, ...leg }) => leg),
      arrival,
      walk,
      flown,
      nights
    };
  }
}

/** The plan as route points, from the start of the pilot on. */
export const routeOf = (start: LatLon, plan: TripPlan): TaskPoint[] => [
  { lat: start.lat, lon: start.lon },
  ...plan.legs.flatMap((l) => l.stops)
];

/** The place in `points` for a new point that was dragged off the plan at `grab`. */
export function passIndex(points: readonly LatLon[], plan: TripPlan, grab: LatLon): number {
  const line = plan.legs.flatMap((l) => l.line);
  let near = 0;
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    // The way over the grabbed point is not longer than the part itself when it lies on it.
    const d = distance(a, grab) + distance(grab, b) - distance(a, b);
    if (d < best) [near, best] = [i, d];
  }

  let index = 1;
  let from = 0;
  for (const p of points.slice(1, -1)) {
    const i = line.findIndex((q, j) => j >= from && q.lat === p.lat && q.lon === p.lon);
    if (i < 0 || i >= near) break;
    from = i;
    index++;
  }

  return index;
}
