// Pure helpers of the live page: stale marks, distance and bearing, navigation links and the trail to flight step.
import { bearing, distance } from '@linogics/updraft-analysis/domain/geo';
import type { Fix, Flight } from '@linogics/updraft-analysis/domain/model';

import type { LiveFix, LivePilot } from '../sync/api/http';
import { formatDistance, type Units } from '../ui/units';

/** A tracker without a fix for this long is shown faded. The server uses the same limit. */
export const STALE_MS = 30 * 60_000;
/** The page asks the server again after this time while the tab is visible. */
export const REFRESH_MS = 30_000;
/** A flight made from a trail starts this long before the last fix. */
export const TRAIL_WINDOW_MS = 8 * 3_600_000;

/** The server flag counts as well, so a pilot stays faded between two refreshes. */
export const isStale = (p: Pick<LivePilot, 'stale' | 'last'>, now: number): boolean =>
  p.stale || !p.last || now - p.last.t > STALE_MS;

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
    geo: `geo:${at}?q=${at}(${encodeURIComponent(label)})`,
    web: `https://www.openstreetmap.org/?mlat=${p.lat.toFixed(5)}&mlon=${p.lon.toFixed(5)}#map=14/${p.lat.toFixed(5)}/${p.lon.toFixed(5)}`
  };
}

/** The pilots of one list, SOS first, then fresh ones, then the stale ones, each by label. */
export function sortPilots(pilots: LivePilot[], now: number): LivePilot[] {
  const rank = (p: LivePilot) => (p.sos ? 0 : isStale(p, now) ? 2 : 1);
  return [...pilots].sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
}

/** Where a live trail is saved from. It shows as the source of the flight. */
export const LIVE_SOURCE_PREFIX = 'Live tracker';

/**
 * Turns the fixes of a tracker into a flight. Fixes without a finite position or time are dropped, the rest is
 * sorted and a second fix at the same time is dropped. Null when fewer than two fixes remain.
 */
export function trailToFlight(
  points: LiveFix[],
  info: { id: string; label: string; pilot: string }
): Flight | null {
  const sorted = points
    .filter((p) => [p.t, p.lat, p.lon, p.alt].every(Number.isFinite) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)
    .sort((a, b) => a.t - b.t);
  const fixes: Fix[] = [];
  for (const p of sorted) {
    if (fixes.length && fixes[fixes.length - 1].t === p.t) continue;

    fixes.push({ t: p.t, lat: p.lat, lon: p.lon, alt: p.alt });
  }

  if (fixes.length < 2) return null;

  return {
    id: info.id,
    sourceName: `${LIVE_SOURCE_PREFIX} ${info.label}`.trim(),
    pilot: info.pilot,
    glider: null,
    site: null,
    date: new Date(fixes[0].t).toISOString().slice(0, 10),
    notes: 'Saved from a live tracker. The altitude is the one the tracker reported.',
    fixes
  };
}
