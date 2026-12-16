import type { FontId, GliderDesign } from './design';

/** The bundled family of each font id, loaded by fonts.css. The fallback after it applies when loading fails. */
export const FONT_FAMILY: Record<FontId, { bundled: string; fallback: string }> = {
  sans: { bundled: '"Sora"', fallback: 'sans-serif' },
  condensed: { bundled: '"Barlow Condensed"', fallback: '"Arial Narrow", sans-serif' },
  script: { bundled: '"Caveat"', fallback: 'cursive' },
  block: { bundled: '"Anton"', fallback: 'Impact, sans-serif' }
};

/** The part of document.fonts that is used. */
export interface FontLoader {
  load(font: string): Promise<unknown>;
}

/**
 * Calls `paint` once the fonts of the text layers are loaded or have failed. Fonts that take longer than `wait` ms do
 * not hold it back, `paint` then runs a second time when they arrive.
 */
export async function paintWithFonts(
  design: GliderDesign,
  fonts: FontLoader,
  paint: () => void,
  wait = 3000
): Promise<void> {
  const used = new Set(design.layers.flatMap((l) => (l.type === 'text' ? [FONT_FAMILY[l.font].bundled] : [])));
  if (!used.size) return paint();

  const loaded = Promise.allSettled([...used].map((family) => fonts.load(`64px ${family}`)));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = await Promise.race([
    loaded.then(() => false),
    new Promise<boolean>((resolve) => (timer = setTimeout(resolve, wait, true)))
  ]);
  clearTimeout(timer);
  paint();
  if (late) void loaded.then(paint);
}
