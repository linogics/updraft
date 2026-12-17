import type { PhaseKind } from '@linogics/updraft-analysis/domain/model';

import type { CoachItem } from './figures';

const KINDS: PhaseKind[] = ['thermalling', 'gliding', 'searching'];

export function timeBudget(items: CoachItem[]): { kind: PhaseKind; seconds: number; share: number }[] | null {
  const sums = KINDS.map((kind) => ({ kind, seconds: items.reduce((s, i) => s + i.figures.seconds[kind], 0) }));
  const total = sums.reduce((s, x) => s + x.seconds, 0);
  return total ? sums.map((x) => ({ ...x, share: x.seconds / total })) : null;
}
