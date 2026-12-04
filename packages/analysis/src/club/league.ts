// Club league, fly days and badges as a server computes them from shared flights. Every server that offers
// FEATURE_LEAGUE, FEATURE_FLY_DAYS or FEATURE_BADGES uses these, so all of them give the same result.
import { BUILTIN_BADGES } from '../badges/builtin.ts';
import { badgeProgress, toBadgeFlight } from '../badges/progress.ts';
import { distance, type LatLon } from '../domain/geo.ts';
import type { Flight } from '../domain/model.ts';
import { detectTakeoffLanding } from '../domain/takeoffLanding.ts';
import { BUILTIN_LEAGUES } from '../xc/builtinLeagues.ts';
import { solveFlight } from '../xc/solve.ts';
import { type ClubStats, computeClubStats } from './stats.ts';

/** Flights of a pilot that count for the season, the best ones by points. */
export const LEADERBOARD_FLIGHTS = 6;
/** Takeoffs closer than this to the first takeoff of a fly day belong to it, metres. */
export const FLY_DAY_RADIUS_M = 2000;
/** The league that scores the XC figures of the badges. */
export const BADGE_LEAGUE = 'XContest';

/** One shared flight with its server figures. */
export interface ScoredFlight {
  /** The club entry key. */
  key: string;
  /** Account id of the owner. */
  owner: string;
  stats: ClubStats;
  takeoff: LatLon;
  /** Takeoff time, Unix milliseconds. Orders the flights of a fly day. */
  takeoffAt: number;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Plain code unit order, the same in every language. */
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The figures of a flight for one built-in league. No ground heights, so `maxAgl` stays empty. */
export async function scoreSharedFlight(flight: Flight, league: string): Promise<Omit<ScoredFlight, 'key' | 'owner'>> {
  const rules = BUILTIN_LEAGUES.find((l) => l.id === league)?.rules;
  if (!rules) throw new Error(`Unknown league "${league}".`);
  if (!flight.fixes.length) throw new Error('The flight has no fixes.');

  const score = (fixes: Flight['fixes'], id: string, freeOnly = false) => {
    const use = freeOnly ? rules.filter((r) => r.type === 'free') : rules;
    return Promise.resolve(use.length ? solveFlight(fixes, id, use) : null);
  };

  const stats = await computeClubStats(flight, { league, score });
  const { takeoff, takeoffAt } = takeoffOf(flight);
  return { stats, takeoff, takeoffAt };
}

/** What a fly day needs of a flight. Needs no solver, so a server can group fly days without scoring. */
export function takeoffOf(flight: Flight): Omit<FlyDayFlight, 'key' | 'owner'> {
  if (!flight.fixes.length) throw new Error('The flight has no fixes.');

  const fix = flight.fixes[detectTakeoffLanding(flight.fixes).start];
  return { stats: { date: flight.date, site: flight.site }, takeoff: { lat: fix.lat, lon: fix.lon }, takeoffAt: fix.t };
}

export interface LeaderboardRow {
  /** Standard competition ranking, equal points share a rank. */
  rank: number;
  owner: string;
  points: number;
  distanceKm: number;
  /** Keys of the flights that count, best first. */
  keys: string[];
}

/** The season ranking of the pilots. `flights` carry the scores of one league. Pilots without points are left out. */
export function leaderboard(flights: readonly ScoredFlight[], season: number): LeaderboardRow[] {
  const byOwner = new Map<string, ScoredFlight[]>();
  for (const f of flights) {
    if (!DATE.test(f.stats.date) || !f.stats.date.startsWith(`${season}-`) || !(f.stats.xc && f.stats.xc.points > 0)) {
      continue;
    }

    byOwner.set(f.owner, [...(byOwner.get(f.owner) ?? []), f]);
  }

  const rows = [...byOwner].map(([owner, list]) => {
    const best = list
      .sort((a, b) => b.stats.xc!.points - a.stats.xc!.points || byText(a.key, b.key))
      .slice(0, LEADERBOARD_FLIGHTS);
    return {
      rank: 0,
      owner,
      points: best.reduce((s, f) => s + f.stats.xc!.points, 0),
      distanceKm: best.reduce((s, f) => s + f.stats.xc!.distanceKm, 0),
      keys: best.map((f) => f.key)
    };
  });
  rows.sort((a, b) => b.points - a.points || byText(a.owner, b.owner));
  for (const r of rows) r.rank = rows.filter((o) => o.points > r.points).length + 1;
  return rows;
}

/** A scored flight also fits. */
export type FlyDayFlight = Pick<ScoredFlight, 'key' | 'owner' | 'takeoff' | 'takeoffAt'> & {
  stats: Pick<ClubStats, 'date' | 'site'>;
};

export interface FlyDay {
  date: string;
  /** The site name most flights of the day carry, empty when none has one. */
  site: string;
  lat: number;
  lon: number;
  keys: string[];
  /** The number of different pilots among the flights of `keys`. */
  pilotCount: number;
}

/**
 * Flights of one day whose takeoffs are close together. Flights are taken in takeoff time order and join the first
 * group of their date within the radius. Newest day first, the bigger group first within a day, then by the key of
 * the first flight. This total order lets a server resume a page after a day that is gone.
 */
export function flyDays(flights: readonly FlyDayFlight[]): FlyDay[] {
  const groups: { date: string; takeoff: LatLon; list: FlyDayFlight[] }[] = [];
  const sorted = flights
    .filter((f) => DATE.test(f.stats.date))
    .sort((a, b) => a.takeoffAt - b.takeoffAt || byText(a.key, b.key));

  for (const f of sorted) {
    const g = groups.find((x) => x.date === f.stats.date && distance(x.takeoff, f.takeoff) <= FLY_DAY_RADIUS_M);
    if (g) g.list.push(f);
    else groups.push({ date: f.stats.date, takeoff: f.takeoff, list: [f] });
  }

  return groups
    .sort(
      (a, b) => b.date.localeCompare(a.date) || b.list.length - a.list.length || byText(a.list[0].key, b.list[0].key)
    )
    .map((g) => ({
      date: g.date,
      site: siteOf(g.list),
      lat: g.takeoff.lat,
      lon: g.takeoff.lon,
      keys: g.list.map((f) => f.key),
      pilotCount: new Set(g.list.map((f) => f.owner)).size
    }));
}

/** The most frequent site name, compared without case. The first spelling of it wins. */
function siteOf(list: readonly FlyDayFlight[]): string {
  const counts = new Map<string, { name: string; n: number }>();
  for (const f of list) {
    const name = f.stats.site?.trim();
    if (!name) continue;

    const c = counts.get(name.toLowerCase()) ?? { name, n: 0 };
    c.n++;
    counts.set(name.toLowerCase(), c);
  }

  return (
    [...counts.values()].reduce<{ name: string; n: number } | null>((a, b) => (!a || b.n > a.n ? b : a), null)?.name ??
    ''
  );
}

export interface PilotBadge {
  id: string;
  tier: string;
  value: number;
  /** Key of the flight that brought the value to its level. */
  key: string;
}

/** The built-in badges one pilot reached with the given flights, scored with `BADGE_LEAGUE`. */
export function pilotBadges(flights: readonly ScoredFlight[]): PilotBadge[] {
  const items = flights.map((f) => ({ flight: toBadgeFlight(f.stats), date: f.stats.date, ref: f.key }));
  return BUILTIN_BADGES.flatMap((def) => {
    const p = badgeProgress(def, items);
    return p.tier && p.ref ? [{ id: def.id, tier: p.tier, value: p.value, key: p.ref }] : [];
  });
}
