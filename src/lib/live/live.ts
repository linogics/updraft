// Pure helpers of the live page: stale marks, distance and bearing, navigation links and the trail to flight step.
import { bearing, distance } from '@linogics/updraft-analysis/domain/geo';
import type { Fix, Flight } from '@linogics/updraft-analysis/domain/model';

import type { LiveFix, LivePilot } from '../sync/api/http';
import { formatDistance, type Units } from '../ui/units';

/** A tracker without a fix for this long is shown faded. The server uses the same limit. */
export const STALE_MS = 30 * 60_000;
/** The page asks the server again after this time while the tab is visible. */
export const REFRESH_MS = 30_000;
/** The page asks the server for the fixes of this long before the last fix. */
export const TRAIL_WINDOW_MS = 24 * 3_600_000;

/** The server flag counts as well, so a pilot stays faded between two refreshes. */
export const isStale = (p: Pick<LivePilot, 'stale' | 'last'>, now: number): boolean =>
  p.stale || !p.last || now - p.last.t > STALE_MS;

/** How a pilot is drawn in the 3D studio: label text, opacity and the SOS flag. */
export function markerStyle(p: LivePilot, now: number): { text: string; alpha: number; sos: boolean } {
  return { text: p.sos ? `SOS ${p.label}` : p.label, alpha: isStale(p, now) ? 0.35 : 1, sos: p.sos };
}

/**
 * Calls `tick` now and then every `ms` while the tab is visible. A hidden tab stops and ticks again when it returns.
 * Returns the stop function.
 */
export function pollWhileVisible(tick: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => clearInterval(timer);
  const onVisibility = () => {
    stop();
    if (document.visibilityState !== 'visible') return;

    tick();
    timer = setInterval(tick, ms);
  };

  onVisibility();
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    stop();
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

/** Minutes since the fix as a short text, "now" below a minute. */
export function ageMinutes(t: number, now: number): number {
  return Math.max(0, Math.floor((now - t) / 60_000));
}

const DIRECTIONS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** The eight wind rose points for a bearing in degrees. */
export function direction(deg: number): Direction {
  return DIRECTIONS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

export interface Range {
  /** Formatted in the units of the pilot. */
  distance: string;
  bearing: number;
  direction: Direction;
}

/** Distance and initial bearing from `me` to a fix. */
export function rangeFrom(me: { lat: number; lon: number }, to: { lat: number; lon: number }, units: Units): Range {
  const b = bearing(me, to);
  return { distance: formatDistance(distance(me, to), units), bearing: Math.round(b) % 360, direction: direction(b) };
}

/** Links that start a navigation to a position. `geo` opens the map app of a phone. */
export function navigateLinks(p: { lat: number; lon: number }, label: string) {
  const at = `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
  return {
    geo: `geo:${at}?q=${at}(${encodeURIComponent(label).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'))})`,
    web: `https://www.openstreetmap.org/?mlat=${p.lat.toFixed(5)}&mlon=${p.lon.toFixed(5)}#map=14/${p.lat.toFixed(5)}/${p.lon.toFixed(5)}`
  };
}

/** The pilots of one list, SOS first, then fresh ones, then the stale ones, each by label. */
export function sortPilots(pilots: LivePilot[], now: number): LivePilot[] {
  const rank = (p: LivePilot) => (p.sos ? 0 : isStale(p, now) ? 2 : 1);
  return [...pilots].sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
}

/** A gap longer than this between two fixes ends a flight. The trail keeps the last flight only. */
export const SEGMENT_GAP_MS = 30 * 60_000;

export type TrailError = 'too_few' | 'no_altitude';

/** The local day of a time as YYYY-MM-DD, the day the pilot flew. */
export function localDay(t: number): string {
  const d = new Date(t);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/**
 * Turns the fixes of a tracker into a flight. Fixes without a finite position or time are dropped, the rest is
 * sorted and a second fix at the same time is dropped. The trail is cut at gaps over 30 minutes and only the last
 * part is kept. An altitude of 0 means unknown, so it takes the last known altitude, and the first fixes take the
 * first known one. A trail without any altitude is refused, because the flight would lie at sea level.
 */
export function trailToFlight(
  points: LiveFix[],
  info: { id: string; pilot: string; sourceName: string; notes: string }
): { flight: Flight } | { error: TrailError } {
  const sorted = points
    .filter((p) => [p.t, p.lat, p.lon, p.alt].every(Number.isFinite) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)
    .sort((a, b) => a.t - b.t);
  let part: LiveFix[] = [];
  for (const p of sorted) {
    const prev = part[part.length - 1];
    if (prev && p.t === prev.t) continue;
    if (prev && p.t - prev.t > SEGMENT_GAP_MS) part = [];

    part.push(p);
  }

  if (part.length < 2) return { error: 'too_few' };

  const known = part.find((p) => p.alt > 0)?.alt;
  if (known === undefined) return { error: 'no_altitude' };

  let alt = known;
  const fixes: Fix[] = part.map((p) => {
    if (p.alt > 0) alt = p.alt;

    return { t: p.t, lat: p.lat, lon: p.lon, alt };
  });

  return {
    flight: {
      id: info.id,
      sourceName: info.sourceName,
      pilot: info.pilot,
      glider: null,
      site: null,
      date: localDay(fixes[0].t),
      notes: info.notes,
      fixes
    }
  };
}
