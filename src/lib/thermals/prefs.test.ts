import { describe, expect, it } from 'vitest';

import { parseThermalOverlayPrefs } from './prefs';

describe('parseThermalOverlayPrefs', () => {
  it('defaults when nothing is stored', () => {
    expect(parseThermalOverlayPrefs(null)).toEqual({
      enabled: true,
      thermals: false,
      skyways: false,
      thermalsOpacity: 0.6,
      skywaysOpacity: 0.6,
      month: 'all',
      time: 'all'
    });
  });

  it('keeps valid fields and clamps opacity', () => {
    expect(
      parseThermalOverlayPrefs({
        enabled: false,
        thermals: true,
        skyways: true,
        thermalsOpacity: 5,
        skywaysOpacity: 0,
        month: 'jul',
        time: '07'
      })
    ).toEqual({
      enabled: false,
      thermals: true,
      skyways: true,
      thermalsOpacity: 1,
      skywaysOpacity: 0.1,
      month: 'jul',
      time: '07'
    });
  });

  it('falls back for garbage', () => {
    expect(
      parseThermalOverlayPrefs({
        enabled: 'no',
        thermals: 'yes',
        skyways: 1,
        thermalsOpacity: NaN,
        skywaysOpacity: 'x',
        month: 'may',
        time: 7
      })
    ).toEqual(parseThermalOverlayPrefs(null));
  });
});
