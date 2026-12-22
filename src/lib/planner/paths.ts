import { distance, type LatLon } from '@linogics/updraft-analysis/domain/geo';

import { type Climb, climbOf, walkSeconds, type WalkSpeeds } from '#lib/domain/walk';
import { groundProfile } from '#lib/map/terrainService';
import type { PathEdge, PathPlace, PathTile, SyncApi } from '#lib/sync/api/http';

/** A point farther from the next path than this is not on the network, in metres. */
export const SNAP_M = 300;
/** Tiles per degree, and tiles per side of one request. */
const PER_DEGREE = 10;
const BLOCK = 5;
/** A leg over more cells than this stays a straight line. */
const MAX_CELLS = 100;

/** A min heap of values by a number. */
export class Heap<T> {
  private items: { key: number; value: T }[] = [];

  push(key: number, value: T) {
    const a = this.items;
    let i = a.push({ key, value }) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (a[up].key <= key) break;
      a[i] = a[up];
      i = up;
    }

    a[i] = { key, value };
  }

  pop(): { key: number; value: T } | undefined {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (!a.length || !last) return top;

    let i = 0;
    for (;;) {
      let next = 2 * i + 1;
      if (next >= a.length) break;
      if (next + 1 < a.length && a[next + 1].key < a[next].key) next++;
      if (a[next].key >= last.key) break;
      a[i] = a[next];
      i = next;
    }

    a[i] = last;
    return top;
  }
}

/** A way on foot. `line` runs from the start to the end with both of them. */
export interface WalkPath {
  line: LatLon[];
  distance: number;
  climb: Climb;
}

/** A point on an edge. `share` is the part of the edge before it, `after` the index of the line part it lies on. */
interface Snap {
  edge: number;
  after: number;
  share: number;
  point: LatLon;
  off: number;
}

/** The nearest point to `p` on the line from `a` to `b`, `f` is its place from 0 to 1. Flat, for short lines. */
function project(p: LatLon, a: LatLon, b: LatLon): { f: number; point: LatLon } {
  const k = Math.cos((p.lat * Math.PI) / 180);
  const [bx, by] = [(b.lon - a.lon) * k, b.lat - a.lat];
  const [px, py] = [(p.lon - a.lon) * k, p.lat - a.lat];
  const l = bx * bx + by * by;
  const f = l ? Math.min(1, Math.max(0, (px * bx + py * by) / l)) : 0;
  return { f, point: { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f } };
}

/** The walking network of some tiles, joined at the nodes they share. */
export class PathNetwork {
  readonly nodes: { lat: number; lon: number; height: number }[] = [];
  /** `from` and `to` are indexes into `nodes`. */
  readonly edges: PathEdge[] = [];
  readonly places: PathPlace[] = [];
  /** Per node the edges that touch it. */
  readonly touching: number[][] = [];

  constructor(tiles: readonly PathTile[]) {
    const index = new Map<number, number>();
    for (const t of tiles) {
      const local = t.nodes.map(({ id, ...node }) => {
        let i = index.get(id);
        if (i === undefined) {
          i = this.nodes.push(node) - 1;
          this.touching.push([]);
          index.set(id, i);
        }

        return i;
      });

      for (const e of t.edges) {
        const edge = { ...e, from: local[e.from], to: local[e.to] };
        const i = this.edges.push(edge) - 1;
        this.touching[edge.from].push(i);
        this.touching[edge.to].push(i);
      }

      for (const p of t.places) this.places.push({ ...p, node: local[p.node] });
    }
  }

  /** The whole line of an edge with both nodes. */
  line(edge: number): LatLon[] {
    const { from, to, line } = this.edges[edge];
    return [this.nodes[from], ...line, this.nodes[to]].map(({ lat, lon }) => ({ lat, lon }));
  }

  /** Per node the number of nodes it is joined with, over any way. */
  private islands(): Uint32Array {
    const size = new Uint32Array(this.nodes.length);
    for (let i = 0; i < size.length; i++) {
      if (size[i]) continue;
      const found = [i];
      size[i] = 1;
      for (const n of found) {
        for (const e of this.touching[n]) {
          const { from, to } = this.edges[e];
          const other = from === n ? to : from;
          if (!size[other]) size[other] = found.push(other);
        }
      }

      for (const n of found) size[n] = found.length;
    }

    return size;
  }

  private size: Uint32Array | undefined;
  /** A path on a smaller island leads nowhere, such as one around a building, so no point goes on it. */
  private least = 0;

  private snap(p: LatLon): Snap | null {
    if (!this.size) {
      this.size = this.islands();
      this.least = Math.min(100, this.size.reduce((a, b) => Math.max(a, b), 0) / 100);
    }

    let best: Snap | null = null;
    // Degrees around `p` that hold every point in reach.
    const dLat = SNAP_M / 111_000;
    const dLon = dLat / Math.cos((p.lat * Math.PI) / 180);
    for (let edge = 0; edge < this.edges.length; edge++) {
      const { from, to } = this.edges[edge];
      // A node that was attached later has no size, the other end of its edge has one.
      if (Math.max(this.size[from] ?? 0, this.size[to] ?? 0) < this.least) continue;
      const line = [this.nodes[from], ...this.edges[edge].line, this.nodes[to]];
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]];
        if (Math.min(a.lat, b.lat) > p.lat + dLat || Math.max(a.lat, b.lat) < p.lat - dLat) continue;
        if (Math.min(a.lon, b.lon) > p.lon + dLon || Math.max(a.lon, b.lon) < p.lon - dLon) continue;
        const { point } = project(p, a, b);
        const off = distance(p, point);
        if (off <= SNAP_M && off < (best?.off ?? Infinity)) best = { edge, after: i - 1, share: 0, point, off };
      }
    }

    if (!best) return null;
    const line = this.line(best.edge);
    const parts = line.slice(1).map((q, i) => distance(line[i], q));
    const total = parts.reduce((a, b) => a + b, 0);
    const before = parts.slice(0, best.after).reduce((a, b) => a + b, 0) + distance(line[best.after], best.point);
    return { ...best, share: total ? Math.min(1, before / total) : 0 };
  }

  /**
   * Adds `p` as a node of its own and returns its index. The nearest edge in reach is split there. Without one the
   * node stands alone and `joined` is false.
   */
  attach(p: LatLon, heightAt: (p: LatLon) => number): { node: number; joined: boolean } {
    const s = this.snap(p);
    const height = heightAt(p);
    const node = this.nodes.push({ lat: p.lat, lon: p.lon, height }) - 1;
    this.touching.push([]);
    if (!s) return { node, joined: false };

    const old = this.edges[s.edge];
    const rise = height - heightAt(s.point);
    const up = rise > 0 ? rise : 0;
    const down = rise < 0 ? -rise : 0;
    /** `share` of the edge and the bit between the path and `p`, which goes up by `more` and down by `less`. */
    const part = (share: number, more: number, less: number) => ({
      ...old,
      distance: old.distance * share + s.off,
      ascent: old.ascent * share + more,
      descent: old.descent * share + less,
      // At an end of the edge nothing of it is walked, so its difficulty does not count.
      difficulty: old.distance * share < 1 ? 0 : old.difficulty
    });
    this.edges[s.edge] = { ...part(s.share, up, down), to: node, line: [...old.line.slice(0, s.after), s.point] };
    const rest =
      this.edges.push({ ...part(1 - s.share, down, up), from: node, line: [s.point, ...old.line.slice(s.after)] }) - 1;
    this.touching[node].push(s.edge, rest);
    this.touching[old.to] = this.touching[old.to].map((e) => (e === s.edge ? rest : e));
    return { node, joined: true };
  }

  /** Metres and climb of an edge, `back` from its end to its start. */
  climb(edge: number, back: boolean): Climb {
    const { ascent, descent } = this.edges[edge];
    return back ? { ascent: descent, descent: ascent } : { ascent, descent };
  }

  /**
   * The fastest way on foot between two points near the network, null when there is none. The time of an edge only
   * picks the way, as walking times do not add up. The two bits between a point and its path are in the line and in
   * the distance, their climb is up to the caller.
   */
  walk(a: LatLon, b: LatLon, speeds: WalkSpeeds): WalkPath | null {
    const [s, t] = [this.snap(a), this.snap(b)];
    if (!s || !t) return null;

    const cost = (edge: number, back: boolean) =>
      walkSeconds(this.edges[edge].distance, this.climb(edge, back), speeds);
    /** The steps of the best way so far to each node. */
    const best = new Map<number, { cost: number; edge: number; prev: number | null }>();
    const heap = new Heap<number>();
    const reach = (node: number, c: number, edge: number, prev: number | null) => {
      if (c >= (best.get(node)?.cost ?? Infinity)) return;
      best.set(node, { cost: c, edge, prev });
      heap.push(c, node);
    };

    const [first, last] = [this.edges[s.edge], this.edges[t.edge]];
    reach(first.from, cost(s.edge, true) * s.share, s.edge, null);
    reach(first.to, cost(s.edge, false) * (1 - s.share), s.edge, null);

    // Without a node in between when both points lie on one edge.
    let end: { cost: number; node: number | null } | null =
      s.edge === t.edge ? { cost: cost(s.edge, t.share < s.share) * Math.abs(t.share - s.share), node: null } : null;

    for (let top = heap.pop(); top; top = heap.pop()) {
      const { key, value: node } = top;
      if (end && key >= end.cost) break;
      if (key > best.get(node)!.cost) continue;

      if (node === last.from) {
        const c = key + cost(t.edge, false) * t.share;
        if (!end || c < end.cost) end = { cost: c, node };
      }

      if (node === last.to) {
        const c = key + cost(t.edge, true) * (1 - t.share);
        if (!end || c < end.cost) end = { cost: c, node };
      }

      for (const i of this.touching[node]) {
        const back = this.edges[i].to === node;
        reach(back ? this.edges[i].from : this.edges[i].to, key + cost(i, back), i, node);
      }
    }

    if (!end) return null;

    const sum: WalkPath = { line: [a], distance: s.off + t.off, climb: { ascent: 0, descent: 0 } };
    const add = (edge: number, back: boolean, share: number, points: LatLon[]) => {
      const { ascent, descent } = this.climb(edge, back);
      sum.distance += this.edges[edge].distance * share;
      sum.climb.ascent += ascent * share;
      sum.climb.descent += descent * share;
      sum.line.push(...points);
    };

    /** The line of an edge from one of its points to one of its nodes. */
    const toNode = (p: Snap, back: boolean) => {
      const line = this.line(p.edge);
      return [p.point, ...(back ? line.slice(0, p.after + 1).reverse() : line.slice(p.after + 1))];
    };

    if (end.node === null) {
      const back = t.share < s.share;
      const line = this.line(s.edge);
      const between = back ? line.slice(t.after + 1, s.after + 1).reverse() : line.slice(s.after + 1, t.after + 1);
      add(s.edge, back, Math.abs(t.share - s.share), [s.point, ...between, t.point]);
    } else {
      const steps: { edge: number; node: number; prev: number }[] = [];
      let node = end.node;
      for (let b = best.get(node)!; b.prev !== null; b = best.get(node)!) {
        steps.unshift({ edge: b.edge, node, prev: b.prev });
        node = b.prev;
      }

      // An edge that starts and ends at one node is left out by the build, so the node tells the direction.
      const back = node === first.from;
      add(s.edge, back, back ? s.share : 1 - s.share, toNode(s, back));
      for (const step of steps) {
        const reverse = this.edges[step.edge].from === step.node;
        const line = this.line(step.edge);
        add(step.edge, reverse, 1, (reverse ? line.reverse() : line).slice(1));
      }

      const fromEnd = end.node === last.to;
      add(t.edge, fromEnd, fromEnd ? 1 - t.share : t.share, toNode(t, !fromEnd).reverse().slice(1));
    }

    sum.line.push(b);
    sum.line = sum.line.filter((p, i, all) => !i || p.lat !== all[i - 1].lat || p.lon !== all[i - 1].lon);
    return sum;
  }
}

const cache = new WeakMap<SyncApi, Map<string, Promise<PathTile | null>>>();

export const cellOf = (deg: number, zero: number) => Math.floor((deg + zero) * PER_DEGREE + 1e-9);

/**
 * The tiles of a box, null for one that the server never prepared. Tiles stay in memory for the session. Null when the
 * box is too large or crosses the antimeridian.
 */
export async function loadTiles(
  api: SyncApi,
  box: { south: number; west: number; north: number; east: number },
  max = MAX_CELLS
): Promise<(PathTile | null)[] | null> {
  const [r0, r1] = [cellOf(box.south, 90), cellOf(box.north, 90)];
  const [c0, c1] = [cellOf(box.west, 180), cellOf(box.east, 180)];
  if (box.west < -180 || box.east >= 180 || (r1 - r0 + 1) * (c1 - c0 + 1) > max) return null;

  const tiles = cache.get(api) ?? new Map<string, Promise<PathTile | null>>();
  cache.set(api, tiles);
  const wanted: Promise<PathTile | null>[] = [];
  for (let r = r0; r <= r1; r += BLOCK) {
    for (let c = c0; c <= c1; c += BLOCK) {
      const cells: { row: number; column: number; key: string }[] = [];
      for (let row = r; row <= Math.min(r1, r + BLOCK - 1); row++) {
        for (let column = c; column <= Math.min(c1, c + BLOCK - 1); column++) {
          cells.push({ row, column, key: `${row}/${column}` });
        }
      }

      const missing = cells.filter((x) => !tiles.has(x.key));
      if (missing.length) {
        const rows = missing.map((x) => x.row);
        const columns = missing.map((x) => x.column);
        const answer = api.getPathNetwork({
          south: Math.min(...rows) / PER_DEGREE - 90,
          north: (Math.max(...rows) + 1) / PER_DEGREE - 90,
          west: Math.min(...columns) / PER_DEGREE - 180,
          east: (Math.max(...columns) + 1) / PER_DEGREE - 180
        });

        for (const x of missing) {
          const tile = answer.then((l) => l.find((t) => t.row === x.row && t.column === x.column) ?? null);
          tiles.set(x.key, tile);
          tile.catch(() => tiles.delete(x.key));
        }
      }

      wanted.push(...cells.map((x) => tiles.get(x.key)!));
    }
  }

  return Promise.all(wanted);
}

/** The result for a walked leg. `line` is null for a straight line over the terrain. */
export interface WalkLeg {
  distance: number;
  climb: Climb;
  line: LatLon[] | null;
}

/** Degrees around a leg that a way may use. */
const DETOUR = 0.05;

/** The way on foot between two points on the paths of the server, null when it has no data or no way there. */
export async function pathBetween(api: SyncApi, a: LatLon, b: LatLon, speeds: WalkSpeeds): Promise<WalkPath | null> {
  const tiles = await loadTiles(api, {
    south: Math.min(a.lat, b.lat) - DETOUR,
    north: Math.max(a.lat, b.lat) + DETOUR,
    west: Math.min(a.lon, b.lon) - DETOUR,
    east: Math.max(a.lon, b.lon) + DETOUR
  });
  const known = tiles?.filter((t) => t !== null) ?? [];
  return known.length ? new PathNetwork(known).walk(a, b, speeds) : null;
}

/** A leg on foot, on the paths of the server or else straight over the terrain. Rejects when the terrain does not load. */
export async function walkLeg(api: SyncApi | null, a: LatLon, b: LatLon, speeds: WalkSpeeds): Promise<WalkLeg> {
  const straight = async (p: LatLon, q: LatLon) => climbOf(await groundProfile(p, q, 100));
  const path = api && (await pathBetween(api, a, b, speeds).catch(() => null));
  if (!path) return { distance: distance(a, b), climb: await straight(a, b), line: null };

  // The path has no climb for the bits from the ends to the network.
  const { line, climb } = path;
  const none = { ascent: 0, descent: 0 };
  const ends = await Promise.all([
    straight(a, line[1]).catch(() => none),
    straight(line[line.length - 2], b).catch(() => none)
  ]);
  return {
    distance: path.distance,
    climb: {
      ascent: climb.ascent + ends[0].ascent + ends[1].ascent,
      descent: climb.descent + ends[0].descent + ends[1].descent
    },
    line
  };
}
