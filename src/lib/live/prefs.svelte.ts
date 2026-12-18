const KEY = 'liveLayer';

function load(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** Whether the studio draws the live pilots. Kept in this browser. */
class LiveLayerPrefs {
  enabled = $state(typeof localStorage === 'undefined' ? false : load());

  set(on: boolean) {
    this.enabled = on;
    try {
      localStorage.setItem(KEY, on ? '1' : '0');
    } catch {
      // Storage can be blocked. The choice then lasts for this visit only.
    }
  }
}

export const liveLayerPrefs = new LiveLayerPrefs();
