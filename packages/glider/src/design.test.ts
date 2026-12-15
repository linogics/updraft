import { describe, expect, it } from 'vitest';

import { DEFAULT_DESIGN, parseDesign } from './design';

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
    expect(parseDesign({ ...DEFAULT_DESIGN, shape: { span: 1.5, chord: 1, arch: 0.5 } })).toBeNull();
    expect(parseDesign({ ...DEFAULT_DESIGN, colors: { ...DEFAULT_DESIGN.colors, main: 'red' } })).toBeNull();
    expect(parseDesign({ ...DEFAULT_DESIGN, kind: 'kite' })).toBeNull();
    expect(parseDesign(null)).toBeNull();
  });

  it('skips a layer of an unknown type and keeps a newer schema version', () => {
    const d = parseDesign({ ...DEFAULT_DESIGN, schemaVersion: 7, layers: [{ type: 'gradient' }, text] });
    expect(d?.schemaVersion).toBe(7);
    expect(d?.layers).toHaveLength(1);
  });

  it('rejects a known layer with bad values', () => {
    expect(parseDesign({ ...DEFAULT_DESIGN, layers: [{ ...text, text: 'a'.repeat(17) }] })).toBeNull();
    expect(parseDesign({ ...DEFAULT_DESIGN, layers: [{ ...text, text: '<b>' }] })).toBeNull();
    expect(parseDesign({ ...DEFAULT_DESIGN, layers: [{ ...text, font: 'comic' }] })).toBeNull();
    expect(parseDesign({ ...DEFAULT_DESIGN, layers: [{ ...text, u: 2 }] })).toBeNull();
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
