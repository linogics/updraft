import { analyzeFlight } from '@linogics/updraft-analysis/domain/analysis/analyze';
import { LOW_AGL } from '@linogics/updraft-analysis/domain/analysis/safety';
import type { Fix, Flight } from '@linogics/updraft-analysis/domain/model';

import { groundSeries } from '../map/groundHeights';
import { slopePicks, slopeSeries } from '../map/slope';
import { coachFigures, heightsAboveGround, terrainFigures } from './figures';
import type { Computed } from './local';

self.onmessage = async (e: MessageEvent<{ fixes: Fix[]; terrain: boolean }>) => {
  try {
    const { fixes, terrain } = e.data;
    // The analysis reads the track only.
    const a = analyzeFlight({ fixes } as Flight);
    const out: Computed = { figures: coachFigures(fixes, a) };

    if (terrain) {
      // Offline or a tile error leaves the terrain figures out, a later run tries again.
      try {
        const ground = await groundSeries(fixes);
        const agl = heightsAboveGround(fixes, ground);
        const slope = a.wind.samples.length
          ? await slopeSeries(
              fixes,
              slopePicks(fixes.length, (i) => agl[i] < LOW_AGL)
            )
          : undefined;
        out.terrain = terrainFigures(fixes, a, ground, slope);
      } catch (err) {
        console.warn('No ground heights for the coach', err);
      }
    }

    self.postMessage({ out });
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};
