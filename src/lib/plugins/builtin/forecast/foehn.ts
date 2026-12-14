import { BASE, cachedJson, DAYS, type Hourly, type LoadOptions, num } from './forecast';

interface Point {
  lat: number;
  lon: number;
}

/** A station pair across the main Alpine ridge, with a ridge point for the 700 hPa wind. */
export interface FoehnPair {
  id: 'west' | 'east';
  south: Point;
  north: Point;
  ridge: Point;
  /** Longitudes the pair stands for. */
  west: number;
  east: number;
}

export const PAIRS: readonly FoehnPair[] = [
  // Lugano to Zurich, ridge at the Gotthard.
  {
    id: 'west',
    south: { lat: 46.0, lon: 8.96 },
    north: { lat: 47.38, lon: 8.54 },
    ridge: { lat: 46.56, lon: 8.57 },
    west: 5.8,
    east: 10.2
  },
  // Bolzano to Innsbruck, ridge at the Brenner.
  {
    id: 'east',
    south: { lat: 46.5, lon: 11.35 },
    north: { lat: 47.27, lon: 11.39 },
    ridge: { lat: 47.0, lon: 11.51 },
    west: 10.2,
    east: 14.0
  }
];

/** South and north edge of the Alps for this first version. */
const ALPS_SOUTH = 45.6;
const ALPS_NORTH = 48.0;

/** The station pair for a place, or undefined outside the Alps. */
export const pairFor = (p: Point) =>
  p.lat >= ALPS_SOUTH && p.lat <= ALPS_NORTH ? PAIRS.find((x) => p.lon >= x.west && p.lon < x.east) : undefined;

export type Regime = 'south' | 'north' | 'none';

/** Pressure difference in hPa for a foehn. */
export const FOEHN_HPA = 4;
/** 700 hPa wind in m/s for a foehn and for lee waves, 30 km/h. */
export const RIDGE_WIND = 30 / 3.6;

/** Smallest angle between two bearings in degrees. */
const angle = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/** Wind from within 60 degrees of south or north, so across an east to west ridge. */
const fromSouth = (dir: number) => angle(dir, 180) <= 60;
const fromNorth = (dir: number) => angle(dir, 0) <= 60;

export interface FoehnHour {
  time: string;
  /** Sea level pressure south minus north, hPa. */
  dp: number;
  /** 700 hPa wind over the ridge, m/s and degrees it blows from. */
  speed: number;
  dir: number;
  regime: Regime;
  /** Ridge wind strong and across the ridge, so lee waves and rotors are likely. */
  lee: boolean;
}

/** Simple rule: 4 hPa south over north and a 700 hPa wind over 30 km/h from the south is a south foehn, and the other way round. */
export function classify(dp: number, speed: number, dir: number): Pick<FoehnHour, 'regime' | 'lee'> {
  if (![dp, speed, dir].every(Number.isFinite)) return { regime: 'none', lee: false };
  const strong = speed >= RIDGE_WIND;
  const lee = strong && (fromSouth(dir) || fromNorth(dir));
  if (strong && dp >= FOEHN_HPA && fromSouth(dir)) return { regime: 'south', lee };
  if (strong && dp <= -FOEHN_HPA && fromNorth(dir)) return { regime: 'north', lee };
  return { regime: 'none', lee };
}

/**
 * True when a place is on the lee side of a foehn: north of the ridge for a south foehn.
 * shortcut: the ridge is a line of constant latitude per pair, use a ridge polygon when more regions come.
 */
export const affected = (p: Point, pair: FoehnPair, regime: Regime) =>
  pairFor(p) === pair &&
  (regime === 'south' ? p.lat > pair.ridge.lat : regime === 'north' ? p.lat < pair.ridge.lat : false);

/** Hourly foehn values for a pair. The three points come in one request, kept for one hour. */
export async function loadFoehn(pair: FoehnPair, options?: LoadOptions): Promise<FoehnHour[]> {
  const pts = [pair.south, pair.north, pair.ridge];
  const lats = pts.map((p) => p.lat).join(',');
  const lons = pts.map((p) => p.lon).join(',');
  const url = `${BASE}?latitude=${lats}&longitude=${lons}&hourly=pressure_msl,wind_speed_700hPa,wind_direction_700hPa&wind_speed_unit=ms&timezone=Europe%2FZurich&forecast_days=${DAYS}`;
  const body = await cachedJson(url, `foehn.${pair.id}`, options);
  const list = (Array.isArray(body) ? body : []) as { hourly?: Hourly }[];
  if (list.length !== 3) throw new Error('The weather service sent no foehn data.');
  const [south, north, ridge] = list.map((x) => x.hourly ?? {});
  return (south.time ?? []).map((t, i) => {
    const dp = num(south.pressure_msl?.[i]) - num(north.pressure_msl?.[i]);
    const speed = num(ridge.wind_speed_700hPa?.[i]);
    const dir = num(ridge.wind_direction_700hPa?.[i]);
    return { time: String(t), dp, speed, dir, ...classify(dp, speed, dir) };
  });
}

/** The first regime of a day and whether lee waves show up in its hours. */
export function foehnDay(hours: readonly FoehnHour[]): { regime: Regime; lee: boolean } {
  const regime = hours.find((h) => h.regime !== 'none')?.regime ?? 'none';
  return { regime, lee: hours.some((h) => h.lee) };
}

/** The regime of a day when any of the places is on the lee side of it, else 'none'. */
export function warnRegime(hours: readonly FoehnHour[], pair: FoehnPair, places: readonly Point[]): Regime {
  const { regime } = foehnDay(hours);
  return places.some((p) => affected(p, pair, regime)) ? regime : 'none';
}

/** True when a foehn is expected on `day` (YYYY-MM-DD) on the lee side at `start`. Throws when the data cannot load. */
export async function foehnToday(start: Point | undefined, day: string, options?: LoadOptions): Promise<boolean> {
  const pair = start && pairFor(start);
  if (!pair) return false;
  const hours = (await loadFoehn(pair, options)).filter((h) => h.time.startsWith(day));
  return warnRegime(hours, pair, [start]) !== 'none';
}

/**
 * Cells of a height grid whose slope faces where the wind blows to, the lee slopes where waves and rotors sit.
 * `heights` is row by row from south to north, `size` cells a side, `step` degrees apart. Slopes under 10 % are flat.
 */
export function leeCells(
  heights: readonly number[],
  size: number,
  step: number,
  lat: number,
  windFrom: number
): number[] {
  const to = (windFrom + 180) % 360;
  const dy = step * 111_320;
  const dx = dy * Math.cos((lat * Math.PI) / 180);
  const at = (r: number, c: number) => heights[r * size + c];
  const cells: number[] = [];
  for (let r = 1; r < size - 1; r++) {
    for (let c = 1; c < size - 1; c++) {
      const gx = (at(r, c + 1) - at(r, c - 1)) / (2 * dx);
      const gy = (at(r + 1, c) - at(r - 1, c)) / (2 * dy);
      if (!Number.isFinite(gx) || !Number.isFinite(gy) || Math.hypot(gx, gy) < 0.1) continue;
      // The slope faces downhill, the opposite of the gradient.
      const facing = ((Math.atan2(-gx, -gy) * 180) / Math.PI + 360) % 360;
      if (angle(facing, to) <= 45) cells.push(r * size + c);
    }
  }

  return cells;
}
