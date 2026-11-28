import { parseThermalOverlayPrefs, type ThermalOverlayDraw, type ThermalOverlayPrefsValue } from './prefs';

const KEY = 'thermalOverlayPrefs';

// Storage can throw (private mode, blocked site data). Prefs then just reset to the defaults.
function load(): ThermalOverlayPrefsValue {
  try {
    return parseThermalOverlayPrefs(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return parseThermalOverlayPrefs(null);
  }
}

const initial = typeof localStorage === 'undefined' ? parseThermalOverlayPrefs(null) : load();

/** Thermal and skyway overlay prefs, kept in this browser (not in the shareable URL). */
class ThermalOverlayPrefs {
  enabled = $state(initial.enabled);
  thermals = $state(initial.thermals);
  skyways = $state(initial.skyways);
  thermalsOpacity = $state(initial.thermalsOpacity);
  skywaysOpacity = $state(initial.skywaysOpacity);
  month = $state(initial.month);
  time = $state(initial.time);

  get showThermals() {
    return this.enabled && this.thermals;
  }
  get showSkyways() {
    return this.enabled && this.skyways;
  }

  /** What the map layers draw. */
  get draw(): ThermalOverlayDraw {
    return {
      thermals: this.showThermals,
      skyways: this.showSkyways,
      thermalsOpacity: this.thermalsOpacity,
      skywaysOpacity: this.skywaysOpacity,
      month: this.month,
      time: this.time
    };
  }

  set(patch: Partial<ThermalOverlayPrefsValue>) {
    Object.assign(this, patch);
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({
          enabled: this.enabled,
          thermals: this.thermals,
          skyways: this.skyways,
          thermalsOpacity: this.thermalsOpacity,
          skywaysOpacity: this.skywaysOpacity,
          month: this.month,
          time: this.time
        })
      );
    } catch {
      // Not persisted, the choice still applies for this session.
    }
  }
}

export const thermalOverlayPrefs = new ThermalOverlayPrefs();
