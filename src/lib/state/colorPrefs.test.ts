import { describe, expect, it } from 'vitest';

import { parseColorPrefs } from './colorPrefs';

describe('parseColorPrefs', () => {
  it('hides wind arrows by default and keeps a stored choice', () => {
    expect(parseColorPrefs(null).windArrows).toBe(false);
    expect(parseColorPrefs({ windArrows: true }).windArrows).toBe(true);
    expect(parseColorPrefs({ windArrows: 1 }).windArrows).toBe(false);
  });

  it('hides the wing by default and clamps its size to 1..20', () => {
    expect(parseColorPrefs(null)).toMatchObject({ showWing: false, wingScale: 5 });
    expect(parseColorPrefs({ showWing: true, wingScale: 50 })).toMatchObject({ showWing: true, wingScale: 20 });
    expect(parseColorPrefs({ wingScale: 0 }).wingScale).toBe(1);
  });

  it('defaults to a shown legend, fixed vario and auto for the rest', () => {
    const p = parseColorPrefs(null);
    expect(p.legend).toBe(true);
    expect(p.scales.vario).toEqual({ auto: false, min: -5, max: 5 });
    expect(p.scales.altitude.auto).toBe(true);
  });

  it('keeps valid stored fields and drops the rest', () => {
    const p = parseColorPrefs({ legend: false, scales: { altitude: { auto: false, min: 100, max: 'x' }, speed: 3 } });
    expect(p.legend).toBe(false);
    expect(p.scales.altitude).toEqual({ auto: false, min: 100, max: 3000 });
    expect(p.scales.speed.auto).toBe(true);
  });

  it('survives garbage', () => {
    expect(parseColorPrefs('nope').legend).toBe(true);
    expect(parseColorPrefs({ scales: 5 }).scales.glide.auto).toBe(true);
  });
});
