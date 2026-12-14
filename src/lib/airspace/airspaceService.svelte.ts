import type { Airspace, AirspaceEvent, AirspaceService } from '#lib/plugins/api';
import { airspaceSchema } from '#lib/plugins/coreSchemas';
import { eventsOf } from '#lib/plugins/events.svelte';
import { services } from '#lib/plugins/services';

import { classOf, featureColor, ISA_QNH, isVisible, limitHeight, limitsOf, SKIPPED_TYPES } from './model';
import { openAirFiles } from './openairFiles.svelte';
import { airspacePrefs } from './prefs.svelte';
import { type AirspaceFeature, loadAirspaces } from './tiles';

export const AIRSPACE_SERVICE = 'updraft/airspace@1';

/** Largest side of a requested box in degrees, up to about 30 openAIP tiles at zoom 9. */
const MAX_SIDE = 3;

type Box = [number, number, number, number];

function checkBox(bbox: unknown): Box {
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    throw new Error('The box must be [west, south, east, north] in degrees.');
  }

  const [w, s, e, n] = bbox as Box;
  if (w > e || s > n || e - w > MAX_SIDE || n - s > MAX_SIDE) {
    throw new Error(`The box must have west <= east, south <= north and sides of at most ${MAX_SIDE} degrees.`);
  }

  return [w, s, e, n];
}

function touches(f: AirspaceFeature, [w, s, e, n]: Box): boolean {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const poly of polys) {
    for (const [x, y] of poly[0]) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }

  return x0 <= e && x1 >= w && y0 <= n && y1 >= s;
}

/** Plain copy of a feature for plugins. */
export function toAirspace(f: AirspaceFeature): Airspace {
  const p = f.properties;
  const { lower, upper } = limitsOf(p);
  return {
    name: typeof p.name === 'string' || typeof p.name === 'number' ? String(p.name) : '',
    class: classOf(p.icao_class),
    color: featureColor(p),
    lower,
    upper,
    // A copy, so a plugin that changes it cannot change what the map draws.
    polygons: $state.snapshot(f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)
  };
}

/** The shown airspaces touching a box: openAIP with the map filter, and the own OpenAir files. */
export async function shownAirspaces(bbox: Box): Promise<Airspace[]> {
  const { show, key, classes, maxFloor } = airspacePrefs;
  const own = openAirFiles.visibleFeatures;
  const open = show && key ? await loadAirspaces(bbox, key) : [];
  return [
    ...open.filter(
      (f) =>
        !SKIPPED_TYPES.includes(String(f.properties.type).toLowerCase()) &&
        isVisible(f.properties, { classes, maxFloor })
    ),
    ...own
  ]
    .filter((f) => touches(f, bbox))
    .map(toAirspace);
}

/** Provides `updraft/airspace@1` for the whole app. Returns the unregister function. */
export function provideAirspaceService() {
  return services.provide(
    AIRSPACE_SERVICE,
    (): AirspaceService =>
      Object.freeze<AirspaceService>({
        on: eventsOf<AirspaceEvent>(AIRSPACE_SERVICE, {
          change: () => {
            void airspacePrefs.show;
            void airspacePrefs.key;
            void airspacePrefs.classes;
            void airspacePrefs.maxFloor;
            void openAirFiles.visibleFeatures;
          }
        }),
        features: async (bbox) => shownAirspaces(checkBox(bbox)),
        // shortcut: flight levels use ISA pressure because a planned day has no QNH. Use a forecast QNH once there is one.
        height: (limit, ground) => limitHeight(limit, { qnh: ISA_QNH, ground })
      }),
    'updraft',
    airspaceSchema
  );
}
