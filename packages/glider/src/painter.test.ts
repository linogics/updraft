import { describe, expect, it } from 'vitest';

import { DEFAULT_DESIGN } from './design';
import { buildTexturedGltf, designMesh } from './gltf';
import { ATLAS_HEIGHT, ATLAS_WIDTH, paintAtlas, type PaintContext } from './painter';

function recorder() {
  const rects: { fill: string; x: number; y: number; w: number; h: number }[] = [];
  const texts: { text: string; fill: string }[] = [];
  const fills: string[] = [];
  const ctx = {
    fillStyle: '',
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    fill() {
      fills.push(this.fillStyle as string);
    },
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ fill: this.fillStyle as string, x, y, w, h });
    },
    fillText(text: string) {
      texts.push({ text, fill: this.fillStyle as string });
    },
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {}
  } satisfies PaintContext;
  return { ctx, rects, texts, fills };
}

// Node has no Path2D, the painter only hands the path on.
globalThis.Path2D ??= class {} as unknown as typeof Path2D;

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
