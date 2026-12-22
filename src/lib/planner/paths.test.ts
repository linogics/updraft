import { distance } from '@linogics/updraft-analysis/domain/geo';
import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_WALK_SPEEDS, walkSeconds } from '#lib/domain/walk';
import type { PathTile, SyncApi } from '#lib/sync/api/http';

import { Heap, loadTiles, pathBetween, PathNetwork } from './paths';

const edge = (
  from: number,
  to: number,
  distance: number,
  ascent = 0,
  descent = 0,
  line: PathTile['edges'][0]['line'] = []
) => ({
  from,
  to,
  distance,
  ascent,
  descent,
  difficulty: 1,
  line
});
const node = (id: number, lat: number, lon: number, height = 1000) => ({ id, lat, lon, height });

/** A square of about 1.1 km. The way over the hill from 1 to 3 is shorter and slower than the one over 4. */
const west: PathTile = {
  row: 1360,
  column: 1870,
  nodes: [node(1, 46.05, 7.08), node(2, 46.06, 7.08, 1900), node(3, 46.06, 7.1), node(4, 46.05, 7.1)],
  edges: [
    edge(0, 1, 1100, 900, 0),
    edge(1, 2, 1500, 0, 900),
    edge(0, 3, 2000, 0, 0, [{ lat: 46.045, lon: 7.09 }]),
    edge(2, 3, 1100)
  ],
  places: [{ kind: 'summit', name: 'Hill', node: 1 }]
};
const east: PathTile = {
  row: 1360,
  column: 1871,
  nodes: [node(3, 46.06, 7.1), node(5, 46.06, 7.15, 1200)],
  edges: [edge(1, 0, 4000, 0, 200)],
  places: []
};
const net = new PathNetwork([west, east]);
const at = (t: PathTile, i: number) => ({ lat: t.nodes[i].lat, lon: t.nodes[i].lon });

describe('Heap', () => {
  it('gives the values in order', () => {
    const heap = new Heap<string>();
    for (const n of [5, 3, 8, 1, 9, 2, 7]) heap.push(n, String(n));
    const out = [];
    for (let x = heap.pop(); x; x = heap.pop()) out.push(x.value);
    expect(out.join('')).toBe('1235789');
  });
});

describe('PathNetwork', () => {
  it('joins tiles at a shared node and keeps the places', () => {
    expect(net.nodes).toHaveLength(5);
    expect(net.places).toEqual([{ kind: 'summit', name: 'Hill', node: 1 }]);
  });

  it('takes the faster way, not the shorter one, and goes on into the next tile', () => {
    const w = net.walk(at(west, 0), at(east, 1), DEFAULT_WALK_SPEEDS)!;
    expect(w.distance).toBeCloseTo(7100, 0);
    expect(w.climb).toEqual({ ascent: 200, descent: 0 });
    expect(w.line).toEqual([at(west, 0), { lat: 46.045, lon: 7.09 }, at(west, 3), at(west, 2), at(east, 1)]);
  });

  it('swaps the climb on the way back', () => {
    const w = net.walk(at(east, 1), at(west, 0), DEFAULT_WALK_SPEEDS)!;
    expect(w.climb).toEqual({ ascent: 0, descent: 200 });
    expect(w.line).toHaveLength(5);
  });

  it('starts in the middle of an edge and counts the bit to it', () => {
    const p = { lat: 46.056, lon: 7.081 };
    const w = net.walk(p, at(west, 1), DEFAULT_WALK_SPEEDS)!;
    const off = distance(p, { lat: 46.056, lon: 7.08 });
    expect(w.distance).toBeCloseTo(440 + off, 0);
    expect(w.climb.ascent).toBeCloseTo(360, 0);
    expect(w.line[0]).toEqual(p);
  });

  it('stays on one edge in both directions', () => {
    const [a, b] = [
      { lat: 46.052, lon: 7.08 },
      { lat: 46.057, lon: 7.08 }
    ];
    expect(net.walk(a, b, DEFAULT_WALK_SPEEDS)).toMatchObject({ line: [a, b], climb: { descent: 0 } });
    const back = net.walk(b, a, DEFAULT_WALK_SPEEDS)!;
    expect(back.distance).toBeCloseTo(550, 0);
    expect(back.climb.descent).toBeCloseTo(450, 0);
  });

  it('knows no way from a point off the network or to another part of it', () => {
    expect(net.walk({ lat: 46.08, lon: 7.08 }, at(west, 1), DEFAULT_WALK_SPEEDS)).toBeNull();
    const split = new PathNetwork([{ ...west, edges: west.edges.slice(0, 1) }, east]);
    expect(split.walk(at(west, 0), at(east, 1), DEFAULT_WALK_SPEEDS)).toBeNull();
  });
});

describe('loadTiles', () => {
  const api = (tiles: PathTile[]) => ({ getPathNetwork: vi.fn(() => Promise.resolve(tiles)) });

  it('asks once per block and tells missing tiles', async () => {
    const a = api([west]);
    const box = { south: 46.01, west: 7.01, north: 46.05, east: 7.65 };
    const tiles = await loadTiles(a as unknown as SyncApi, box);
    expect(tiles?.map((t) => t?.column)).toEqual([1870, ...Array.from({ length: 6 }, () => undefined)]);
    expect(a.getPathNetwork).toHaveBeenCalledTimes(2);
    await loadTiles(a as unknown as SyncApi, box);
    expect(a.getPathNetwork).toHaveBeenCalledTimes(2);
  });

  it('asks again after a failure', async () => {
    const a = api([west]);
    a.getPathNetwork.mockRejectedValueOnce(new Error('offline'));
    const box = { south: 46.01, west: 7.01, north: 46.05, east: 7.05 };
    await expect(loadTiles(a as unknown as SyncApi, box)).rejects.toThrow('offline');
    expect(await loadTiles(a as unknown as SyncApi, box)).toEqual([west]);
  });

  it('asks for nothing when the box is too large', async () => {
    const a = api([]);
    expect(await loadTiles(a as unknown as SyncApi, { south: 45, west: 6, north: 47, east: 8 })).toBeNull();
    expect(a.getPathNetwork).not.toHaveBeenCalled();
  });

  it('finds the way between two points', async () => {
    const w = await pathBetween(api([west, east]) as unknown as SyncApi, at(west, 0), at(west, 3), DEFAULT_WALK_SPEEDS);
    expect(w?.distance).toBe(2000);
    expect(walkSeconds(w!.distance, w!.climb, DEFAULT_WALK_SPEEDS)).toBeCloseTo(1600, 0);
    expect(await pathBetween(api([]) as unknown as SyncApi, at(west, 0), at(west, 3), DEFAULT_WALK_SPEEDS)).toBeNull();
  });
});
