import { describe, expect, it } from 'vitest';

import { parseChartMode } from './chartModePrefs';

describe('parseChartMode', () => {
  it('keeps known modes and defaults everything else to alt', () => {
    expect(parseChartMode('speed')).toBe('speed');
    expect(parseChartMode('vario')).toBe('vario');
    expect(parseChartMode('alt')).toBe('alt');
    expect(parseChartMode(null)).toBe('alt');
    expect(parseChartMode('x')).toBe('alt');
  });
});
