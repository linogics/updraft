import type { GlideParams } from '#lib/domain/glide';

/** The five numbers a pilot knows about a wing, and the stall speed. Speeds in m/s, sink as a positive m/s. */
export interface Polar {
  vMinSink: number;
  minSink: number;
  vBestGlide: number;
  /** Still-air glide ratio at `vBestGlide`. */
  bestGlide: number;
  vTop: number;
  /** Optional, shapes the curve below minimum sink. */
  vStall?: number;
}

const POLAR_KEYS = ['vMinSink', 'minSink', 'vBestGlide', 'bestGlide', 'vTop'] as const;

/** Whether the numbers make a curve: positive, speeds in order, more sink at best glide than at minimum sink, and a stall speed below that of minimum sink. */
export function validPolar(p: Polar): boolean {
  return (
    POLAR_KEYS.every((k) => Number.isFinite(p[k]) && p[k] > 0) &&
    p.vMinSink < p.vBestGlide &&
    p.vBestGlide < p.vTop &&
    p.vBestGlide / p.bestGlide > p.minSink &&
    (p.vStall === undefined || (p.vStall > 0 && p.vStall < p.vMinSink))
  );
}

/**
 * Sink rate in m/s at an airspeed. The curve is the parabola with its vertex at minimum sink that passes through
 * the best glide point. Top speed ends the curve, and faster speeds are clamped to it. With a stall speed the sink
 * rises on top of the parabola below minimum sink, and slower speeds are clamped to the stall.
 * shortcut: the extra sink at the stall is assumed to equal the minimum sink, no pilot knows the real figure.
 */
export function sinkAt(p: Polar, v: number): number {
  const sBest = p.vBestGlide / p.bestGlide;
  const k = (sBest - p.minSink) / (p.vBestGlide - p.vMinSink) ** 2;
  const speed = Math.max(Math.min(v, p.vTop), p.vStall ?? -Infinity);
  const stall = p.vStall === undefined ? 0 : Math.max(0, (p.vMinSink - speed) / (p.vMinSink - p.vStall));
  return p.minSink + k * (speed - p.vMinSink) ** 2 + p.minSink * stall ** 3;
}

const STEP = 0.05;

/**
 * The airspeed with the flattest glide over ground against a headwind (negative for a tailwind), and the
 * still-air glide ratio at that speed. With no wind this is the best glide point.
 */
export function bestGlideWithWind(p: Polar, headwind: number): { airspeed: number; ld: number } {
  let best = { airspeed: p.vBestGlide, ld: p.bestGlide };
  let bestGround = -Infinity;
  for (let v = p.vMinSink; v <= p.vTop + 1e-9; v += STEP) {
    const ground = (v - headwind) / sinkAt(p, v);
    if (ground > bestGround) {
      bestGround = ground;
      best = { airspeed: v, ld: v / sinkAt(p, v) };
    }
  }

  return best;
}

/** The glide inputs for one track: the polar picks the speed to fly against the wind along that track. */
export function paramsOnTrack(p: Polar, track: number, base: GlideParams): GlideParams {
  // The wind blows from `windFrom`, so it is a headwind when that is the direction of flight.
  const headwind = base.windSpeed * Math.cos(((base.windFrom - track) * Math.PI) / 180);
  return { ...base, ...bestGlideWithWind(p, headwind) };
}

/** Points of the curve for drawing, from the stall speed, else minimum sink, to top speed. */
export function polarCurve(p: Polar, n = 40): { v: number; sink: number }[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const from = p.vStall ?? p.vMinSink;
    const v = from + ((p.vTop - from) * i) / n;
    return { v, sink: sinkAt(p, v) };
  });
}
