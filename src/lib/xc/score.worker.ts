import type { Fix } from '@linogics/updraft-analysis/domain/model';
import { solveFlight } from '@linogics/updraft-analysis/xc/solve';

import type { LeagueRule } from '#lib/plugins/api';

self.onmessage = (e: MessageEvent<{ fixes: Fix[]; league: string; rules: LeagueRule[] }>) => {
  const { fixes, league, rules } = e.data;
  try {
    self.postMessage({ score: solveFlight(fixes, league, rules) });
  } catch (err) {
    self.postMessage({ error: String(err) });
  }
};
