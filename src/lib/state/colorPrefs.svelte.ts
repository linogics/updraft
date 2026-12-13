import { type ColorPrefsValue, parseColorPrefs } from './colorPrefs';

const KEY = 'colorPrefs';

// Storage can throw (private mode, blocked site data). Prefs then just reset to the defaults.
function load(): ColorPrefsValue {
  try {
    return parseColorPrefs(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return parseColorPrefs(null);
  }
}

/** Track colour legend and scale per value mode, kept in this browser (not in the shareable scene URL). */
class ColorPrefs {
  value = $state.raw<ColorPrefsValue>(typeof localStorage === 'undefined' ? parseColorPrefs(null) : load());

  set(patch: Partial<ColorPrefsValue>) {
    this.value = { ...this.value, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.value));
    } catch {
      // Not persisted, the choice still applies for this session.
    }
  }
}

export const colorPrefs = new ColorPrefs();
