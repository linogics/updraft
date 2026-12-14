import { distance } from '@linogics/updraft-analysis/domain/geo';
import type { Flight } from '@linogics/updraft-analysis/domain/model';

import type { OpenAirRecord } from '../airspace/openairDb';
import type { CameraTracks } from '../domain/cameraPath';
import type { Glider } from '../gliders/glider';
import type { SavedPlan } from '../plan/saved';
import type { FlightSummary, ManualEntry, MetaPatch } from '../plugins/api';

export type { FlightSummary, ManualEntry, MetaPatch };

export interface Backup {
  app: 'updraft';
  version: 1;
  exportedAt: string;
  flights: Flight[];
  manual: FlightSummary[];
  cameraPaths: { key: string; tracks: CameraTracks }[];
  /** Missing in backups from before saved plans. */
  routes?: SavedPlan[];
  /** Missing in backups from before glider profiles. */
  gliders?: Glider[];
  /** Missing in backups from before the plugin list. */
  plugins?: { id: string; name: string; url: string }[];
  /** Own OpenAir airspace files. Missing in older backups. */
  airspaceFiles?: OpenAirRecord[];
  prefs: Record<string, unknown>;
  ionToken?: string;
  openaipKey?: string;
}

export function summarize(flight: Flight): FlightSummary {
  const { fixes, ...meta } = flight;
  let maxAlt = -Infinity;
  let m = 0;
  fixes.forEach((f, i) => {
    maxAlt = Math.max(maxAlt, f.alt);
    if (i) m += distance(fixes[i - 1], f);
  });
  return {
    ...meta,
    fixCount: fixes.length,
    startTime: fixes[0].t,
    endTime: fixes[fixes.length - 1].t,
    maxAlt,
    trackKm: m / 1000,
    hasTrack: true
  };
}
