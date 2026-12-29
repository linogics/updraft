/** The math of dragging, scaling and turning a layer on the wing. An editor turns pointer positions into spots. */
import { heightScale, type Layer, LAYER_RANGE } from './design';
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
    if (Math.abs(lx) <= half.w * layer.scale && Math.abs(ly) <= half.h * heightScale(layer)) {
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

/** The corners of the box in reading order before the rotation, as signs of x and y. */
export const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1]
] as const;
export type Corner = 0 | 1 | 2 | 3;

/** Turns an offset by the rotation of the layer, `back` turns it into the frame of the layer. */
function turn(layer: Layer, x: number, y: number, back = false): [number, number] {
  const a = ((back ? -layer.rotation : layer.rotation) * Math.PI) / 180;
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
}

/**
 * The place and size of a layer after one of its corners moved from one spot to another. The opposite corner stays.
 * `keep` holds the aspect ratio.
 */
export function resizeLayer(
  layer: Layer,
  half: Half,
  corner: Corner,
  from: Spot,
  to: Spot,
  keep: boolean
): Required<Pick<Layer, 'u' | 'v' | 'scale' | 'scaleY'>> {
  const [i, j] = CORNERS[corner];
  const [lo, hi] = LAYER_RANGE.scale;
  const [sx, sy] = [layer.scale, heightScale(layer)];
  const [ax, ay] = spotPoint(from);
  const [bx, by] = spotPoint(to);
  const [dx, dy] = turn(layer, bx - ax, by - ay, true);
  // Width and height of the box in its own frame, negative past the opposite corner.
  const [w, h] = [2 * half.w * sx, 2 * half.h * sy];
  const [nw, nh] = [w + i * dx, h + j * dy];

  let [scale, scaleY] = [clamp(nw / (2 * half.w), LAYER_RANGE.scale), clamp(nh / (2 * half.h), LAYER_RANGE.scale)];
  if (keep) {
    const k = clamp((nw * w + nh * h) / (w * w + h * h), [lo / Math.min(sx, sy), hi / Math.max(sx, sy)]);
    [scale, scaleY] = [sx * k, sy * k];
  }

  const [cx, cy] = spotPoint(layer);
  const [mx, my] = turn(layer, i * half.w * (scale - sx), j * half.h * (scaleY - sy));
  const [width, height] = spotPoint({ u: 1, v: 1 });
  return {
    u: round(clamp((cx + mx) / width, LAYER_RANGE.u), 4),
    v: round(clamp((cy + my) / height, LAYER_RANGE.v), 4),
    scale: round(scale, 3),
    scaleY: round(scaleY, 3)
  };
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

/** The corners of a layer and the middle of its top edge, where the rotate handle goes. Atlas pixels like spotPoint. */
export function handlePoints(layer: Layer, half: Half): { corners: [number, number][]; top: [number, number] } {
  const [cx, cy] = spotPoint(layer);
  const [w, h] = [half.w * layer.scale, half.h * heightScale(layer)];
  const at = (x: number, y: number): [number, number] => {
    const [dx, dy] = turn(layer, x, y);
    return [cx + dx, cy + dy];
  };

  return { corners: CORNERS.map(([i, j]) => at(i * w, j * h)), top: at(0, -h) };
}
