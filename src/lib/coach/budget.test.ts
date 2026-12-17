import { describe, expect, it } from 'vitest';

import { timeBudget } from './budget';
import { monthFlight } from './testData';

describe('timeBudget', () => {
  it('is null without flight time', () => {
    expect(timeBudget([])).toBeNull();
  });

  it('shares the time of all flights between the phases', () => {
    const a = monthFlight('2026-05-01', { seconds: { thermalling: 100, gliding: 200, searching: 100 } });
    const b = monthFlight('2026-05-02', { seconds: { thermalling: 200, gliding: 100, searching: 100 } });
    expect(timeBudget([a, b])).toEqual([
      { kind: 'thermalling', seconds: 300, share: 0.375 },
      { kind: 'gliding', seconds: 300, share: 0.375 },
      { kind: 'searching', seconds: 200, share: 0.25 }
    ]);
  });
});
