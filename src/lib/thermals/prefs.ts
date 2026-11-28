/** Season filter values of the kk7 tiles. */
export const THERMAL_MONTHS = ['all', 'jan', 'apr', 'jul', 'oct'] as const;
/** Time of day filter values of the kk7 tiles. */
export const THERMAL_TIMES = ['all', '04', '07', '10'] as const;

export type ThermalMonth = (typeof THERMAL_MONTHS)[number];
export type ThermalTime = (typeof THERMAL_TIMES)[number];

export interface ThermalOverlayPrefsValue {
  /** Master switch, the thermals and skyways choices are kept while it is off. */
  enabled: boolean;
  thermals: boolean;
  skyways: boolean;
  thermalsOpacity: number;
  skywaysOpacity: number;
  /** Shared by both layers. */
  month: ThermalMonth;
  time: ThermalTime;
}

/** What the map layers draw, with the master switch already applied. */
export type ThermalOverlayDraw = Omit<ThermalOverlayPrefsValue, 'enabled'>;

function opacity(v: unknown) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0.1, v)) : 0.6;
}

function oneOf<T extends string>(list: readonly T[], v: unknown): T {
  return list.find((x) => x === v) ?? list[0];
}

/** Validates stored prefs field by field. Anything invalid falls back to the default. */
export function parseThermalOverlayPrefs(raw: unknown): ThermalOverlayPrefsValue {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    enabled: o.enabled !== false,
    thermals: o.thermals === true,
    skyways: o.skyways === true,
    thermalsOpacity: opacity(o.thermalsOpacity),
    skywaysOpacity: opacity(o.skywaysOpacity),
    month: oneOf(THERMAL_MONTHS, o.month),
    time: oneOf(THERMAL_TIMES, o.time)
  };
}
