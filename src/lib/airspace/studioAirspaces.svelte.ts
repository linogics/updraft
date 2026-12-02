import type { StudioState } from '#lib/state/studio.svelte';

import { airspacePrefs } from './prefs.svelte';
import { fetchQnh } from './qnh';
import { qnhState } from './qnh.svelte';
import { type AirspaceFeature, loadAirspaces } from './tiles';

/** openAIP features around the studio flights, shared by the 3D view and the chart. */
class StudioAirspaces {
  features: AirspaceFeature[] = $state.raw([]);
  request = '';
  users = 0;

  reset() {
    this.features = [];
    this.request = '';
  }
}

export const studioAirspaces = new StudioAirspaces();

/**
 * Loads airspaces and the day QNH for the studio while airspaces are shown. Call during component init.
 * Every caller runs its own effects, the request id makes the load idempotent.
 */
export function useAirspaces(studio: () => StudioState, enabled: () => boolean = () => true) {
  $effect(() => {
    studioAirspaces.users++;
    return () => {
      if (--studioAirspaces.users > 0) return;
      studioAirspaces.reset();
      qnhState.reset();
    };
  });

  // Fetch airspaces for the loaded flights (+5 km margin), only when the box or key changes.
  $effect(() => {
    const fixes = studio().flights.flatMap((lf) => lf.flight.fixes);
    const key = airspacePrefs.key;
    if (!enabled() || !airspacePrefs.show || !key || !fixes.length) return;
    let s = 90,
      n = -90,
      w = 180,
      e = -180;

    for (const f of fixes) {
      s = Math.min(s, f.lat);
      n = Math.max(n, f.lat);
      w = Math.min(w, f.lon);
      e = Math.max(e, f.lon);
    }

    const dLat = 5 / 111;
    const dLon = dLat / Math.max(0.1, Math.cos((((s + n) / 2) * Math.PI) / 180));
    const bbox: [number, number, number, number] = [w - dLon, s - dLat, e + dLon, n + dLat];
    const id = bbox.map((x) => x.toFixed(3)).join() + key;
    if (id === studioAirspaces.request) return;
    studioAirspaces.request = id;
    loadAirspaces(bbox, key)
      .then((f) => {
        if (studioAirspaces.request === id) studioAirspaces.features = f;
      })
      .catch((err) => console.error(err));
  });

  // Day QNH of the selected flight for flight levels, only while airspaces are shown.
  $effect(() => {
    const fixes = studio().selected?.source.fixes;
    if (!enabled() || !airspacePrefs.show || !airspacePrefs.key || !fixes?.length) return;
    const mid = fixes[fixes.length >> 1];
    let alive = true;
    void fetchQnh(mid.lat, mid.lon, mid.t).then((hpa) => alive && qnhState.set(hpa));
    return () => (alive = false);
  });
}
