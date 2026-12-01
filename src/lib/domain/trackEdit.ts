import { distance } from './geo';
import type { Fix } from './model';

const MAX_SPEED = 100; // m/s horizontal
const MAX_CLIMB = 50; // m/s vertical

/** Drops fixes that jump too fast from the last kept fix. The first fix is always kept. */
export function removeSpikes(fixes: readonly Fix[]): { fixes: Fix[]; removed: number } {
  const kept: Fix[] = [];
  for (const f of fixes) {
    const prev = kept[kept.length - 1];
    const dt = prev ? (f.t - prev.t) / 1000 : 0;
    if (prev && dt > 0 && (distance(prev, f) / dt > MAX_SPEED || Math.abs(f.alt - prev.alt) / dt > MAX_CLIMB)) continue;
    kept.push(f);
  }

  return { fixes: kept, removed: fixes.length - kept.length };
}

const MOVE_SPEED = 4; // m/s
const MOVE_VARIO = 1.5; // m/s
const HOLD_S = 30;

/** Fix indices of takeoff and landing. Falls back to the whole track. */
export function detectTakeoffLanding(fixes: readonly Fix[]): { start: number; end: number } {
  const last = fixes.length - 1;
  const moving = fixes.map((f, i) => {
    if (i === 0) return false;
    const dt = (f.t - fixes[i - 1].t) / 1000;
    return (
      dt > 0 && (distance(fixes[i - 1], f) / dt > MOVE_SPEED || Math.abs(f.alt - fixes[i - 1].alt) / dt > MOVE_VARIO)
    );
  });

  // A fix starts the flight when movement holds for HOLD_S after it, or until the track ends.
  const holds = (i: number) => {
    for (let j = i + 1; j <= last; j++) {
      if (!moving[j]) return false;
      if (fixes[j].t - fixes[i].t >= HOLD_S * 1000) return true;
    }

    return i < last;
  };

  let start = 0;
  while (start < last && !holds(start)) start++;
  let end = last;
  while (end > start && !moving[end]) end--;
  return start >= end ? { start: 0, end: Math.max(last, 0) } : { start, end };
}

/** Parts of the track between start, the split indices and end. All indices are inclusive fix indices. */
export function cutTrack(fixes: readonly Fix[], start: number, end: number, splits: readonly number[]): Fix[][] {
  const cuts = [...new Set(splits)].filter((s) => s > start && s < end).sort((a, b) => a - b);
  const edges = [start, ...cuts, end];
  return edges.slice(1).map((e, i) => fixes.slice(edges[i], e + 1));
}

/** Joins tracks by time. In an overlap the track that starts earlier wins. maxGapMs is the longest pause between two tracks. */
export function mergeTracks(tracks: readonly (readonly Fix[])[]): { fixes: Fix[]; overlap: boolean; maxGapMs: number } {
  const sorted = tracks.filter((t) => t.length).sort((a, b) => a[0].t - b[0].t);
  const fixes: Fix[] = [];
  let overlap = false;
  let maxGapMs = 0;
  for (const track of sorted) {
    const lastT = fixes.length ? fixes[fixes.length - 1].t : -Infinity;
    const rest = track.filter((f) => f.t > lastT);
    if (rest.length < track.length) overlap = true;
    if (fixes.length && rest.length) maxGapMs = Math.max(maxGapMs, rest[0].t - lastT);
    fixes.push(...rest);
  }

  return { fixes, overlap, maxGapMs };
}
