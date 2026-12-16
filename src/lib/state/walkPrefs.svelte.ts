import { DEFAULT_WALK_SPEEDS, parseWalkSpeeds, type WalkSpeeds } from '#lib/domain/walk';

const KEY = 'walkSpeeds';

// Storage can throw (private mode, blocked site data), then the speeds are the defaults.
function load(): WalkSpeeds {
  try {
    return parseWalkSpeeds(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return DEFAULT_WALK_SPEEDS;
  }
}

/** Walking speeds of the planner, kept in this browser. */
class WalkPrefs {
  speeds = $state.raw<WalkSpeeds>(typeof localStorage === 'undefined' ? DEFAULT_WALK_SPEEDS : load());

  /** Changes speeds. A value that is no positive number gives the default. */
  set(patch: Partial<WalkSpeeds>) {
    this.speeds = parseWalkSpeeds({ ...this.speeds, ...patch });
    try {
      localStorage.setItem(KEY, JSON.stringify(this.speeds));
    } catch {
      // Not persisted, the speeds still apply for this session.
    }
  }
}

export const walkPrefs = new WalkPrefs();
