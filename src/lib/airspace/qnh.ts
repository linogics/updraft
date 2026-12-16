const WEEK = 7 * 24 * 3600_000;
const HOUR = 3600_000;
const DAY = 24 * HOUR;

interface Response {
  hourly?: { time?: unknown; pressure_msl?: unknown };
}

const cache = new Map<string, Promise<number | undefined>>();

async function load(lat: number, lon: number, timeMs: number): Promise<number | undefined> {
  const pos = `latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}`;
  const now = Date.now();
  const age = now - timeMs;
  // Forecast days count from today in UTC, the forecast reaches 16 of them.
  const ahead = Math.max(1, Math.floor(timeMs / DAY) - Math.floor(now / DAY) + 1);
  if (ahead > 16) return undefined;
  // The archive lags a few days, so recent flights come from the forecast API with past days.
  const url =
    age < WEEK
      ? `https://api.open-meteo.com/v1/forecast?${pos}&past_days=${Math.min(92, Math.max(0, Math.ceil(age / DAY) + 1))}&forecast_days=${ahead}&hourly=pressure_msl`
      : `https://archive-api.open-meteo.com/v1/archive?${pos}&start_date=${new Date(timeMs).toISOString().slice(0, 10)}&end_date=${new Date(timeMs).toISOString().slice(0, 10)}&hourly=pressure_msl`;
  const res = await fetch(url);
  if (!res.ok) return undefined;
  const { hourly } = (await res.json()) as Response;
  if (!Array.isArray(hourly?.time) || !Array.isArray(hourly.pressure_msl)) return undefined;
  let best: number | undefined;
  // An answer that does not reach the asked time counts as no data.
  let bestDt = HOUR + 1;
  hourly.time.forEach((t, i) => {
    // Times are UTC without a zone suffix.
    const dt = Math.abs(Date.parse(`${String(t)}Z`) - timeMs);
    const v = hourly.pressure_msl as unknown[];
    if (dt < bestDt && typeof v[i] === 'number' && v[i] >= 900 && v[i] <= 1100) {
      bestDt = dt;
      best = v[i];
    }
  });
  return best;
}

/** Sea level pressure in hPa near a place and time (Open-Meteo), or undefined when it cannot be had. */
export function fetchQnh(lat: number, lon: number, timeMs: number): Promise<number | undefined> {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)},${Math.floor(timeMs / HOUR)}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = load(lat, lon, timeMs).catch(() => undefined);
    cache.set(key, hit);
    // Failures are not kept, a later call may succeed.
    void hit.then((v) => v === undefined && cache.delete(key));
  }

  return hit;
}
