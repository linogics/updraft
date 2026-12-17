/** Pressure levels of the sounding, high pressure (low height) first. */
export const LEVELS = [1000, 925, 850, 800, 700, 600, 500] as const;
export type Level = (typeof LEVELS)[number];

/** One forecast hour. SI units: m/s, degrees the wind blows from, °C, %, m, J/kg, mm. */
export interface Hour {
  /** Local time of the place, `YYYY-MM-DDTHH:mm`. */
  time: string;
  wind10: number;
  dir10: number;
  gust: number;
  wind850: number;
  dir850: number;
  wind700: number;
  dir700: number;
  temp: number;
  dew: number;
  cloudLow: number;
  cloudMid: number;
  cloudHigh: number;
  /** Boundary layer height in m above ground. */
  blh: number;
  cape: number;
  rain: number;
  /** Chance of rain in %. */
  rainChance: number;
  /** Sea level pressure in hPa. */
  pressure: number;
  /** Temperature, dew point and height MSL per pressure level, in `LEVELS` order. */
  sounding: { level: Level; temp: number; dew: number; height: number }[];
}

export interface Forecast {
  /** Ground height of the model cell in m MSL. */
  elevation: number;
  /** Seconds the local time of the place is ahead of UTC, as the weather service gives it. Absent when it did not. */
  utcOffset?: number;
  hours: Hour[];
}

const SURFACE = [
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_gusts_10m',
  'temperature_2m',
  'dew_point_2m',
  'cloud_cover_low',
  'cloud_cover_mid',
  'cloud_cover_high',
  'boundary_layer_height',
  'cape',
  'precipitation',
  'precipitation_probability',
  'pressure_msl'
];
const ALOFT = LEVELS.flatMap((l) => [`temperature_${l}hPa`, `dew_point_${l}hPa`, `geopotential_height_${l}hPa`]);
const WIND_ALOFT = [850, 700].flatMap((l) => [`wind_speed_${l}hPa`, `wind_direction_${l}hPa`]);

export const BASE = 'https://api.open-meteo.com/v1/forecast';
export const DAYS = 7;

export function forecastUrl(lat: number, lon: number): string {
  const vars = [...SURFACE, ...WIND_ALOFT, ...ALOFT].join(',');
  return `${BASE}?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&hourly=${vars}&wind_speed_unit=ms&timezone=auto&forecast_days=${DAYS}`;
}

export type Hourly = Record<string, unknown[] | undefined>;

export const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);

/** Reads an Open-Meteo answer. Missing values become NaN. Throws when the answer has no hourly times. */
export function parseForecast(body: unknown): Forecast {
  const { hourly, elevation, utc_offset_seconds } = (body ?? {}) as {
    hourly?: Hourly;
    elevation?: unknown;
    utc_offset_seconds?: unknown;
  };
  const times = hourly?.time;
  if (!hourly || !Array.isArray(times)) throw new Error('The weather service sent no forecast.');
  const at = (key: string, i: number) => num(hourly[key]?.[i]);
  return {
    elevation: num(elevation),
    ...(typeof utc_offset_seconds === 'number' &&
      Number.isFinite(utc_offset_seconds) && { utcOffset: utc_offset_seconds }),
    hours: times.map((t, i) => ({
      time: String(t),
      wind10: at('wind_speed_10m', i),
      dir10: at('wind_direction_10m', i),
      gust: at('wind_gusts_10m', i),
      wind850: at('wind_speed_850hPa', i),
      dir850: at('wind_direction_850hPa', i),
      wind700: at('wind_speed_700hPa', i),
      dir700: at('wind_direction_700hPa', i),
      temp: at('temperature_2m', i),
      dew: at('dew_point_2m', i),
      cloudLow: at('cloud_cover_low', i),
      cloudMid: at('cloud_cover_mid', i),
      cloudHigh: at('cloud_cover_high', i),
      blh: at('boundary_layer_height', i),
      cape: at('cape', i),
      rain: at('precipitation', i),
      rainChance: at('precipitation_probability', i),
      pressure: at('pressure_msl', i),
      sounding: LEVELS.map((level) => ({
        level,
        temp: at(`temperature_${level}hPa`, i),
        dew: at(`dew_point_${level}hPa`, i),
        height: at(`geopotential_height_${level}hPa`, i)
      }))
    }))
  };
}

const HOUR = 3600_000;
/** The version changes with the requested variables, so old answers are not read. */
const PREFIX = 'updraft.forecast.v1.';
const OLD = 'updraft.forecast.';
const PLACES_KEY = 'updraft.forecast.places';
/** Answers kept at most, about 100 KB each. */
const KEEP = 6;

/** Storage that may be missing or full. */
export interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
  key?(index: number): string | null;
  length?: number;
}

/** Stores an answer and drops expired, old-version and surplus answers, newest kept. */
function keep(store: Store | undefined, key: string, body: unknown, now: number) {
  if (!store) return;

  try {
    const keys = Array.from({ length: store.length ?? 0 }, (_, i) => store.key?.(i) ?? '').filter(
      (k) => k.startsWith(OLD) && k !== PLACES_KEY && k !== key
    );
    const entries = keys.map((k) => {
      try {
        return { k, at: (JSON.parse(store.getItem(k) ?? 'null') as { at?: number } | null)?.at ?? 0 };
      } catch {
        return { k, at: 0 };
      }
    });
    const live = entries
      .filter((e) => e.k.startsWith(PREFIX) && now - e.at < HOUR)
      .sort((a, b) => b.at - a.at)
      .slice(0, KEEP - 1);
    for (const e of entries) if (!live.includes(e)) store.removeItem?.(e.k);
    store.setItem(key, JSON.stringify({ at: now, body }));
  } catch {
    // Storage full or blocked, the forecast still shows.
  }
}

const browserStore = (): Store | undefined => (typeof localStorage === 'undefined' ? undefined : localStorage);

export interface LoadOptions {
  fetcher?: typeof fetch;
  store?: Store;
  now?: number;
}

/** A weather answer kept in the browser for one hour under `name`. */
export async function cachedJson(
  url: string,
  name: string,
  { fetcher = fetch, store = browserStore(), now = Date.now() }: LoadOptions = {}
): Promise<unknown> {
  const key = PREFIX + name;
  try {
    const hit = JSON.parse(store?.getItem(key) ?? 'null') as { at: number; body: unknown } | null;
    if (hit && now - hit.at < HOUR) return hit.body;
  } catch {
    // A broken entry is loaded again.
  }

  const res = await fetcher(url);
  if (!res.ok) throw new Error(`Weather service: HTTP ${res.status}`);
  const body: unknown = await res.json();
  keep(store, key, body, now);
  return body;
}

/** The forecast for a place. Answers are kept in the browser for one hour. */
export async function loadForecast(lat: number, lon: number, options?: LoadOptions): Promise<Forecast> {
  const url = forecastUrl(lat, lon);
  return parseForecast(await cachedJson(url, url.slice(url.indexOf('?') + 1, url.indexOf('&hourly')), options));
}

/** Cloud base above ground from the dew point spread, about 125 m per °C. */
export const cloudBase = (h: Pick<Hour, 'temp' | 'dew'>) => Math.max(0, 125 * (h.temp - h.dew));

/** Interpolated wind at a height MSL from the 10 m, 850 hPa and 700 hPa winds. */
export function windAt(h: Hour, height: number, ground: number): number {
  const z850 = h.sounding.find((s) => s.level === 850)?.height ?? 1500;
  const z700 = h.sounding.find((s) => s.level === 700)?.height ?? 3000;
  const pts = [
    [ground + 10, h.wind10],
    [z850, h.wind850],
    [z700, h.wind700]
  ].filter(([z, v]) => Number.isFinite(z) && Number.isFinite(v));
  if (!pts.length) return NaN;
  if (height <= pts[0][0]) return pts[0][1];

  for (let i = 1; i < pts.length; i++) {
    const [z0, v0] = pts[i - 1];
    const [z1, v1] = pts[i];
    if (height <= z1) return v0 + ((v1 - v0) * (height - z0)) / (z1 - z0 || 1);
  }

  return pts.at(-1)![1];
}

/** The hours of one local day, `YYYY-MM-DD`. */
export const hoursOf = (f: Forecast, day: string) => f.hours.filter((h) => h.time.startsWith(day));

/** The local days of a forecast in order. */
export const daysOf = (f: Forecast) => [...new Set(f.hours.map((h) => h.time.slice(0, 10)))];

export type Flyability = 'good' | 'marginal' | 'poor';
export type Reason = 'wind' | 'gust' | 'windAloft' | 'rain' | 'storm' | 'missing';

/** Flying hours of the day, local time. */
const flying = (h: Hour) => {
  const hour = Number(h.time.slice(11, 13));
  return hour >= 10 && hour <= 17;
};

/** Highest finite value, NaN when there is none. */
const maxOf = (hours: readonly Hour[], f: (h: Hour) => number) => {
  const v = hours.map(f).filter(Number.isFinite);
  return v.length ? Math.max(...v) : NaN;
};

/**
 * A rough guide for a day from its flying hours (10 to 17). Limits are for paragliders: surface wind 6 / 9 m/s,
 * gusts 9 / 12 m/s, wind at 850 hPa 9 / 13 m/s, rain chance 40 / 70 % or rain of 0.5 / 1 mm in an hour,
 * CAPE 500 / 1200 J/kg.
 */
export function flyability(hours: readonly Hour[]): { level: Flyability; reasons: Reason[] } {
  const day = hours.filter(flying);
  if (!day.length) return { level: 'poor', reasons: [] };
  const rain = maxOf(day, (h) => h.rain);
  const chance = maxOf(day, (h) => h.rainChance);
  const checks: [Reason, boolean, boolean][] = [
    ['wind', maxOf(day, (h) => h.wind10) >= 6, maxOf(day, (h) => h.wind10) >= 9],
    ['gust', maxOf(day, (h) => h.gust) >= 9, maxOf(day, (h) => h.gust) >= 12],
    ['windAloft', maxOf(day, (h) => h.wind850) >= 9, maxOf(day, (h) => h.wind850) >= 13],
    ['rain', chance >= 40 || rain >= 0.5, chance >= 70 || rain >= 1],
    ['storm', maxOf(day, (h) => h.cape) >= 500, maxOf(day, (h) => h.cape) >= 1200]
  ];
  let level: Flyability = 'good';
  const reasons: Reason[] = [];
  // Without wind data the day cannot look good.
  if ([(h: Hour) => h.wind10, (h: Hour) => h.gust, (h: Hour) => h.wind850].some((f) => Number.isNaN(maxOf(day, f)))) {
    level = 'marginal';
    reasons.push('missing');
  }

  for (const [reason, marginal, poor] of checks) {
    if (poor) level = 'poor';
    else if (marginal && level === 'good') level = 'marginal';
    if (marginal) reasons.push(reason);
  }

  return { level, reasons };
}

/** A short summary of a day for its card. Heights in m MSL. */
export function daySummary(hours: readonly Hour[], ground: number) {
  const noon = hours.find((h) => h.time.slice(11, 13) === '13') ?? hours[Math.floor(hours.length / 2)];
  const day = hours.filter(flying);
  return {
    wind10: noon?.wind10 ?? NaN,
    dir10: noon?.dir10 ?? NaN,
    wind1500: noon ? windAt(noon, 1500, ground) : NaN,
    cloudBase: noon ? ground + cloudBase(noon) : NaN,
    rainChance: maxOf(day, (h) => h.rainChance),
    /** Highest boundary layer in the flying hours, a simple thermal height. */
    thermalTop: ground + maxOf(day, (h) => h.blh),
    ...flyability(hours)
  };
}

/** Wind at one grid point for every hour, at 850 and 700 hPa. */
export interface GridPoint {
  lat: number;
  lon: number;
  times: string[];
  speed: Record<850 | 700, number[]>;
  dir: Record<850 | 700, number[]>;
}

/** Points of a size x size grid around a place, `step` degrees apart. */
export function gridAround(lat: number, lon: number, size = 5, step = 0.25): { lat: number; lon: number }[] {
  const half = (size - 1) / 2;
  return Array.from({ length: size * size }, (_, i) => ({
    lat: +(lat + (Math.floor(i / size) - half) * step).toFixed(2),
    lon: +(lon + ((i % size) - half) * step).toFixed(2)
  }));
}

/** Wind aloft for many points in one request. Kept in the browser for one hour like the forecast. */
export async function loadWindGrid(
  points: readonly { lat: number; lon: number }[],
  options?: LoadOptions
): Promise<GridPoint[]> {
  const lats = points.map((p) => p.lat.toFixed(2)).join(',');
  const lons = points.map((p) => p.lon.toFixed(2)).join(',');
  const url = `${BASE}?latitude=${lats}&longitude=${lons}&hourly=${WIND_ALOFT.join(',')}&wind_speed_unit=ms&timezone=auto&forecast_days=${DAYS}`;
  const body = await cachedJson(url, `grid.${lats}.${lons}`, options);

  // One location answers with an object, several with an array.
  const list = (Array.isArray(body) ? body : [body]) as { hourly?: Hourly }[];
  return points.map((p, i) => {
    const h = list[i]?.hourly ?? {};
    const series = (k: string) => (h[k] ?? []).map(num);
    return {
      ...p,
      times: (h.time ?? []).map(String),
      speed: { 850: series('wind_speed_850hPa'), 700: series('wind_speed_700hPa') },
      dir: { 850: series('wind_direction_850hPa'), 700: series('wind_direction_700hPa') }
    };
  });
}
