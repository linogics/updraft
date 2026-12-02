import type { StudioState } from '#lib/state/studio.svelte';

import { findCrossings } from './crossings';
import { openAirFiles } from './openairFiles.svelte';
import { airspacePrefs } from './prefs.svelte';
import { qnhState } from './qnh.svelte';
import { studioAirspaces } from './studioAirspaces.svelte';
import { findViolations } from './violations';

/** Crossings and violations of the selected studio flight, computed once for the chart and the airspace panel. */
class AirspaceChecks {
  /** Set by the studio page, null in the planner. */
  studio: StudioState | null = $state.raw(null);

  crossings = $derived.by(() => {
    const sel = this.studio?.selected;
    const { show, key, classes, maxFloor } = airspacePrefs;
    const features = [...(show && key ? studioAirspaces.features : []), ...openAirFiles.visibleFeatures];
    return sel && features.length ? findCrossings(sel.flight.fixes, features, { classes, maxFloor }) : [];
  });

  violations = $derived.by(() => {
    const sel = this.studio?.selected;
    return sel ? findViolations(sel.flight.fixes, sel.ground, this.crossings, qnhState.hpa) : [];
  });
}

export const airspaceChecks = new AirspaceChecks();
