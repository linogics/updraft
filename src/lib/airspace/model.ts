import { m } from '../paraglide/messages';
import { formatAlt, type Units } from '../ui/units';

export type LimitRef = 'GND' | 'MSL' | 'STD';
export interface Limit {
  /** Metres. */
  value: number;
  ref: LimitRef;
}

const FOOT = 0.3048;

/** Converts an openAIP limit. FL is hundreds of feet on the standard datum. Unknown units count as metres. */
export function limitOf(value: number, unit: string, datum: string): Limit {
  if (unit === 'FL') return { value: value * 100 * FOOT, ref: 'STD' };
  const metres = unit === 'FT' ? value * FOOT : value;
  return { value: metres, ref: datum === 'GND' ? 'GND' : datum === 'STD' ? 'STD' : 'MSL' };
}

export const AIRSPACE_CLASSES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'other'] as const;
export type AirspaceClass = (typeof AIRSPACE_CLASSES)[number];

export function classOf(icao: unknown): AirspaceClass {
  const c = typeof icao === 'string' ? icao.toUpperCase() : '';
  return c.length === 1 && (AIRSPACE_CLASSES as readonly string[]).includes(c) ? (c as AirspaceClass) : 'other';
}

export const CLASS_COLORS: Record<AirspaceClass, string> = {
  A: '#c62828',
  B: '#e53935',
  C: '#8e24aa',
  D: '#1565c0',
  E: '#42a5f5',
  F: '#26a69a',
  G: '#9ccc65',
  other: '#757575'
};

/** Own OpenAir features carry their file colour in `color`, openAIP ones use the class colour. */
export const featureColor = (p: AirspaceProps): string =>
  typeof p.color === 'string' ? p.color : CLASS_COLORS[classOf(p.icao_class)];

export function formatLimit(limit: Limit, units: Units): string {
  if (limit.ref === 'STD') return `FL ${Math.round(limit.value / (100 * FOOT))}`;
  if (limit.ref === 'GND') return limit.value === 0 ? 'GND' : `${formatAlt(limit.value, units)} AGL`;
  return `${formatAlt(limit.value, units)} MSL`;
}

/** Feature properties as they come from the openAIP tiles. */
export type AirspaceProps = Record<string, unknown>;

export function airspaceLabel(p: AirspaceProps, units: Units): string {
  const lim = (side: 'lower' | 'upper') =>
    formatLimit(
      limitOf(
        Number(p[`${side}_limit_value`]) || 0,
        String(p[`${side}_limit_unit`]),
        String(p[`${side}_limit_reference_datum`])
      ),
      units
    );
  const cls = classOf(p.icao_class);
  return m.airspace_summary({
    name: typeof p.name === 'string' || typeof p.name === 'number' ? String(p.name) : m.airspace_default_name(),
    cls: cls === 'other' ? m.airspace_no_class() : m.airspace_class({ cls }),
    lower: lim('lower'),
    upper: lim('upper')
  });
}

/** Flight information regions are huge and not drawn. */
export const SKIPPED_TYPES = ['fir', 'uir'];

/** Same rule as the 2D filter: class shown and floor not above the limit. GND floors count as 0. */
export function isVisible(p: AirspaceProps, prefs: { classes: AirspaceClass[]; maxFloor: number }): boolean {
  const lower = limitOf(
    Number(p.lower_limit_value) || 0,
    String(p.lower_limit_unit),
    String(p.lower_limit_reference_datum)
  );
  return prefs.classes.includes(classOf(p.icao_class)) && (lower.ref === 'GND' ? 0 : lower.value) <= prefs.maxFloor;
}

export const ISA_QNH = 1013.25;
const ISA_K = 2.25577e-5;
const ISA_EXP = 5.25588;

/** Lower and upper limit of an openAIP feature. */
export function limitsOf(p: AirspaceProps): { lower: Limit; upper: Limit } {
  const side = (s: 'lower' | 'upper') =>
    limitOf(Number(p[`${s}_limit_value`]) || 0, String(p[`${s}_limit_unit`]), String(p[`${s}_limit_reference_datum`]));
  return { lower: side('lower'), upper: side('upper') };
}

/** Height of a limit in metres MSL. Ground is MSL under the point, QNH is sea level pressure in hPa. */
export function limitHeight(limit: Limit, ctx: { qnh: number; ground: number }): number {
  if (limit.ref === 'MSL') return limit.value;
  if (limit.ref === 'GND') return ctx.ground + limit.value;
  // A flight level is pressure altitude. Find the pressure there, then the height of that pressure under QNH.
  const p = ISA_QNH * (1 - ISA_K * limit.value) ** ISA_EXP;
  return (1 - (p / ctx.qnh) ** (1 / ISA_EXP)) / ISA_K;
}
