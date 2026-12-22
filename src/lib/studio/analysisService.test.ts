import { afterEach, describe, expect, it } from 'vitest';

import { services } from '#lib/plugins/services';

import { ANALYSIS_SERVICE, type AnalysisService, provideAnalysisService } from './analysisService.svelte';

describe('updraft/flight-analysis@1', () => {
  afterEach(() => services.unregisterOwner('updraft'));

  it('looks up stats and transitions by id and returns null for unknown ids', () => {
    const stats = {
      duration: 1,
      trackLength: 1,
      straightDistance: 1,
      maxDistanceFromTakeoff: 1,
      maxAlt: 1,
      minAlt: 1,
      takeoffAlt: 1,
      landingAlt: 1,
      maxClimb: 1,
      maxSink: -1,
      phaseShare: { thermalling: 0.3, gliding: 0.5, searching: 0.2 },
      glideRatio: null
    };
    const efficiency = {
      phaseTime: { thermalling: 1, gliding: 2, searching: 3 },
      avgClimb: 1,
      bestClimb: 2,
      climbEfficiency: 0.5,
      skippedLift: null,
      glideSpeed: 10,
      overallSpeed: 5,
      timeLost: 4
    };
    const summary = (count: number) => ({
      count,
      avgStartAlt: null,
      avgEndAlt: null,
      lowestArrival: null,
      avgGlideRatio: null,
      avgSpeed: null
    });
    const studio = {
      flights: [{ flight: { id: 'a' }, analysis: { stats } }],
      efficiencies: { a: efficiency },
      transitionSummary: (_lf: unknown, agl: boolean) => summary(agl ? 2 : 1)
    };
    provideAnalysisService(studio as never);
    const s = services.use<AnalysisService>(ANALYSIS_SERVICE);

    expect(s.stats('a')).toBe(stats);
    expect(s.stats('x')).toBeNull();
    expect(s.efficiency('a')).toBe(efficiency);
    expect(s.efficiency('x')).toBeNull();
    expect(s.transitions('a', 'msl')).toEqual(summary(1));
    expect(s.transitions('a', 'agl')).toEqual(summary(2));
    expect(s.transitions('x', 'msl')).toBeNull();
  });

  it('gives wind on the studio clock, circling and safety', () => {
    const sample = { t: 1000, alt: 1500, speed: 4, direction: 270, quality: 0.9 };
    const wind = { samples: [sample], profile: [], average: { speed: 4, direction: 270 } };
    const circling = {
      thermals: [],
      summary: { leftShare: 0, rightShare: 0, leftClimb: null, rightClimb: null, avgBank: null, avgRadius: null }
    };
    const safety = { lowest: null, lowSaves: [], leeTime: null, strongestWind: null };
    const studio = {
      flights: [{ flight: { id: 'a' }, timeOffset: 500, analysis: { wind, circling } }],
      safety: () => safety
    };
    provideAnalysisService(studio as never);
    const s = services.use<AnalysisService>(ANALYSIS_SERVICE);

    expect(s.wind('a')?.samples[0].t).toBe(1500);
    expect(wind.samples[0].t).toBe(1000);
    expect(s.circling('a')).toBe(circling);
    expect(s.safety('a')).toBe(safety);
    expect(s.wind('x')).toBeNull();
    expect(s.circling('x')).toBeNull();
    expect(s.safety('x')).toBeNull();
  });

  it('has the changed event and refuses unknown ones', () => {
    provideAnalysisService({ flights: [] } as never);
    const s = services.use<AnalysisService>(ANALYSIS_SERVICE);
    s.on('changed', () => {})();
    expect(() => s.on('x' as 'changed', () => {})).toThrow('Unknown event "x" of updraft/flight-analysis@1.');
  });
});
