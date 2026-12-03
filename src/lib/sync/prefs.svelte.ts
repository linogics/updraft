import { parseAirspacePrefs } from '#lib/airspace/prefs';
import { airspacePrefs } from '#lib/airspace/prefs.svelte';
import { parseAltRef } from '#lib/state/altRefPrefs';
import { altRefPrefs } from '#lib/state/altRefPrefs.svelte';
import { glide } from '#lib/state/glide.svelte';
import { parseThermalPrefs } from '#lib/state/thermalPrefs';
import { thermalPrefs } from '#lib/state/thermalPrefs.svelte';
import { unitPrefs } from '#lib/state/units.svelte';
import { xcPrefs } from '#lib/state/xcPrefs.svelte';
import { parseThermalOverlayPrefs } from '#lib/thermals/prefs';
import { thermalOverlayPrefs } from '#lib/thermals/prefs.svelte';
import { parseUnits } from '#lib/ui/units';

import type { PrefsLocal, PrefsSync } from './prefs';

/**
 * The prefs that follow the account. Layouts, language, sync settings and every token stay on the device.
 * Each entry reads the value and applies a checked one from the server.
 */
const SYNCED: Record<string, { read: () => unknown; apply: (v: unknown) => void }> = {
  units: { read: () => unitPrefs.units, apply: (v) => unitPrefs.set(parseUnits(v)) },
  xcLeague: { read: () => xcPrefs.league, apply: (v) => typeof v === 'string' && xcPrefs.set(v) },
  xcEnabled: { read: () => xcPrefs.enabled, apply: (v) => typeof v === 'boolean' && xcPrefs.setEnabled(v) },
  altRef: { read: () => altRefPrefs.ref, apply: (v) => altRefPrefs.set(parseAltRef(v)) },
  glide: {
    read: () => glide.inputs,
    apply: (v) => {
      const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
      glide.set(Object.fromEntries(Object.entries(o).filter(([k, n]) => k in glide.inputs && Number.isFinite(n))));
    }
  },
  thermalPrefs: {
    read: () => ({ columns: thermalPrefs.columns, labels: thermalPrefs.labels }),
    apply: (v) => thermalPrefs.set(parseThermalPrefs(v))
  },
  airspacePrefs: {
    read: () => ({
      show: airspacePrefs.show,
      classes: airspacePrefs.classes,
      maxFloor: airspacePrefs.maxFloor,
      opacity: airspacePrefs.opacity
    }),
    apply: (v) => airspacePrefs.set(parseAirspacePrefs(v))
  },
  thermalOverlayPrefs: {
    read: () => ({
      enabled: thermalOverlayPrefs.enabled,
      thermals: thermalOverlayPrefs.thermals,
      skyways: thermalOverlayPrefs.skyways,
      thermalsOpacity: thermalOverlayPrefs.thermalsOpacity,
      skywaysOpacity: thermalOverlayPrefs.skywaysOpacity,
      month: thermalOverlayPrefs.month,
      time: thermalOverlayPrefs.time
    }),
    apply: (v) => thermalOverlayPrefs.set(parseThermalOverlayPrefs(v))
  }
};

export const localPrefs: PrefsLocal = {
  read: () => Object.fromEntries(Object.entries(SYNCED).map(([k, p]) => [k, p.read()])),
  apply: (key, value) => SYNCED[key]?.apply(value)
};

/** Tells `prefs` after each local change. Returns the stop function. */
export function watchPrefs(prefs: PrefsSync): () => void {
  return $effect.root(() => {
    $effect(() => prefs.changed());
  });
}
