import { DECALS } from './decals';
import { type GliderDesign, heightScale, type Layer } from './design';
import { FONT_FAMILY } from './fonts';
import { ATLAS_WING_V, LOWER_SHADE_FACTOR, patternRole, WING_SPAN_CELLS, wingRows } from './wingModel';

/** The part of CanvasRenderingContext2D the painter uses, so tests and workers can pass a stand in. */
export interface PaintContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  fillRect(x: number, y: number, w: number, h: number): void;
  fill(path: Path2D): void;
  fillText(text: string, x: number, y: number): void;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  scale(x: number, y: number): void;
}

/** Atlas size in pixels. The upper surface takes the left half, the lower one the right half, a solid strip sits below. */
export const ATLAS_WIDTH = 1024;
export const ATLAS_HEIGHT = 512;

const shade = (hex: string, k: number) =>
  `rgb(${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k)).join(',')})`;

function paintLayer(ctx: PaintContext, layer: Layer) {
  // An id that this version does not know is skipped.
  if (layer.type === 'decal' && !DECALS[layer.id]) return;
  const half = ATLAS_WIDTH / 2;
  const wingH = ATLAS_HEIGHT * ATLAS_WING_V;
  const draw = (mirror: boolean) => {
    const u = mirror ? 1 - layer.u : layer.u;
    ctx.save();
    ctx.translate((layer.surface === 'top' ? 0 : half) + u * half, layer.v * wingH);
    ctx.rotate(((mirror ? -layer.rotation : layer.rotation) * Math.PI) / 180);
    // Atlas x runs right to left seen from above, so text flips by surface and never by copy.
    const flip = layer.type === 'text' ? layer.surface === 'top' : mirror;
    ctx.scale(flip ? -layer.scale : layer.scale, heightScale(layer));
    ctx.fillStyle = layer.color;
    if (layer.type === 'decal') {
      ctx.fill(new Path2D(DECALS[layer.id]));
    } else {
      const { bundled, fallback } = FONT_FAMILY[layer.font];
      ctx.font = `64px ${bundled}, ${fallback}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(layer.text, 0, 0);
    }

    ctx.restore();
  };

  draw(false);
  if (layer.mirror) draw(true);
}

/** Paints the base pattern and the layers of a design on an ATLAS_WIDTH by ATLAS_HEIGHT surface. */
export function paintAtlas(ctx: PaintContext, design: GliderDesign): void {
  const { colors, pattern, kind } = design;
  const half = ATLAS_WIDTH / 2;
  const rows = wingRows(kind);
  const wingH = ATLAS_HEIGHT * ATLAS_WING_V;
  ctx.fillStyle = colors.detail;
  ctx.fillRect(0, 0, ATLAS_WIDTH, ATLAS_HEIGHT);
  for (const upper of [true, false]) {
    for (let i = 0; i < WING_SPAN_CELLS; i++) {
      for (let r = 0; r < rows.length - 1; r++) {
        const role = patternRole(pattern, -1 + (2 * (i + 0.5)) / WING_SPAN_CELLS, (rows[r] + rows[r + 1]) / 2);
        ctx.fillStyle = upper ? colors[role] : shade(colors[role], LOWER_SHADE_FACTOR);
        const x = (upper ? 0 : half) + (i * half) / WING_SPAN_CELLS;
        // One pixel more than the cell, so rounding leaves no seam.
        ctx.fillRect(x, rows[r] * wingH, half / WING_SPAN_CELLS + 1, (rows[r + 1] - rows[r]) * wingH + 1);
      }
    }
  }

  for (const layer of design.layers) paintLayer(ctx, layer);
}
