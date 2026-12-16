export type WingPattern = 'plain' | 'chevron' | 'stripes';
export type WingKind = 'paraglider' | 'hang';
export interface WingColors {
  main: string;
  accent: string;
  detail: string;
}

/**
 * Triangle soup in metres at real size. Axes: x left, y up, z forward, the glTF convention.
 * The origin is the pilot, so the wing hangs above it.
 */
export interface WingMesh {
  /** xyz per vertex, three vertices per triangle. */
  positions: Float32Array;
  /** Atlas uv per vertex, see ATLAS_WING_V. The upper surface takes the left half, the lower one the right half. */
  uvs: Float32Array;
  /** sRGB rgb bytes per vertex. */
  colors: Uint8Array;
}

/** Neutral accent and detail for a wing without profile, the pilot colour is the main colour. */
export const fallbackColors = (main: string): WingColors => ({ main, accent: '#e8e8e8', detail: '#333333' });

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as never;

/** Which colour a spot on the surface takes. u is -1..1 across the span, v is 0..1 from front to back. */
export function patternRole(pattern: WingPattern, u: number, v: number): keyof WingColors {
  if (v < 0.12) return 'detail';
  if (pattern === 'chevron') return Math.abs(v - (0.12 + 0.5 * Math.abs(u))) < 0.15 ? 'accent' : 'main';
  if (pattern === 'stripes') return Math.floor(Math.abs(u) * 5) % 2 === 1 ? 'accent' : 'main';
  return 'main';
}

interface Shape {
  /** Half span. */
  half: number;
  /** Front edge z at u. */
  front: (u: number) => number;
  chord: (u: number) => number;
  /** Height of the lower surface at u. arch is 0..1 and 0.5 is the stock curve. */
  height: (u: number, arch: number) => number;
  /** Thickness as a share of the chord. */
  thick: number;
  /** Spanwise cells per half and rows along the chord. */
  rows: number[];
}

const SPAN_CELLS = 10;
const LOWER_SHADE = 0.7;

const SHAPES: Record<WingKind, Shape> = {
  // Arched, tapered canopy, 10 m span, hanging 6.5 m above the pilot.
  paraglider: {
    half: 5,
    front: (u) => 1.3 - 0.9 * u * u,
    chord: (u) => 2.6 - 1.2 * Math.abs(u),
    height: (u, arch) => 6.5 + 3 * arch * (1 - u * u),
    thick: 0.12,
    rows: [0, 0.12, 0.4, 0.7, 1]
  },
  // Delta sail with a nose, 10 m span, the pilot hangs 1.3 m below.
  hang: {
    half: 5,
    front: (u) => 2.5 - 3.9 * Math.abs(u),
    chord: (u) => 3.7 - 2.3 * Math.abs(u),
    height: (u, arch) => 1.3 + 0.8 * arch * Math.abs(u),
    thick: 0.02,
    rows: [0, 0.12, 0.4, 0.7, 1]
  }
};

/** Airfoil section, 0 at both edges and thickest near a quarter of the chord. */
const section = (v: number) => Math.sin(Math.PI * Math.sqrt(v));

/** Share of the atlas height that the wing takes. The strip below is solid detail colour for the pilot and the lines. */
export const ATLAS_WING_V = 0.9;
/** Atlas uv of the solid detail strip. */
const SOLID_UV = [0.25, 0.95];

export interface WingShape {
  /** Scale of the span, 1 is stock. */
  span: number;
  /** Scale of the chord, 1 is stock. */
  chord: number;
  /** Arch of a paraglider or sweep of a hang glider, 0 to 1, 0.5 is stock. */
  arch: number;
}

export const STOCK_SHAPE: WingShape = { span: 1, chord: 1, arch: 0.5 };

/** The rows of the wing cells along the chord, shared by the mesh and the painter. */
export const wingRows = (kind: WingKind): number[] => SHAPES[kind].rows;
export const WING_SPAN_CELLS = SPAN_CELLS;
export const LOWER_SHADE_FACTOR = LOWER_SHADE;

/** Height of the middle of the canopy above the pilot in metres, the pivot of the bank. */
export const canopyHeight = (kind: WingKind, shape: WingShape = STOCK_SHAPE): number =>
  SHAPES[kind].height(0, shape.arch);

/** Builds the model for a wing. Both surfaces carry the pattern, the lower one is darker. */
export function buildWingMesh(
  kind: WingKind,
  colors: WingColors,
  pattern: WingPattern = 'plain',
  shape: WingShape = STOCK_SHAPE
): WingMesh {
  const pos: number[] = [];
  const col: number[] = [];
  const uvs: number[] = [];
  const tri = (a: number[], b: number[], c: number[], color: number[], ua = SOLID_UV, ub = SOLID_UV, uc = SOLID_UV) => {
    pos.push(...a, ...b, ...c);
    col.push(...color, ...color, ...color);
    uvs.push(...ua, ...ub, ...uc);
  };

  const quad = (
    a: number[],
    b: number[],
    c: number[],
    d: number[],
    color: number[],
    ua?: number[],
    ub?: number[],
    uc?: number[],
    ud?: number[]
  ) => {
    tri(a, b, c, color, ua, ub, uc);
    tri(a, c, d, color, ua, uc, ud);
  };

  const rgbs = { main: rgb(colors.main), accent: rgb(colors.accent), detail: rgb(colors.detail) };
  const s = SHAPES[kind];
  const point = (i: number, v: number, upper: boolean) => {
    const u = -1 + (2 * i) / SPAN_CELLS;
    const c = s.chord(u) * shape.chord;
    return [
      u * s.half * shape.span,
      s.height(u, shape.arch) + (upper ? s.thick * c * section(v) : 0),
      s.front(u) * shape.chord - v * c
    ];
  };

  const uv = (i: number, v: number, upper: boolean) => [((upper ? 0 : 1) + i / SPAN_CELLS) / 2, v * ATLAS_WING_V];

  for (let i = 0; i < SPAN_CELLS; i++) {
    for (let r = 0; r < s.rows.length - 1; r++) {
      const [v0, v1] = [s.rows[r], s.rows[r + 1]];
      const role = patternRole(pattern, -1 + (2 * (i + 0.5)) / SPAN_CELLS, (v0 + v1) / 2);
      for (const upper of [true, false]) {
        const base = rgbs[role];
        const color = upper ? base : base.map((x) => Math.round(x * LOWER_SHADE));
        quad(
          point(i, v0, upper),
          point(i + 1, v0, upper),
          point(i + 1, v1, upper),
          point(i, v1, upper),
          color,
          uv(i, v0, upper),
          uv(i + 1, v0, upper),
          uv(i + 1, v1, upper),
          uv(i, v1, upper)
        );
      }
    }
  }

  // The pilot and the lines, all in the detail colour.
  const dark = rgbs.detail;
  /** A box whose front and back faces may differ in size and place, so torsos and legs taper. */
  const box = (back: number[], front: number[]) => {
    const face = ([z, y, w, h]: number[]) => [
      [w, y - h, z],
      [-w, y - h, z],
      [-w, y + h, z],
      [w, y + h, z]
    ];
    const [b, f] = [face(back), face(front)];
    for (let i = 0; i < 4; i++) quad(b[i], b[(i + 1) % 4], f[(i + 1) % 4], f[i], dark);
    quad(b[0], b[1], b[2], b[3], dark);
    quad(f[0], f[1], f[2], f[3], dark);
  };

  /** A thin sliver, turned so it shows from the front and from the side. */
  const line = (from: number[], to: number[], width = 0.04) =>
    tri(from, [to[0] - width / 2, to[1], to[2] - width / 2], [to[0] + width / 2, to[1], to[2] + width / 2], dark);

  // Each end of a box is [z, centre height, half width, half height].
  if (kind === 'hang') {
    box([-0.9, -0.05, 0.12, 0.08], [0.15, 0, 0.25, 0.18]); // legs
    box([0.15, 0, 0.25, 0.18], [0.55, 0, 0.2, 0.14]); // torso
    box([0.6, 0.08, 0.13, 0.13], [0.85, 0.08, 0.11, 0.11]); // head
    const nose = [0, canopyHeight(kind, shape), 0.2];
    const bar = [-0.65, -0.55, 0.45];
    for (const side of [-1, 1]) {
      const corner = [side * bar[0], bar[1], bar[2]];
      line(nose, corner, 0.08); // control frame
      line([0, nose[1], -0.3], [side * 0.15, 0.1, -0.1]); // hang strap
    }

    line([bar[0], bar[1], bar[2]], [-bar[0], bar[1], bar[2]], 0.08);
    line([-bar[0], bar[1], bar[2]], [bar[0], bar[1], bar[2]], 0.08);
  } else {
    box([-0.35, -0.2, 0.22, 0.25], [0.15, -0.3, 0.25, 0.15]); // seat
    box([-0.3, 0.15, 0.17, 0.3], [0, 0.15, 0.2, 0.3]); // torso
    box([-0.25, 0.65, 0.12, 0.13], [-0.02, 0.65, 0.12, 0.13]); // head
    box([0.15, -0.3, 0.18, 0.1], [0.75, -0.55, 0.12, 0.07]); // legs
    for (const side of [-1, 1]) {
      const riser = [side * 0.3, 0.9, 0];
      line([side * 0.22, 0.25, -0.05], riser, 0.08);
      for (const i of side < 0 ? [1, 3, 5] : [9, 7, 5]) {
        for (const v of [0.12, 0.7]) line(riser, point(i, v, false));
      }
    }
  }

  return { positions: new Float32Array(pos), uvs: new Float32Array(uvs), colors: new Uint8Array(col) };
}

const srgbToLinear = (b: number) => {
  const c = b / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** Minimal glTF 2.0 with the mesh as unlit triangles, positions and colours in one embedded buffer. */
export function buildGltf(mesh: WingMesh) {
  const n = mesh.positions.length / 3;
  const posBytes = new Uint8Array(mesh.positions.buffer, mesh.positions.byteOffset, n * 12);
  // Vertex colours are linear in glTF, the profile colours are sRGB.
  const colBytes = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) colBytes[i * 4 + k] = Math.round(srgbToLinear(mesh.colors[i * 3 + k]) * 255);
    colBytes[i * 4 + 3] = 255;
  }

  const bytes = new Uint8Array(n * 16);
  bytes.set(posBytes, 0);
  bytes.set(colBytes, n * 12);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], mesh.positions[i * 3 + k]);
      max[k] = Math.max(max[k], mesh.positions[i * 3 + k]);
    }
  }

  return {
    asset: { version: '2.0', generator: 'updraft' },
    extensionsUsed: ['KHR_materials_unlit'],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, material: 0, mode: 4 }] }],
    materials: [
      {
        doubleSided: true,
        pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0 },
        extensions: { KHR_materials_unlit: {} }
      }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: n, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5121, normalized: true, count: n, type: 'VEC4' }
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: n * 12, target: 34962 },
      { buffer: 0, byteOffset: n * 12, byteLength: n * 4, target: 34962 }
    ],
    buffers: [{ byteLength: n * 16, uri: `data:application/octet-stream;base64,${btoa(bin)}` }]
  };
}

/** The glTF as a data URI that Cesium loads like a file. */
export const wingModelUri = (kind: WingKind, colors: WingColors, pattern: WingPattern = 'plain'): string =>
  `data:model/gltf+json;base64,${btoa(JSON.stringify(buildGltf(buildWingMesh(kind, colors, pattern))))}`;
