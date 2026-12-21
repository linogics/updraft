import { type Polar, validPolar } from './polar';

export const GLIDER_CLASSES = ['A', 'B', 'C', 'D', 'CCC', 'hang'] as const;
export type GliderClass = (typeof GLIDER_CLASSES)[number];

export const GLIDER_PATTERNS = ['plain', 'chevron', 'stripes'] as const;
export type GliderPattern = (typeof GLIDER_PATTERNS)[number];

/** A wing of the pilot, with the colours for the 3D view and an optional polar. */
export interface Glider {
  id: string;
  /** The name flights are linked by, as in the IGC glider type or the edited glider field. */
  name: string;
  brand: string;
  model: string;
  size: string;
  /** Empty when not set. */
  class: GliderClass | '';
  colors: { main: string; accent: string; detail: string };
  /** How the 3D wing uses the colours. Missing means plain. */
  pattern?: GliderPattern;
  polar: Polar | null;
  /** The day the next check is due, YYYY-MM-DD. Missing when not set. */
  checkDue?: string;
  /** Epoch ms. */
  createdAt: number;
  updatedAt: number;
}

export const DEFAULT_COLORS: Glider['colors'] = { main: '#e63946', accent: '#f1faee', detail: '#1d3557' };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

const isDay = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return false;
  const t = Date.parse(v);
  return Number.isFinite(t) && new Date(t).toISOString().startsWith(v);
};

export function parsePolar(raw: unknown): Polar | null {
  if (!isObj(raw)) return null;
  const { vMinSink, minSink, vBestGlide, bestGlide, vTop, vStall } = raw;
  if (![vMinSink, minSink, vBestGlide, bestGlide, vTop].every(isNum)) return null;
  if (vStall !== undefined && !isNum(vStall)) return null;
  const polar = { vMinSink, minSink, vBestGlide, bestGlide, vTop, ...(vStall !== undefined && { vStall }) } as Polar;
  return validPolar(polar) ? polar : null;
}

/** Checks stored or received data. Returns a clean copy, or null when any field is invalid. */
export function parseGlider(raw: unknown): Glider | null {
  if (!isObj(raw) || !isObj(raw.colors)) return null;
  const { id, name, brand, model, size, createdAt, updatedAt, colors } = raw;
  if (typeof id !== 'string' || !id || typeof name !== 'string' || !name.trim()) return null;
  if (typeof brand !== 'string' || typeof model !== 'string' || typeof size !== 'string') return null;
  if (!(GLIDER_CLASSES as readonly unknown[]).includes(raw.class) && raw.class !== '') return null;
  if (!isHex(colors.main) || !isHex(colors.accent) || !isHex(colors.detail)) return null;
  if (raw.pattern !== undefined && !(GLIDER_PATTERNS as readonly unknown[]).includes(raw.pattern)) return null;
  if (raw.checkDue !== undefined && !isDay(raw.checkDue)) return null;
  if (!isNum(createdAt) || !isNum(updatedAt)) return null;

  // A polar that is stored but not valid is an error, a missing one is not.
  const polar = raw.polar === null ? null : parsePolar(raw.polar);
  if (raw.polar !== null && !polar) return null;
  return {
    id,
    name,
    brand,
    model,
    size,
    class: raw.class as Glider['class'],
    colors: { main: colors.main, accent: colors.accent, detail: colors.detail },
    ...(raw.pattern !== undefined && { pattern: raw.pattern as GliderPattern }),
    polar,
    ...(raw.checkDue !== undefined && { checkDue: raw.checkDue }),
    createdAt,
    updatedAt
  };
}

/** Days before the check from which the app and the server remind the pilot. */
const CHECK_NOTICE_DAYS = 30;

/** What to tell about a check on the day `today`, both YYYY-MM-DD. Null while the check is far away or not set. */
export function checkNotice(checkDue: string | undefined, today: string): 'soon' | 'overdue' | null {
  if (!checkDue) return null;
  const days = (Date.parse(checkDue) - Date.parse(today)) / 86_400_000;
  return days < 0 ? 'overdue' : days <= CHECK_NOTICE_DAYS ? 'soon' : null;
}

/** Whether a flight's glider text names this profile. Case and outer spaces do not count. */
export const sameGlider = (a: string | null | undefined, b: string): boolean =>
  !!a && a.trim().toLowerCase() === b.trim().toLowerCase();
