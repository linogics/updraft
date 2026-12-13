import { DEFAULT_CHOICE, type ScaleChoice, VALUE_MODES, type ValueMode } from '#lib/ui/trackScale';

export interface ColorPrefsValue {
  /** Colour legend in the 2D and 3D view. */
  legend: boolean;
  /** Wind arrow at each climb in the 2D and 3D view. */
  windArrows: boolean;
  /** Scale choice per value mode, range in SI units. */
  scales: Record<ValueMode, ScaleChoice>;
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Validates stored prefs field by field. Anything unusable falls back to the default. */
export function parseColorPrefs(raw: unknown): ColorPrefsValue {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const stored = (o.scales && typeof o.scales === 'object' ? o.scales : {}) as Record<string, Record<string, unknown>>;
  const scales = {} as Record<ValueMode, ScaleChoice>;
  for (const mode of VALUE_MODES) {
    const d = DEFAULT_CHOICE[mode];
    const s = stored[mode] ?? {};
    scales[mode] = {
      auto: typeof s.auto === 'boolean' ? s.auto : d.auto,
      min: num(s.min, d.min),
      max: num(s.max, d.max)
    };
  }

  return {
    legend: typeof o.legend === 'boolean' ? o.legend : true,
    windArrows: typeof o.windArrows === 'boolean' ? o.windArrows : false,
    scales
  };
}
