import type { ColorMode } from '#lib/domain/scene';
import { m } from '#lib/paraglide/messages';

import { phaseColor } from './colors';
import { valueColor } from './trackColors';
import { isValueMode, type Range, type ValueMode } from './trackScale';
import {
  formatAlt,
  formatSpeed,
  formatVario,
  fromAlt,
  fromSpeed,
  fromVario,
  toAlt,
  toSpeed,
  toVario,
  UNIT_LABELS,
  type Units
} from './units';

export type Legend =
  | { kind: 'gradient'; title: string; stops: string[]; labels: [string, string, string] }
  | { kind: 'swatches'; title: string; items: { color: string; label: string }[] };

const LABELS: Record<ColorMode, () => string> = {
  vario: () => m.track_color_vario(),
  altitude: () => m.track_color_altitude(),
  agl: () => m.track_color_agl(),
  speed: () => m.track_color_speed(),
  glide: () => m.track_color_glide(),
  phase: () => m.track_color_phase(),
  climb: () => m.track_color_climb(),
  pilot: () => m.track_color_pilot()
};

export const colorModeLabel = (mode: ColorMode) => LABELS[mode]();

/** Glide ratio as shown to the pilot, for example 12:1. */
export const formatGlide = (ratio: number) => `${Math.round(ratio)}:1`;

/** Conversion between SI and the display unit of a value mode, for the labels and the typed range. */
export function scaleUnit(mode: ValueMode, u: Units) {
  switch (mode) {
    case 'vario':
      return {
        to: (v: number) => toVario(v, u.vario),
        from: (v: number) => fromVario(v, u.vario),
        label: UNIT_LABELS.vario[u.vario]
      };
    case 'speed':
      return {
        to: (v: number) => toSpeed(v, u.speed),
        from: (v: number) => fromSpeed(v, u.speed),
        label: UNIT_LABELS.speed[u.speed]
      };
    case 'glide':
      return { to: (v: number) => v, from: (v: number) => v, label: ':1' };
    default:
      return {
        to: (v: number) => toAlt(v, u.alt),
        from: (v: number) => fromAlt(v, u.alt),
        label: UNIT_LABELS.alt[u.alt]
      };
  }
}

export function formatValue(mode: ValueMode, v: number, u: Units): string {
  switch (mode) {
    case 'vario':
      return formatVario(v, u);
    case 'speed':
      return formatSpeed(v, u);
    case 'glide':
      return formatGlide(v);
    default:
      return formatAlt(v, u);
  }
}

const GRADIENT_STOPS = 8;

/** What the legend of a mode shows, null when a value mode has no range yet. Pilots are capped to keep the box small. */
export function legendOf(
  mode: ColorMode,
  range: Range | null,
  flights: { color: string; source: { pilot: string } }[],
  u: Units
): Legend | null {
  const title = colorModeLabel(mode);
  if (isValueMode(mode)) {
    if (!range) return null;
    const at = (k: number) => range.min + (range.max - range.min) * k;
    return {
      kind: 'gradient',
      title,
      stops: Array.from({ length: GRADIENT_STOPS }, (_, i) => valueColor(mode, at(i / (GRADIENT_STOPS - 1)), range)),
      labels: [formatValue(mode, at(0), u), formatValue(mode, at(0.5), u), formatValue(mode, at(1), u)]
    };
  }

  if (mode === 'pilot') {
    return {
      kind: 'swatches',
      title,
      items: flights.slice(0, 8).map((f) => ({ color: f.color, label: f.source.pilot }))
    };
  }

  return {
    kind: 'swatches',
    title,
    items: [
      { color: phaseColor('thermalling'), label: m.phase_thermalling() },
      { color: phaseColor('gliding'), label: m.phase_gliding() },
      { color: phaseColor('searching'), label: m.phase_searching() }
    ]
  };
}
