import { describe, expect, it } from 'vitest';

import { DEFAULT_CHOICE, percentileRange, resolveRange, type TrackValueFlight, valueSeries } from './trackScale';

const flight = (alt: number[], ground?: number[]): TrackValueFlight =>
  ({
    analysis: { vario: alt.map(() => 1), speed: alt.map(() => 10), phases: [] },
    flight: { fixes: alt.map((a, i) => ({ t: i * 1000, lat: 0, lon: 0, alt: a })) },
    ground: ground && Float32Array.from(ground),
    altOffset: 0
  }) as unknown as TrackValueFlight;

describe('percentileRange', () => {
  it('cuts the outer 2 percent on both sides', () => {
    const v = Array.from({ length: 101 }, (_, i) => i);
    expect(percentileRange([v])).toEqual({ min: 2, max: 98 });
  });

  it('spans all series and skips NaN', () => {
    expect(percentileRange([[NaN, 10], [20]], 0, 1)).toEqual({ min: 10, max: 20 });
  });

  it('is null without a value', () => {
    expect(percentileRange([[NaN], []])).toBeNull();
  });
});

describe('valueSeries', () => {
  it('has NaN agl until the ground is there', () => {
    expect(Array.from(valueSeries(flight([100, 200]), 'agl'))).toEqual([NaN, NaN]);
    expect(Array.from(valueSeries(flight([100, 200], [40, 50]), 'agl'))).toEqual([60, 150]);
  });
});

describe('resolveRange', () => {
  const auto = { auto: true, min: 0, max: 1 };

  it('follows the data in auto and the typed range otherwise', () => {
    const f = [flight([100, 500])];
    expect(resolveRange(f, 'altitude', { ...auto, auto: false, min: 0, max: 3000 })).toEqual({ min: 0, max: 3000 });
    expect(resolveRange(f, 'altitude', auto)).toEqual({ min: 100, max: 500 });
  });

  it('falls back to auto for a typed range with min not below max', () => {
    expect(resolveRange([flight([100, 500])], 'altitude', { auto: false, min: 5, max: 5 })).toEqual({
      min: 100,
      max: 500
    });
  });

  it('keeps vario around zero and gives a flat range a width', () => {
    expect(resolveRange([flight([1, 2])], 'vario', { ...auto, min: 0, max: 0 })).toEqual({ min: -0.1, max: 1 });
    expect(resolveRange([flight([7, 7])], 'altitude', auto)).toEqual({ min: 7, max: 8 });
  });

  it('is null while there is no value', () => {
    expect(resolveRange([flight([100])], 'agl', DEFAULT_CHOICE.agl)).toBeNull();
  });
});
