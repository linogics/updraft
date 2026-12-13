import { describe, expect, it } from 'vitest';

import { parseChartMode, parseChartSecond } from './chartModePrefs';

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
