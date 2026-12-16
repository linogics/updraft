import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_DESIGN, type FontId, type GliderDesign, type TextLayer } from './design';
import { type FontLoader, paintWithFonts } from './fonts';

const text = (font: FontId): TextLayer => ({
  type: 'text',
  text: 'GO',
  font,
  surface: 'top',
  u: 0.5,
  v: 0.5,
  scale: 1,
  rotation: 0,
  color: '#ffffff',
  mirror: false
});

const design: GliderDesign = { ...DEFAULT_DESIGN, layers: [text('block'), text('script'), text('block')] };

afterEach(() => vi.useRealTimers());

describe('paintWithFonts', () => {
  it('paints at once and loads nothing without text layers', async () => {
    const load = vi.fn<FontLoader['load']>();
    const paint = vi.fn();
    const done = paintWithFonts(DEFAULT_DESIGN, { load }, paint);
    expect(paint).toHaveBeenCalledTimes(1);
    await done;
    expect(load).not.toHaveBeenCalled();
  });

  it('loads each used font once, then paints', async () => {
    const order: string[] = [];
    const load = vi.fn<FontLoader['load']>(async (font) => order.push(font));
    await paintWithFonts(design, { load }, () => order.push('paint'));
    expect(order).toEqual(['64px "Anton"', '64px "Caveat"', 'paint']);
  });

  it('paints with the fallback when loading fails', async () => {
    const paint = vi.fn();
    await paintWithFonts(design, { load: () => Promise.reject(new Error('offline')) }, paint);
    expect(paint).toHaveBeenCalledTimes(1);
  });

  it('does not wait for slow fonts and paints again when they arrive', async () => {
    vi.useFakeTimers();
    let arrive!: () => void;
    const slow = new Promise<void>((resolve) => (arrive = resolve));
    const paint = vi.fn();
    const done = paintWithFonts(design, { load: () => slow }, paint, 100);
    await vi.advanceTimersByTimeAsync(100);
    await done;
    expect(paint).toHaveBeenCalledTimes(1);
    arrive();
    await vi.advanceTimersByTimeAsync(0);
    expect(paint).toHaveBeenCalledTimes(2);
  });
});
