import { describe, expect, it } from 'vitest';

import { DEFAULT_DESIGN, parseDesign, serializeDesign } from './design';

const text = {
  type: 'text',
  text: 'GO 42',
  font: 'block',
  surface: 'top',
  u: 0.5,
  v: 0.5,
  scale: 1,
  rotation: 0,
  color: '#ffffff',
  mirror: true
};

describe('parseDesign', () => {
  it('accepts the default design', () => {
    expect(parseDesign(DEFAULT_DESIGN)).toEqual(DEFAULT_DESIGN);
  });

  it('fills the pattern when missing', () => {
    const { pattern: _, ...raw } = DEFAULT_DESIGN;
    expect(parseDesign(raw)?.pattern).toBe('plain');
  });

  it('rejects a shape out of range, a bad color and a bad kind', () => {
    expect(parseDesign({ ...DEFAULT_DESIGN, shape: { span: 2.1, chord: 1, arch: 0.5 } })).toBeNull();
    expect(parseDesign({ ...DEFAULT_DESIGN, colors: { ...DEFAULT_DESIGN.colors, main: 'red' } })).toBeNull();
    expect(parseDesign({ ...DEFAULT_DESIGN, kind: 'kite' })).toBeNull();
    expect(parseDesign(null)).toBeNull();
  });

  it('skips a layer of an unknown type and keeps a newer schema version', () => {
    const d = parseDesign({ ...DEFAULT_DESIGN, schemaVersion: 7, layers: [{ type: 'gradient' }, text] });
    expect(d?.schemaVersion).toBe(7);
    expect(d?.layers).toHaveLength(1);
  });

  it('takes the wide shapes and a stretched layer', () => {
    const wide = {
      ...DEFAULT_DESIGN,
      shape: { span: 2, chord: 0.5, arch: 2 },
      layers: [{ ...text, scale: 6, scaleY: 0.02 }]
    };
    expect(parseDesign(wide)).toEqual(wide);
    expect(parseDesign({ ...DEFAULT_DESIGN, layers: [{ ...text, scaleY: 6.1 }] })).toBeNull();
    expect(parseDesign({ ...DEFAULT_DESIGN, layers: [text] })?.layers[0]).not.toHaveProperty('scaleY');
  });

  it('rejects a known layer with bad values', () => {
    expect(parseDesign({ ...DEFAULT_DESIGN, layers: [{ ...text, text: 'a'.repeat(17) }] })).toBeNull();
    expect(parseDesign({ ...DEFAULT_DESIGN, layers: [{ ...text, text: '<b>' }] })).toBeNull();
    expect(parseDesign({ ...DEFAULT_DESIGN, layers: [{ ...text, font: 'comic' }] })).toBeNull();
    expect(parseDesign({ ...DEFAULT_DESIGN, layers: [{ ...text, u: 2 }] })).toBeNull();
  });

  it('writes unknown layers back where they were', () => {
    const gradient = { type: 'gradient', stops: 2 };
    const { text: _text, font: _font, ...base } = text;
    const decal = { ...base, type: 'decal', id: 'star' };
    const glow = { type: 'glow' };
    const stored = { ...DEFAULT_DESIGN, schemaVersion: 7, layers: [gradient, text, glow, gradient, decal] };

    const d = parseDesign(stored)!;

    expect(d.layers).toHaveLength(2);
    expect(serializeDesign(d)).toEqual(stored);
    // The editor removed every known layer.
    expect(serializeDesign({ ...d, layers: [] }).layers).toEqual([gradient, glow, gradient]);
    expect(serializeDesign(DEFAULT_DESIGN)).toEqual(DEFAULT_DESIGN);
  });

  it('limits text layers, layers and size', () => {
    expect(parseDesign({ ...DEFAULT_DESIGN, layers: Array(5).fill(text) })).toBeNull();
    const decal = { ...text, type: 'decal', id: 'star' };
    expect(parseDesign({ ...DEFAULT_DESIGN, layers: Array(24).fill(decal) })).not.toBeNull();
    expect(parseDesign({ ...DEFAULT_DESIGN, layers: Array(25).fill(decal) })).toBeNull();
    expect(
      parseDesign({ ...DEFAULT_DESIGN, layers: Array(24).fill({ ...decal, color: '#ffffff', pad: 'x'.repeat(200) }) })
    ).toBeNull();
  });
});
