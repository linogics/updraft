/** The math of dragging, scaling and turning a layer on the wing. An editor turns pointer positions into spots. */
import { type Layer, LAYER_RANGE } from './design';
import { ATLAS_HEIGHT, ATLAS_WIDTH } from './painter';
import { ATLAS_WING_V } from './wingModel';

/** A point of the wing, in the units of a layer. */
export interface Spot {
  surface: Layer['surface'];
  u: number;
  v: number;
}

/** Half width and height of a layer at scale 1 in atlas pixels. Decals are 50 by 50, text is measured by the editor. */
export interface Half {
  w: number;
  h: number;
}

/** Distance of the rotate handle above the box, atlas pixels. */
const KNOB = 30;

const clamp = (x: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, x));
// A design is limited in bytes, so no long fractions.
const round = (x: number, digits: number) => Math.round(x * 10 ** digits) / 10 ** digits;

/** Atlas pixels of a spot, measured from the left edge of its surface. */
export const spotPoint = ({ u, v }: Pick<Spot, 'u' | 'v'>): [number, number] => [
  (u * ATLAS_WIDTH) / 2,
  v * ATLAS_HEIGHT * ATLAS_WING_V
];

/** Offset of a spot from the middle of the layer, or of its mirrored copy, in atlas pixels. */
function offset(layer: Layer, spot: Spot, mirrored: boolean): [number, number] {
  const [cx, cy] = spotPoint({ u: mirrored ? 1 - layer.u : layer.u, v: layer.v });
  const [x, y] = spotPoint(spot);
  return [x - cx, y - cy];
}

/** Whether a spot is on the layer, on its mirrored copy, or on neither. */
export function hitLayer(layer: Layer, spot: Spot, half: Half): 'layer' | 'mirror' | null {
  if (spot.surface !== layer.surface) return null;

  for (const mirrored of layer.mirror ? [false, true] : [false]) {
    const [x, y] = offset(layer, spot, mirrored);
    const a = ((mirrored ? -layer.rotation : layer.rotation) * Math.PI) / 180;
    const [lx, ly] = [x * Math.cos(a) + y * Math.sin(a), y * Math.cos(a) - x * Math.sin(a)];
    if (Math.abs(lx) <= half.w * layer.scale && Math.abs(ly) <= half.h * layer.scale) {
      return mirrored ? 'mirror' : 'layer';
    }
  }

  return null;
}

/** The place of a layer after a drag from one spot to another. `mirrored` when the mirrored copy is dragged. */
export function dragLayer(layer: Layer, from: Spot, to: Spot, mirrored = false): Spot {
  return {
    surface: to.surface,
    u: round(clamp(layer.u + (mirrored ? from.u - to.u : to.u - from.u), LAYER_RANGE.u), 4),
    v: round(clamp(layer.v + to.v - from.v, LAYER_RANGE.v), 4)
  };
}

/** The scale after the scale handle moved from one spot to another. */
export function scaleLayer(layer: Layer, from: Spot, to: Spot, mirrored = false): number {
  const start = Math.hypot(...offset(layer, from, mirrored));
  if (!start) return layer.scale;
  return round(clamp((layer.scale * Math.hypot(...offset(layer, to, mirrored))) / start, LAYER_RANGE.scale), 3);
}

/** The rotation in degrees, -180 to 180, after the rotate handle moved from one spot to another. */
export function rotateLayer(layer: Layer, from: Spot, to: Spot, mirrored = false): number {
  const angle = (s: Spot) => {
    const [x, y] = offset(layer, s, mirrored);
    return (Math.atan2(y, x) * 180) / Math.PI;
  };

  const turned = layer.rotation + (angle(to) - angle(from)) * (mirrored ? -1 : 1);
  return round(((((turned + 180) % 360) + 360) % 360) - 180, 1);
}

/** Where to draw the scale and rotate handles of a layer, atlas pixels like spotPoint. */
export function handlePoints(layer: Layer, half: Half): { scale: [number, number]; rotate: [number, number] } {
  const [cx, cy] = spotPoint(layer);
  const a = (layer.rotation * Math.PI) / 180;
  const at = (x: number, y: number): [number, number] => [
    cx + x * Math.cos(a) - y * Math.sin(a),
    cy + x * Math.sin(a) + y * Math.cos(a)
  ];
  return {
    scale: at(half.w * layer.scale, half.h * layer.scale),
    rotate: at(0, -half.h * layer.scale - KNOB)
  };
}
