import type { Fix } from '@linogics/updraft-analysis/domain/model';
import type { XcScore } from '@linogics/updraft-analysis/xc/types';

import { leagueOf } from './leagues';

export type { XcScore } from '@linogics/updraft-analysis/xc/types';

/**
 * Scores a track in a worker. Resolves null when the track has no scorable route, rejects on solver errors.
 * With `freeOnly` only the free route rules of the league are solved.
 */
export function scoreFlight(fixes: Fix[], league: string, freeOnly = false): Promise<XcScore | null> {
  const all = leagueOf(league)?.rules;
  if (!all) return Promise.reject(new Error(`Unknown league "${league}".`));
  const rules = freeOnly ? all.filter((r) => r.type === 'free') : all;
  if (!rules.length) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./score.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ score?: XcScore | null; error?: string }>) => {
      worker.terminate();
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data.score ?? null);
    };

    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message));
    };

    worker.postMessage({ fixes, league, rules });
  });
}
