import type { WingColors, WingKind, WingPattern, WingShape } from './wingModel';

export const DESIGN_VERSION = 1;
export const DESIGN_MAX_BYTES = 4096;
export const DESIGN_MAX_LAYERS = 24;
export const DESIGN_MAX_TEXT_LAYERS = 4;
export const TEXT_MAX_CHARS = 16;
export const TEXT_CHARSET = /^[A-Za-z0-9 .\-!?#&]*$/;
/** Font ids, the files come with the editor. */
export const FONTS = ['sans', 'condensed', 'script', 'block'] as const;
export type FontId = (typeof FONTS)[number];

export const SHAPE_RANGE = { span: [0.5, 2], chord: [0.5, 2], arch: [0, 2] } as const;

export const LAYER_RANGE = { u: [0, 1], v: [0, 1], scale: [0.02, 6], rotation: [-360, 360] } as const;

interface LayerBase {
  surface: 'top' | 'bottom';
  /** Position on the surface, 0..1 across the span and along the chord. */
  u: number;
  v: number;
  scale: number;
  /** Scale of the height for a layer that is stretched, `scale` is then the width. Missing means the same as `scale`. */
  scaleY?: number;
  /** Degrees. */
  rotation: number;
  color: string;
  mirror: boolean;
}

export interface DecalLayer extends LayerBase {
  type: 'decal';
  id: string;
}

export interface TextLayer extends LayerBase {
  type: 'text';
  text: string;
  font: FontId;
}

export type Layer = DecalLayer | TextLayer;

export interface GliderDesign {
  schemaVersion: number;
  kind: WingKind;
  pattern: WingPattern;
  shape: WingShape;
  colors: WingColors;
  /** Bottom to top. */
  layers: Layer[];
  /**
   * Layers of a type this version does not know, as stored. `at` counts the known layers below. They are not drawn
   * and count towards DESIGN_MAX_LAYERS. Save with `serializeDesign`, so that they are not lost.
   */
  unknownLayers?: { at: number; layer: Record<string, unknown> }[];
}

export const DEFAULT_DESIGN: GliderDesign = {
  schemaVersion: DESIGN_VERSION,
  kind: 'paraglider',
  pattern: 'plain',
  shape: { span: 1, chord: 1, arch: 0.5 },
  colors: { main: '#e63946', accent: '#f1faee', detail: '#1d3557' },
  layers: []
};

/** The scale of the height of a layer. */
export const heightScale = (l: Pick<Layer, 'scale' | 'scaleY'>): number => l.scaleY ?? l.scale;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const inRange = (v: unknown, [lo, hi]: readonly [number, number]): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

function parseLayer(raw: unknown): Layer | null {
  if (!isObj(raw)) return null;
  const { type, surface, u, v, scale, scaleY, rotation, color, mirror } = raw;
  if (surface !== 'top' && surface !== 'bottom') return null;

  if (!inRange(u, LAYER_RANGE.u) || !inRange(v, LAYER_RANGE.v)) return null;
  if (!inRange(scale, LAYER_RANGE.scale) || !inRange(rotation, LAYER_RANGE.rotation)) return null;

  if (scaleY !== undefined && !inRange(scaleY, LAYER_RANGE.scale)) return null;
  if (!isHex(color) || typeof mirror !== 'boolean') return null;
  const base: LayerBase = {
    surface,
    u,
    v,
    scale,
    ...(scaleY !== undefined && { scaleY }),
    rotation,
    color,
    mirror
  };

  if (type === 'decal') {
    return typeof raw.id === 'string' && /^[a-z0-9-]{1,32}$/.test(raw.id) ? { ...base, type, id: raw.id } : null;
  }

  if (type === 'text') {
    const { text, font } = raw;
    if (typeof text !== 'string' || text.length === 0 || text.length > TEXT_MAX_CHARS || !TEXT_CHARSET.test(text)) {
      return null;
    }

    return (FONTS as readonly unknown[]).includes(font) ? { ...base, type, text, font: font as FontId } : null;
  }

  return null;
}

function withinSize(raw: unknown): boolean {
  try {
    return new TextEncoder().encode(JSON.stringify(raw)).length <= DESIGN_MAX_BYTES;
  } catch {
    return false;
  }
}

/**
 * Validates a design. Returns null when the wing itself is invalid or a limit is broken.
 * A layer of an unknown type is not drawn, so a newer editor never breaks an older client. A newer
 * `schemaVersion` still renders shape, colors and the layers that this version knows.
 */
export function parseDesign(raw: unknown): GliderDesign | null {
  if (!isObj(raw) || !withinSize(raw)) return null;
  const { schemaVersion, kind, shape, colors, layers } = raw;
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion) || schemaVersion < 1) return null;
  if (kind !== 'paraglider' && kind !== 'hang') return null;
  const pattern = raw.pattern ?? 'plain';
  if (pattern !== 'plain' && pattern !== 'chevron' && pattern !== 'stripes') return null;
  if (!isObj(shape) || !inRange(shape.span, SHAPE_RANGE.span) || !inRange(shape.chord, SHAPE_RANGE.chord)) return null;
  if (!inRange(shape.arch, SHAPE_RANGE.arch)) return null;
  if (!isObj(colors) || !isHex(colors.main) || !isHex(colors.accent) || !isHex(colors.detail)) return null;
  if (!Array.isArray(layers) || layers.length > DESIGN_MAX_LAYERS) return null;

  const out: Layer[] = [];
  const unknownLayers: NonNullable<GliderDesign['unknownLayers']> = [];
  for (const l of layers) {
    const parsed = parseLayer(l);
    // A layer of a type this version has never seen is kept aside, a known type with bad values fails the design.
    if (parsed) out.push(parsed);
    else if (isObj(l) && l.type !== 'decal' && l.type !== 'text') unknownLayers.push({ at: out.length, layer: l });
    else return null;
  }

  if (out.filter((l) => l.type === 'text').length > DESIGN_MAX_TEXT_LAYERS) return null;
  return {
    schemaVersion,
    kind,
    pattern,
    shape: { span: shape.span, chord: shape.chord, arch: shape.arch },
    colors: { main: colors.main, accent: colors.accent, detail: colors.detail },
    layers: out,
    ...(unknownLayers.length && { unknownLayers })
  };
}

/** The design as it is stored, with the unknown layers back between the known ones. */
export function serializeDesign({ unknownLayers = [], layers, ...design }: GliderDesign): Record<string, unknown> {
  const all: unknown[] = [...layers];
  unknownLayers.forEach(({ at, layer }, i) => all.splice(at + i, 0, layer));
  return { ...design, layers: all };
}
