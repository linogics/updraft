import { type ChartMode, parseChartMode, parseChartSecond } from './chartModePrefs';

const KEY = 'chartMode';
const SECOND_KEY = 'chartSecond';

// Storage can throw (private mode, blocked site data). The prefs then reset to defaults.
function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function save(key: string, value: ChartMode | null) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Not persisted, the choice still applies for this session.
  }
}

/** What the studio chart plots, kept in this browser (not in the scene URL). */
class ChartModePrefs {
  mode = $state<ChartMode>(typeof localStorage === 'undefined' ? 'alt' : parseChartMode(read(KEY)));
  /** Optional second value, drawn thin against its own axis on the right. */
  second = $state<ChartMode | null>(
    typeof localStorage === 'undefined' ? null : parseChartSecond(read(SECOND_KEY), this.mode)
  );

  set(mode: ChartMode) {
    this.mode = mode;
    save(KEY, mode);
    if (this.second === mode) this.setSecond(null);
  }

  setSecond(second: ChartMode | null) {
    this.second = second;
    save(SECOND_KEY, second);
  }
}

export const chartModePrefs = new ChartModePrefs();
