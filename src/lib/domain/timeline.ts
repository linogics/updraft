import type { Fix } from '@linogics/updraft-analysis/domain/model';

/** Index of the last fix at or before t (binary search), clamped to the track. */
export function indexAt(fixes: Fix[], t: number): number {
  if (t <= fixes[0].t) return 0;
  let lo = 0;
  let hi = fixes.length - 1;
  if (t >= fixes[hi].t) return hi;

  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (fixes[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }

  return lo;
}

export interface Position {
  lat: number;
  lon: number;
  alt: number;
}

/** Linearly interpolated position at time t, clamped to the first / last fix. */
export function positionAt(fixes: Fix[], t: number): Position {
  const i = indexAt(fixes, t);
  const a = fixes[i];
  const b = fixes[Math.min(i + 1, fixes.length - 1)];
  const k = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
  return {
    lat: a.lat + (b.lat - a.lat) * k,
    lon: a.lon + (b.lon - a.lon) * k,
    alt: a.alt + (b.alt - a.alt) * k
  };
}

export interface ResampledAltitudes {
  /** Unix seconds. */
  x: number[];
  series: (number | null)[][];
}

/**
 * Samples one value per fix (aligned with each track) on one shared time grid so several
 * flights fit a single chart. Values outside a flight's time range are null.
 */
export function resampleSeries(
  tracks: Fix[][],
  values: ArrayLike<number>[],
  stepSeconds: number,
  maxSamples = 5000
): ResampledAltitudes {
  const start = Math.min(...tracks.map((f) => f[0].t));
  const end = Math.max(...tracks.map((f) => f[f.length - 1].t));
  const step = Math.max(stepSeconds * 1000, (end - start) / maxSamples);

  const x: number[] = [];
  for (let t = start; t <= end + 1e-6; t += step) x.push(t / 1000);

  const series = tracks.map((fixes, n) => {
    const first = fixes[0].t;
    const last = fixes[fixes.length - 1].t;
    const v = values[n];
    return x.map((s) => {
      const t = s * 1000;
      if (t < first || t > last) return null;
      const i = indexAt(fixes, t);
      const j = Math.min(i + 1, fixes.length - 1);
      const k = fixes[j].t > fixes[i].t ? Math.min(1, Math.max(0, (t - fixes[i].t) / (fixes[j].t - fixes[i].t))) : 0;
      return v[i] + (v[j] - v[i]) * k;
    });
  });
  return { x, series };
}

/** uPlot data in series config order: x, the optional ground fill, then the flights. */
export function chartData(
  x: number[],
  all: (number | null)[][],
  flightCount: number,
  hasGround: boolean
): (number | null)[][] {
  const flights = all.slice(0, flightCount);
  return hasGround ? [x, all[flightCount], ...flights] : [x, ...flights];
}

/** Samples every track's altitude on one shared time grid. */
export function resampleAltitudes(tracks: Fix[][], stepSeconds: number, maxSamples = 5000): ResampledAltitudes {
  return resampleSeries(
    tracks,
    tracks.map((f) => f.map((fix) => fix.alt)),
    stepSeconds,
    maxSamples
  );
}
