import type { PhaseKind } from '@linogics/updraft-analysis/domain/model';

// Categorical order validated for the dark UI surface (dataviz reference palette, dark steps).
const PILOT_PALETTE = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'];

export function pilotColor(index: number): string {
  return PILOT_PALETTE[index % PILOT_PALETTE.length];
}

const PHASE_COLORS: Record<PhaseKind, string> = {
  thermalling: '#d95926',
  gliding: '#3987e5',
  searching: '#a0a0a0'
};

export function phaseColor(kind: PhaseKind): string {
  return PHASE_COLORS[kind];
}

/** Vario range mapped onto the full colour scale, m/s. */
const VARIO_LIMIT = 5;
const NEUTRAL: [number, number, number] = [0xe5, 0xe5, 0xe5];
const CLIMB: [number, number, number] = [0xe6, 0x67, 0x67];
const SINK: [number, number, number] = [0x39, 0x87, 0xe5];

function hex([r, g, b]: [number, number, number]): string {
  return '#' + [r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('');
}

/**
 * Diverging scale: sink blue, neutral grey at 0, climb red. Clamped at min and max, each side
 * has its own range so an uneven range still puts 0 in the middle of the colours.
 */
export function varioColor(vario: number, min = -VARIO_LIMIT, max = VARIO_LIMIT): string {
  const k = vario >= 0 ? Math.min(1, vario / max) : -Math.min(1, vario / min);
  const end = k >= 0 ? CLIMB : SINK;
  const a = Math.abs(k);
  return hex([0, 1, 2].map((c) => NEUTRAL[c] + (end[c] - NEUTRAL[c]) * a) as [number, number, number]);
}

// Viridis-like, lifted at the dark end so the low values stay visible on map and terrain.
// Lightness rises steadily from blue to yellow, so the order reads without a legend too.
const SEQUENTIAL: [number, number, number][] = [
  [0x5e, 0x6f, 0xe0],
  [0x2e, 0x90, 0xb5],
  [0x22, 0xb0, 0x8a],
  [0x8b, 0xd6, 0x46],
  [0xfd, 0xe7, 0x25]
];

/** Sequential scale for k from 0 (low) to 1 (high), clamped. */
export function sequentialColor(k: number): string {
  const x = Math.max(0, Math.min(1, k)) * (SEQUENTIAL.length - 1);
  const i = Math.min(SEQUENTIAL.length - 2, Math.floor(x));
  const a = x - i;
  return hex(
    [0, 1, 2].map((c) => SEQUENTIAL[i][c] + (SEQUENTIAL[i + 1][c] - SEQUENTIAL[i][c]) * a) as [number, number, number]
  );
}

/** Track colour where a mode has no value: no ground heights yet, circling in glide ratio. */
export const NO_VALUE_COLOR = '#808080';
