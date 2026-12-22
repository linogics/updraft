import { m } from '../paraglide/messages';
import { getLocale } from '../paraglide/runtime';

const pad = (n: number) => String(n).padStart(2, '0');

/** Elapsed playback time as a clock, h:mm:ss or m:ss. Use formatDuration for lengths of time. */
export function formatElapsed(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/** Airtime as "3 h 12 min" or "35 min", so it reads as a duration and never as a clock. */
export function formatAirtime(ms: number): string {
  const min = Math.round(ms / 60_000);
  return min < 60 ? m.airtime_minutes({ min }) : m.airtime_hours({ h: Math.floor(min / 60), min: pad(min % 60) });
}

/** The one duration style: "45 s", "36 min" or "1 h 05 min". Seconds only show below one minute. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return s < 60 ? m.airtime_seconds({ s }) : formatAirtime(s * 1000);
}

/** Clock time (HH:MM:SS, 24 h) of a Unix ms timestamp in the given or local time zone. */
export function formatClock(t: number, timeZone?: string): string {
  return new Intl.DateTimeFormat(getLocale(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone
  }).format(t);
}

/** Decimals in the current locale (decimal comma in de and fr), no grouping separators. */
export function formatNumber(v: number, digits = 0, minDigits = digits): string {
  return new Intl.NumberFormat(getLocale(), {
    minimumFractionDigits: minDigits,
    maximumFractionDigits: digits,
    useGrouping: false
  }).format(v);
}

/** A share of 1 as a whole percentage. */
export function formatPercent(v: number): string {
  // `|| 0` turns -0 into 0, which would else read as "-0".
  return `${formatNumber(Math.round(v * 100) || 0)} %`;
}

/** Calendar date (YYYY-MM-DD) in the one app date style, e.g. "Jul 18, 2026", without time zone shift. */
export function formatDate(iso: string, locale: string = getLocale()): string {
  const [y, mo, d] = iso.split('-').map(Number);
  const t = Date.UTC(y, mo - 1, d);
  // Intl throws on an invalid time, so a malformed date shows as stored.
  return Number.isFinite(t) ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(t) : iso;
}

/** Unix ms timestamp as date and time in the one app style, in the given or local time zone. */
export function formatDateTime(t: number, locale: string = getLocale(), timeZone?: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(t);
}
