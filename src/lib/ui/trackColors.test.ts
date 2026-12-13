import { describe, expect, it } from 'vitest';

import { NO_VALUE_COLOR, phaseColor, sequentialColor, varioColor } from './colors';
import { colorRuns, trackColorAt, valueColor } from './trackColors';
import type { TrackValueFlight } from './trackScale';

describe('colorRuns', () => {
  it('colours each segment by its first fix and merges equal neighbours', () => {
    const colors = ['a', 'a', 'b', 'b', 'b', 'a'];

    // The last fix only ends the final segment, so its own colour is not used.
    expect(colorRuns(colors.length, (i) => colors[i])).toEqual([
      { color: 'a', start: 0, end: 2 },
      { color: 'b', start: 2, end: 5 }
    ]);
  });

  it('is one run for a single colour', () => {
    expect(colorRuns(4, () => 'x')).toEqual([{ color: 'x', start: 0, end: 3 }]);
  });

  it('is empty without a segment', () => {
    expect(colorRuns(0, () => 'x')).toEqual([]);
    expect(colorRuns(1, () => 'x')).toEqual([]);
  });
});

const lf = (alt: number[], ground?: number[]) =>
  ({
    analysis: {
      vario: alt.map(() => 2),
      speed: alt.map((_, i) => i * 10),
      phases: [{ kind: 'thermalling', start: 0, end: alt.length - 1 }]
    },
    flight: { fixes: alt.map((a, i) => ({ t: i * 1000, lat: 0, lon: 0, alt: a })) },
    climbs: { kinds: alt.map(() => 'gliding') },
    ground: ground && Float32Array.from(ground),
    altOffset: 0,
    color: '#123456'
  }) as unknown as Parameters<typeof trackColorAt>[0] & TrackValueFlight;

describe('trackColorAt', () => {
  it('colours altitude and speed on the sequential scale', () => {
    const f = lf([0, 100]);
    expect(trackColorAt(f, 'altitude', false, { min: 0, max: 100 })(1)).toBe(sequentialColor(1));
    expect(trackColorAt(f, 'speed', false, { min: 0, max: 20 })(1)).toBe(sequentialColor(0.5));
  });

  it('is grey without range, ground or glide value', () => {
    expect(trackColorAt(lf([0, 100]), 'altitude')(0)).toBe(NO_VALUE_COLOR);
    expect(trackColorAt(lf([0, 100]), 'agl', false, { min: 0, max: 100 })(0)).toBe(NO_VALUE_COLOR);
    expect(trackColorAt(lf([0, 100], [0, 50]), 'agl', false, { min: 0, max: 100 })(1)).toBe(sequentialColor(0.5));
    // The only phase is thermalling, so there is no glide ratio.
    expect(trackColorAt(lf([100, 0]), 'glide', false, { min: 0, max: 20 })(0)).toBe(NO_VALUE_COLOR);
  });

  it('keeps vario on the diverging scale with the typed range', () => {
    expect(trackColorAt(lf([0, 1]), 'vario', false, { min: -5, max: 2 })(0)).toBe(varioColor(2, -5, 2));
  });

  it('keeps the categorical modes', () => {
    expect(trackColorAt(lf([0, 1]), 'phase')(0)).toBe(phaseColor('thermalling'));
    expect(trackColorAt(lf([0, 1]), 'pilot')(0)).toBe('#123456');
  });
});

describe('valueColor', () => {
  it('buckets in coarse mode so runs stay long', () => {
    const range = { min: 0, max: 1000 };
    expect(valueColor('altitude', 500, range, true)).toBe(valueColor('altitude', 510, range, true));
    expect(valueColor('altitude', 500, range)).not.toBe(valueColor('altitude', 510, range));
    expect(valueColor('vario', 1.1, { min: -5, max: 5 }, true)).toBe(varioColor(1));
  });
});
