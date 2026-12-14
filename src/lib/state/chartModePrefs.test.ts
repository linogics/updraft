import { describe, expect, it } from 'vitest';

import { parseChartMode, parseChartScales, parseChartSecond } from './chartModePrefs';

describe('parseChartMode', () => {
  it('keeps known modes and defaults everything else to alt', () => {
    expect(parseChartMode('speed')).toBe('speed');
    expect(parseChartMode('vario')).toBe('vario');
    expect(parseChartMode('alt')).toBe('alt');
    expect(parseChartMode(null)).toBe('alt');
    expect(parseChartMode('x')).toBe('alt');
  });
});

describe('parseChartSecond', () => {
  it('keeps a known mode other than the primary and defaults to none', () => {
    expect(parseChartSecond('vario', 'alt')).toBe('vario');
    expect(parseChartSecond('alt', 'alt')).toBeNull();
    expect(parseChartSecond('x', 'alt')).toBeNull();
    expect(parseChartSecond(null, 'alt')).toBeNull();
  });
});

describe('parseChartScales', () => {
  it('keeps valid choices per mode and defaults everything else to auto', () => {
    const s = parseChartScales({ alt: { auto: false, min: 500, max: 3000 }, speed: { auto: 'x', min: 'y' } });
    expect(s.alt).toEqual({ auto: false, min: 500, max: 3000 });
    expect(s.speed.auto).toBe(true);
    expect(Number.isFinite(s.speed.min)).toBe(true);
    expect(s.wind.auto).toBe(true);
    expect(parseChartScales(null).vario.auto).toBe(true);
  });
});
