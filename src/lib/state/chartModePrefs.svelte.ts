import { type ChartMode, parseChartMode } from './chartModePrefs';

const KEY = 'chartMode';

// Storage can throw (private mode, blocked site data). The pref then resets to altitude.
function load(): ChartMode {
  try {
    return parseChartMode(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return 'alt';
  }
}

/** What the studio chart plots, kept in this browser (not in the scene URL). */
class ChartModePrefs {
  mode = $state<ChartMode>(typeof localStorage === 'undefined' ? 'alt' : load());

  set(mode: ChartMode) {
    this.mode = mode;
    try {
      localStorage.setItem(KEY, JSON.stringify(mode));
    } catch {
      // Not persisted, the choice still applies for this session.
    }
  }
}

export const chartModePrefs = new ChartModePrefs();
