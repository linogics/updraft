// The solver must load first: one of its dependencies replaces Array.prototype.findLast.
import '../club/league.ts';

import { describe, expect, it } from 'vitest';

import { straight } from '../domain/testing/tracks.ts';
import { scoreTaskFlight } from './scoring.ts';

const T0 = Date.UTC(2026, 6, 15, 10);
const A = { lat: 47.5, lon: 11.1 };

describe('a race start next to the solver', () => {
  it('takes the last gate before the crossing', () => {
    const fixes = straight({ t: T0, ...A, alt: 1500 }, { headingDeg: 90, speed: 10, climb: 0, duration: 600 });
    const r = scoreTaskFlight(
      fixes,
      [
        { ...A, type: 'sss', radius: 1000 },
        { lat: 47.5, lon: 11.3 }
      ],
      {
        sss: { type: 'race', direction: 'exit', gates: ['09:00:00', '10:00:00'] },
        goal: { type: 'cylinder', deadline: null }
      }
    );

    expect(r.gate).toBe(T0);
    expect(r.startTime).toBe(T0);
  });
});
