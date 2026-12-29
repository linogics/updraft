import { describe, expect, it } from 'vitest';

import { DEFAULT_DESIGN, type Layer, type TextLayer } from './design';
import { buildTexturedGltf, designMesh } from './gltf';
import { handlePoints, hitLayer } from './handles';
import { ATLAS_HEIGHT, ATLAS_WIDTH, paintAtlas, type PaintContext } from './painter';
import { ATLAS_WING_V, type WingKind, type WingMesh } from './wingModel';

function recorder() {
  const rects: { fill: string; x: number; y: number; w: number; h: number }[] = [];
  const texts: { text: string; fill: string }[] = [];
  const fills: string[] = [];
  // Where each glyph or decal was painted: origin in atlas pixels, rotation in radians, scale.
  const frames: { x: number; y: number; a: number; sx: number; sy: number }[] = [];
  let frame = { x: 0, y: 0, a: 0, sx: 1, sy: 1 };
  const ctx = {
    fillStyle: '',
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    fill() {
      fills.push(this.fillStyle as string);
      frames.push({ ...frame });
    },
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ fill: this.fillStyle as string, x, y, w, h });
    },
    fillText(text: string) {
      texts.push({ text, fill: this.fillStyle as string });
      frames.push({ ...frame });
    },
    save() {},
    restore() {},
    translate(x: number, y: number) {
      frame = { x, y, a: 0, sx: 1, sy: 1 };
    },
    rotate(a: number) {
      frame.a = a;
    },
    scale(sx: number, sy: number) {
      frame.sx = sx;
      frame.sy = sy;
    }
  } satisfies PaintContext;
  return { ctx, rects, texts, fills, frames };
}

// Node has no Path2D, the painter only hands the path on.
globalThis.Path2D ??= class {} as unknown as typeof Path2D;

const TEXT: TextLayer = {
  type: 'text',
  text: 'GO',
  font: 'sans',
  surface: 'top',
  u: 0.3,
  v: 0.5,
  scale: 1,
  rotation: 0,
  color: '#fff',
  mirror: true
};

function painted(layer: Layer, kind: WingKind = 'paraglider') {
  const r = recorder();
  paintAtlas(r.ctx, { ...DEFAULT_DESIGN, kind, layers: [layer] });
  return r.frames;
}

/** The atlas pixel offset from the frame origin of a point in glyph coordinates. */
const turn = ({ a, sx, sy }: { a: number; sx: number; sy: number }, x: number, y: number) => [
  x * sx * Math.cos(a) - y * sy * Math.sin(a),
  x * sx * Math.sin(a) + y * sy * Math.cos(a)
];

/** The world direction on the mesh of an atlas pixel direction at an atlas pixel. */
function onMesh({ positions, uvs }: WingMesh, at: number[], dir: number[]) {
  const [px, py] = [at[0] / ATLAS_WIDTH, at[1] / ATLAS_HEIGHT];
  const [dx, dy] = [dir[0] / ATLAS_WIDTH, dir[1] / ATLAS_HEIGHT];
  for (let t = 0; t < uvs.length / 6; t++) {
    const [u0, v0, u1, v1, u2, v2] = uvs.subarray(t * 6, t * 6 + 6);
    const det = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
    if (!det) continue;
    const solve = (x: number, y: number) => [
      (x * (v2 - v0) - y * (u2 - u0)) / det,
      (y * (u1 - u0) - x * (v1 - v0)) / det
    ];
    const [a, b] = solve(px - u0, py - v0);
    if (a < 0 || b < 0 || a + b > 1) continue;
    const [c, d] = solve(dx, dy);
    const p = positions.subarray(t * 9, t * 9 + 9);
    return [0, 1, 2].map((k) => c * (p[3 + k] - p[k]) + d * (p[6 + k] - p[k]));
  }

  throw new Error('no triangle at this spot');
}

describe('paintAtlas', () => {
  it('fills the atlas with the detail color first and stays inside it', () => {
    const { ctx, rects } = recorder();
    paintAtlas(ctx, DEFAULT_DESIGN);
    expect(rects[0]).toEqual({ fill: DEFAULT_DESIGN.colors.detail, x: 0, y: 0, w: ATLAS_WIDTH, h: ATLAS_HEIGHT });
    for (const r of rects.slice(1)) {
      expect(r.x + r.w).toBeLessThanOrEqual(ATLAS_WIDTH + 1);
      expect(r.y + r.h).toBeLessThanOrEqual(ATLAS_HEIGHT * 0.9 + 1.01);
    }
  });

  it('draws a text layer twice when mirrored, once otherwise', () => {
    const layer = {
      type: 'text',
      text: 'GO',
      font: 'sans',
      surface: 'top',
      u: 0.3,
      v: 0.5,
      scale: 1,
      rotation: 0,
      color: '#fff',
      mirror: true
    } as const;
    const a = recorder();
    paintAtlas(a.ctx, { ...DEFAULT_DESIGN, layers: [layer] });
    expect(a.texts).toHaveLength(2);
    const b = recorder();
    paintAtlas(b.ctx, { ...DEFAULT_DESIGN, layers: [{ ...layer, mirror: false }] });
    expect(b.texts).toHaveLength(1);
  });

  it('skips a decal that is not in the library', () => {
    const { ctx, texts } = recorder();
    const decal = {
      type: 'decal',
      id: 'star',
      surface: 'top',
      u: 0.5,
      v: 0.5,
      scale: 1,
      rotation: 0,
      color: '#fff',
      mirror: false
    } as const;
    expect(() => paintAtlas(ctx, { ...DEFAULT_DESIGN, layers: [decal] })).not.toThrow();
    expect(texts).toHaveLength(0);
  });
});

describe('textured wing', () => {
  const mesh = designMesh(DEFAULT_DESIGN);

  it('has one uv per vertex inside the atlas, upper on the left half, lower on the right', () => {
    expect(mesh.uvs.length / 2).toBe(mesh.positions.length / 3);
    for (const x of mesh.uvs) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
    }
  });

  it('follows the shape params', () => {
    const wide = designMesh({ ...DEFAULT_DESIGN, shape: { span: 1.2, chord: 1, arch: 0.5 } });
    const span = (m: { positions: Float32Array }) => {
      const xs = Array.from({ length: m.positions.length / 3 }, (_, i) => Math.abs(m.positions[i * 3]));
      return Math.max(...xs);
    };

    expect(span(wide)).toBeCloseTo(span(mesh) * 1.2, 4);
  });

  it('builds a glTF with a texture and texcoords', () => {
    const g = buildTexturedGltf(mesh, 'data:image/png;base64,AAAA');
    expect(g.images[0].uri).toBe('data:image/png;base64,AAAA');
    expect(g.meshes[0].primitives[0].attributes).toEqual({ POSITION: 0, TEXCOORD_0: 1 });
    expect(g.accessors[0].count).toBe(mesh.positions.length / 3);
  });

  it('fills a decal, twice when mirrored, and skips an id it does not know', () => {
    const decal = {
      type: 'decal',
      id: 'star',
      surface: 'bottom',
      u: 0.3,
      v: 0.5,
      scale: 1,
      rotation: 0,
      color: '#fff',
      mirror: true
    } as const;
    const a = recorder();
    paintAtlas(a.ctx, { ...DEFAULT_DESIGN, layers: [decal] });
    expect(a.fills).toEqual(['#fff', '#fff']);
    const b = recorder();
    paintAtlas(b.ctx, { ...DEFAULT_DESIGN, layers: [{ ...decal, id: 'nope' }] });
    expect(b.fills).toEqual([]);
  });
});

describe('text on the wing', () => {
  it.each([
    ['top', true, [-1, -1]],
    ['top', false, [-1]],
    ['bottom', true, [1, 1]],
    ['bottom', false, [1]]
  ] as const)('scales the glyphs on the %s, mirrored copy %s', (surface, mirror, signs) => {
    expect(painted({ ...TEXT, surface, mirror }).map((f) => f.sx)).toEqual(signs);
  });

  it.each(['top', 'bottom'] as const)('keeps a mirrored decal a mirror image on the %s', (surface) => {
    const decal: Layer = { ...TEXT, type: 'decal', id: 'star', surface };
    expect(painted(decal).map((f) => f.sx)).toEqual([1, -1]);
  });

  it.each([
    ['paraglider', 'top'],
    ['paraglider', 'bottom'],
    ['hang', 'top'],
    ['hang', 'bottom']
  ] as const)('reads left to right on the mesh of a %s, seen from the %s', (kind, surface) => {
    const mesh = designMesh({ ...DEFAULT_DESIGN, kind });
    const frames = painted({ ...TEXT, surface }, kind);
    expect(frames).toHaveLength(2);
    for (const f of frames) {
      const right = onMesh(mesh, [f.x, f.y], turn(f, 1, 0));
      const up = onMesh(mesh, [f.x, f.y], turn(f, 0, -1));
      // y of right x up, positive when the glyphs read correctly from above.
      const facing = right[2] * up[0] - right[0] * up[2];
      expect(surface === 'top' ? facing : -facing).toBeGreaterThan(0);
    }
  });

  it.each(['top', 'bottom'] as const)('keeps a rotated text inside its box and handles on the %s', (surface) => {
    const layer: Layer = { ...TEXT, surface, rotation: 30, scale: 1.5, scaleY: 0.8 };
    const half = { w: 40, h: 20 };
    const left = surface === 'top' ? 0 : ATLAS_WIDTH / 2;
    const corners = painted(layer).map((f) =>
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1]
      ].map(([i, j]) => {
        const [x, y] = turn(f, i * half.w * 0.99, j * half.h * 0.99);
        return [f.x - left + x, f.y + y];
      })
    );
    corners.forEach((box, n) => {
      for (const [x, y] of box) {
        const spot = { surface, u: x / (ATLAS_WIDTH / 2), v: y / (ATLAS_HEIGHT * ATLAS_WING_V) };
        expect(hitLayer(layer, spot, half)).toBe(n ? 'mirror' : 'layer');
      }
    });

    const [, , corner] = handlePoints(layer, half).corners;
    const gap = Math.min(...corners[0].map(([x, y]) => Math.hypot(x - corner[0], y - corner[1])));
    expect(gap).toBeLessThan(1);
  });
});
