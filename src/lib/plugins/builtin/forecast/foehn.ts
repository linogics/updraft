import { BASE, cachedJson, DAYS, type Hourly, type LoadOptions, num } from './forecast';

interface Point {
  lat: number;
  lon: number;
}

/** A station pair across the main Alpine ridge, with a ridge point for the 700 hPa wind. */
export interface FoehnPair {
  id: 'aosta' | 'gotthard' | 'brenner' | 'tauern' | 'carinthia';
  south: Point;
  north: Point;
  ridge: Point;
  /** Longitudes the pair stands for. */
  west: number;
  east: number;
}

export const PAIRS: readonly FoehnPair[] = [
  // Aosta to Geneva, ridge at the Great St Bernard.
  {
    id: 'aosta',
    south: { lat: 45.74, lon: 7.32 },
    north: { lat: 46.2, lon: 6.14 },
    ridge: { lat: 45.87, lon: 7.17 },
    west: 6.5,
    east: 7.6
  },
  // Lugano to Zurich, ridge at the Gotthard.
  {
    id: 'gotthard',
    south: { lat: 46.0, lon: 8.96 },
    north: { lat: 47.38, lon: 8.54 },
    ridge: { lat: 46.56, lon: 8.57 },
    west: 7.6,
    east: 10.2
  },
  // Bolzano to Innsbruck, ridge at the Brenner.
  {
    id: 'brenner',
    south: { lat: 46.5, lon: 11.35 },
    north: { lat: 47.27, lon: 11.39 },
    ridge: { lat: 47.0, lon: 11.51 },
    west: 10.2,
    east: 12.3
  },
  // Lienz to Zell am See, ridge at the Grossglockner.
  {
    id: 'tauern',
    south: { lat: 46.83, lon: 12.77 },
    north: { lat: 47.32, lon: 12.8 },
    ridge: { lat: 47.07, lon: 12.69 },
    west: 12.3,
    east: 13.3
  },
  // Villach to Radstadt, ridge at the Radstaedter Tauern pass.
  {
    id: 'carinthia',
    south: { lat: 46.61, lon: 13.85 },
    north: { lat: 47.38, lon: 13.46 },
    ridge: { lat: 47.25, lon: 13.56 },
    west: 13.3,
    east: 14.8
  }
];

/** The main Alpine ridge from Mont Blanc to the Niedere Tauern, west to east, as [lat, lon]. */
const RIDGE: readonly (readonly [number, number])[] = [
  [45.83, 6.5],
  [45.83, 6.86], // Mont Blanc
  [45.87, 7.17], // Great St Bernard
  [45.98, 7.66], // Matterhorn
  [45.94, 7.87], // Monte Rosa
  [46.25, 8.03], // Simplon
  [46.56, 8.57], // Gotthard
  [46.56, 8.8], // Lukmanier
  [46.5, 9.17], // San Bernardino
  [46.51, 9.33], // Spluegen
  [46.4, 9.69], // Maloja
  [46.41, 10.02], // Bernina
  [46.83, 10.51], // Reschen
  [46.91, 11.1], // Timmelsjoch
  [47.0, 11.51], // Brenner
  [46.97, 11.73], // Hochfeiler
  [47.07, 12.21], // Dreiherrnspitze
  [47.07, 12.69], // Grossglockner
  [47.01, 13.32], // Hochalmspitze
  [47.25, 13.56], // Radstaedter Tauern
  // Niedere Tauern, approximate.
  [47.3, 14.0],
  [47.35, 14.8]
];

/** Latitude of the main ridge at a longitude, undefined outside the line. */
export function ridgeLat(lon: number): number | undefined {
  for (let i = 1; i < RIDGE.length; i++) {
    const [lat0, lon0] = RIDGE[i - 1];
    const [lat1, lon1] = RIDGE[i];
    if (lon >= lon0 && lon <= lon1) return lat0 + ((lon - lon0) / (lon1 - lon0)) * (lat1 - lat0);
  }

  return undefined;
}

/** South and north edge of the Alps. */
const ALPS_SOUTH = 45.4;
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
 * True when a place is on the lee side of a foehn: north of the main ridge for a south foehn.
 * shortcut: one ridge line, side valleys that cross it (Ticino north of the line) count by latitude only.
 */
export function affected(p: Point, pair: FoehnPair, regime: Regime) {
  const ridge = ridgeLat(p.lon);
  if (pairFor(p) !== pair || ridge === undefined) return false;
  return regime === 'south' ? p.lat > ridge : regime === 'north' ? p.lat < ridge : false;
}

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
