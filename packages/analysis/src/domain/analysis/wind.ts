import { bearing, distance } from '../geo.ts';
import type { Fix, FlightWind, Thermal, WindBand, WindSample } from '../model.ts';
import { circles } from './circles.ts';
import type { Transition } from './transitions.ts';

const M_PER_DEG = 111_320;
const RAD = Math.PI / 180;
/** Height band of the wind profile, metres. */
const BAND = 250;
const MIN_FIXES = 8;
/** A full turn that takes longer is not a clean thermal circle, seconds. */
const MAX_CIRCLE_SECONDS = 60;
/** Plausible airspeed of a paraglider or hang glider in a turn, m/s. */
const MIN_AIRSPEED = 5;
const MAX_AIRSPEED = 30;
const MIN_QUALITY = 0.8;
/** A sample further away in time says little about a glide, ms. */
const MAX_SAMPLE_AGE = 60 * 60 * 1000;

export interface Vec {
  x: number;
  y: number;
}

/** Ground velocity at fix i (m/s east, north) from its neighbours. */
export function velocity(fixes: Fix[], i: number): Vec | null {
  const a = fixes[Math.max(0, i - 1)];
  const b = fixes[Math.min(fixes.length - 1, i + 1)];
  const dt = (b.t - a.t) / 1000;
  if (dt <= 0) return null;
  const x = (b.lon - a.lon) * M_PER_DEG * Math.cos(a.lat * RAD);
  const y = (b.lat - a.lat) * M_PER_DEG;
  return { x: x / dt, y: y / dt };
}

/**
 * Least squares circle through the points (Kasa fit). In a turn at steady airspeed the ground
 * velocities lie on a circle: its centre is the wind, its radius the airspeed.
 */
export function fitCircle(pts: Vec[]): { c: Vec; r: number; rms: number } | null {
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p.x, 0) / n;
  const my = pts.reduce((s, p) => s + p.y, 0) / n;
  let suu = 0;
  let svv = 0;
  let suv = 0;
  let suuu = 0;
  let svvv = 0;
  let suvv = 0;
  let svuu = 0;
  for (const p of pts) {
    const u = p.x - mx;
    const v = p.y - my;
    suu += u * u;
    svv += v * v;
    suv += u * v;
    suuu += u * u * u;
    svvv += v * v * v;
    suvv += u * v * v;
    svuu += v * u * u;
  }

  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-9) return null;
  const bu = (suuu + suvv) / 2;
  const bv = (svvv + svuu) / 2;
  const uc = (bu * svv - bv * suv) / det;
  const vc = (bv * suu - bu * suv) / det;
  const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / n);
  const c = { x: uc + mx, y: vc + my };
  const rms = Math.sqrt(pts.reduce((s, p) => s + (Math.hypot(p.x - c.x, p.y - c.y) - r) ** 2, 0) / n);
  return { c, r, rms };
}

/** Vector (m/s east, north) the wind blows toward, from a speed and the direction it comes from. */
export function windVector(w: { speed: number; direction: number }): Vec {
  return { x: -w.speed * Math.sin(w.direction * RAD), y: -w.speed * Math.cos(w.direction * RAD) };
}

/** The sample nearest to time t, or null when none lies within an hour. */
export function nearestSample(samples: WindSample[], t: number): WindSample | null {
  if (!samples.length) return null;
  const s = samples.reduce((best, x) => (Math.abs(x.t - t) < Math.abs(best.t - t) ? x : best));
  return Math.abs(s.t - t) > MAX_SAMPLE_AGE ? null : s;
}

/** Wind vector toward (east, north) as a speed and the direction it comes from. */
function polar(v: Vec) {
  return { speed: Math.hypot(v.x, v.y), direction: (Math.atan2(-v.x, -v.y) / RAD + 360) % 360 };
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Component-wise median, robust against single bad circles. */
function medianWind(vs: Vec[]) {
  return polar({ x: median(vs.map((v) => v.x)), y: median(vs.map((v) => v.y)) });
}

/** Wind from the drift of each clean circle of the climbs, plus a profile in height bands. */
export function estimateWind(fixes: Fix[], heading: number[], thermals: Thermal[]): FlightWind {
  const samples: (WindSample & { v: Vec })[] = [];
  for (const th of thermals) {
    for (const { start, end } of circles(heading, th)) {
      if (end - start + 1 < MIN_FIXES) continue;
      if ((fixes[end].t - fixes[start].t) / 1000 > MAX_CIRCLE_SECONDS) continue;
      const pts: Vec[] = [];
      for (let i = start; i <= end; i++) {
        const v = velocity(fixes, i);
        if (v) pts.push(v);
      }

      const fit = pts.length >= MIN_FIXES ? fitCircle(pts) : null;
      if (!fit || fit.r < MIN_AIRSPEED || fit.r > MAX_AIRSPEED) continue;
      const quality = Math.max(0, 1 - fit.rms / fit.r);
      const wind = polar(fit.c);
      // Negated so a NaN from a broken fix fails too.
      if (!(quality >= MIN_QUALITY && wind.speed < fit.r)) continue;
      let alt = 0;
      for (let i = start; i <= end; i++) alt += fixes[i].alt;
      samples.push({
        t: (fixes[start].t + fixes[end].t) / 2,
        alt: alt / (end - start + 1),
        ...wind,
        quality,
        v: fit.c
      });
    }
  }

  const bands = new Map<number, Vec[]>();
  for (const s of samples) {
    const b = Math.floor(s.alt / BAND) * BAND;
    bands.set(b, [...(bands.get(b) ?? []), s.v]);
  }

  const profile: WindBand[] = [...bands]
    .sort(([a], [b]) => a - b)
    .map(([alt, vs]) => ({ alt, ...medianWind(vs), count: vs.length }));

  return {
    samples: samples.map(({ v: _, ...s }) => s),
    profile,
    average: samples.length ? medianWind(samples.map((s) => s.v)) : null
  };
}

/**
 * Wind component along a transition from the sample nearest in time, m/s.
 * Positive is a tailwind. Null without a sample within an hour or without a direction of travel.
 */
export function tailwind(samples: WindSample[], fixes: Fix[], t: Transition): number | null {
  const a = fixes[t.start];
  const b = fixes[t.end];
  const s = nearestSample(samples, (a.t + b.t) / 2);
  if (!s || distance(a, b) < 1) return null;
  // The wind blows toward direction + 180.
  return s.speed * Math.cos((s.direction + 180 - bearing(a, b)) * RAD);
}
