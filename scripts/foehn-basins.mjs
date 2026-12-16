// Regenerates src/lib/plugins/builtin/forecast/watershed.ts, the river basin grid that tells the foehn lee side.
// Run with `node scripts/foehn-basins.mjs <cache dir>` (needs network access, no dependencies).
// Water is routed over Terrarium zoom-9 tiles (about 200 m) with a priority flood from the edge of the area. The
// place where the water of a cell leaves the area tells its river basin, and so the side of the main ridge. Rhone,
// Rhine and the Danube tributaries of the north (Inn, Salzach, Enns) leave to the west, to the north or to the north
// east. Po, Adige, Drau, Mur and Sava leave to the south or to the south east, before they meet a northern river.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { decodePng } from './png.mjs';

const ZOOM = 9;
const TILE = 256;
/** Routed area, widened to whole tiles. It ends before Drau and Mur reach the Danube. */
const AREA = { south: 44.8, north: 48.5, west: 5.8, east: 15.8 };
/** On the east edge, water that leaves north of this latitude belongs to the north side (Danube). */
const EAST_SPLIT = 47.5;
/** Written grid, the latitudes and longitudes of the foehn pairs. */
const GRID = { south: 45.4, north: 48, west: 6.5, east: 14.8, step: 0.01 };
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src/lib/plugins/builtin/forecast/watershed.ts');

const cache = process.argv[2];
if (!cache) throw new Error('usage: node scripts/foehn-basins.mjs <cache dir>');

const world = 2 ** ZOOM * TILE;
const lonToPx = (lon) => ((lon + 180) / 360) * world;
const latToPy = (lat) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * world;
};

const xMin = Math.floor(lonToPx(AREA.west) / TILE);
const xMax = Math.floor(lonToPx(AREA.east) / TILE);
const yMin = Math.floor(latToPy(AREA.north) / TILE);
const yMax = Math.floor(latToPy(AREA.south) / TILE);
const width = (xMax - xMin + 1) * TILE;
const height = (yMax - yMin + 1) * TILE;
const size = width * height;
const heights = new Float32Array(size);

async function load(x, y) {
  const file = join(cache, `${ZOOM}-${x}-${y}.png`);
  if (!existsSync(file)) {
    const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${x}/${y}.png`);
    if (!res.ok) throw new Error(`tile ${x}/${y} HTTP ${res.status}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }

  const { bpp, pixels } = decodePng(readFileSync(file));
  for (let row = 0; row < TILE; row++) {
    for (let col = 0; col < TILE; col++) {
      const i = (row * TILE + col) * bpp;
      heights[((y - yMin) * TILE + row) * width + (x - xMin) * TILE + col] =
        pixels[i] * 256 + pixels[i + 1] + pixels[i + 2] / 256 - 32768;
    }
  }
}

for (let x = xMin; x <= xMax; x++) {
  await Promise.all(Array.from({ length: yMax - yMin + 1 }, (_, i) => load(x, yMin + i)));
}

// Priority flood: take the lowest open cell, and let its closed neighbours drain into it.
const heap = [];
const push = (level, cell) => {
  let i = heap.length;
  while (i > 0) {
    const up = (i - 1) >> 1;
    if (heap[up][0] <= level) break;
    heap[i] = heap[up];
    i = up;
  }

  heap[i] = [level, cell];
};

const pop = () => {
  const top = heap[0];
  const last = heap.pop();
  if (heap.length) {
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= heap.length) break;
      if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
      if (heap[c][0] >= last[0]) break;
      heap[i] = heap[c];
      i = c;
    }

    heap[i] = last;
  }

  return top;
};

const splitY = latToPy(EAST_SPLIT) - yMin * TILE;
const NORTH = 1;
const SOUTH = 2;
// 0 is not reached yet.
const sides = new Uint8Array(size);
for (let i = 0; i < size; i++) {
  const x = i % width;
  const y = (i - x) / width;
  if (x !== 0 && x !== width - 1 && y !== 0 && y !== height - 1) continue;
  const north = y === 0 || (y !== height - 1 && (x === 0 || y < splitY));
  sides[i] = north ? NORTH : SOUTH;
  push(heights[i], i);
}

while (heap.length) {
  const [level, cell] = pop();
  const x = cell % width;
  const y = (cell - x) / width;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
      const next = cell + dy * width + dx;
      if (sides[next]) continue;
      sides[next] = sides[cell];
      push(Math.max(level, heights[next]), next);
    }
  }
}

const rowCount = Math.round((GRID.north - GRID.south) / GRID.step);
const colCount = Math.round((GRID.east - GRID.west) / GRID.step);
const rows = [];
for (let row = 0; row < rowCount; row++) {
  const lat = GRID.south + (row + 0.5) * GRID.step;
  const y = Math.floor(latToPy(lat)) - yMin * TILE;
  const runs = [];
  let side = SOUTH;
  let run = 0;
  for (let col = 0; col < colCount; col++) {
    const x = Math.floor(lonToPx(GRID.west + (col + 0.5) * GRID.step)) - xMin * TILE;
    if (sides[y * width + x] !== side) {
      runs.push(run);
      side = sides[y * width + x];
      run = 0;
    }

    run++;
  }

  rows.push([...runs, run].join(' '));
}

const out = `// Generated by scripts/foehn-basins.mjs, do not edit.
// Side of the main Alpine ridge by river basin, computed from the AWS Terrarium elevation tiles.
// Terrain: Mapzen, AWS Terrain Tiles

/** South west corner and cell size of the grid, in degrees. */
export const WEST = ${GRID.west};
export const SOUTH = ${GRID.south};
export const STEP = ${GRID.step};

/**
 * One row of cells per entry, from south to north. A row is cell counts from west to east, in turns for the south and
 * the north side. It starts with the south side, so the first count can be 0.
 */
export const ROWS = [
${rows.map((r) => `  '${r}'`).join(',\n')}
];
`;
writeFileSync(OUT, out);
console.log(`wrote ${OUT}: ${rowCount} x ${colCount}, ${out.length} bytes`);
