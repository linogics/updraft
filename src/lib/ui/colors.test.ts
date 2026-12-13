import { describe, expect, it } from 'vitest';

import { phaseColor, pilotColor, sequentialColor, varioColor } from './colors';

describe('colors', () => {
  it('gives distinct pilot colours and wraps around', () => {
    expect(pilotColor(0)).not.toBe(pilotColor(1));
    expect(pilotColor(0)).toBe(pilotColor(8));
  });

  it('maps vario to a diverging scale with neutral at zero', () => {
    expect(varioColor(0)).toBe('#e5e5e5');
    expect(varioColor(5)).toBe(varioColor(10));
    expect(varioColor(-5)).toBe(varioColor(-10));
    expect(varioColor(3)).not.toBe(varioColor(-3));
  });

  it('has a colour per phase', () => {
    expect(new Set([phaseColor('thermalling'), phaseColor('gliding'), phaseColor('searching')]).size).toBe(3);
  });

  it('scales each side of vario to its own limit', () => {
    expect(varioColor(2, -2, 2)).toBe(varioColor(5));
    expect(varioColor(-1, -1, 4)).toBe(varioColor(-5));
    expect(varioColor(4, -1, 4)).toBe(varioColor(5));
  });

  it('runs the sequential scale from blue to yellow and clamps', () => {
    expect(sequentialColor(0)).toBe('#5e6fe0');
    expect(sequentialColor(1)).toBe('#fde725');
    expect(sequentialColor(-3)).toBe(sequentialColor(0));
    expect(sequentialColor(9)).toBe(sequentialColor(1));
    expect(new Set([0, 0.25, 0.5, 0.75, 1].map(sequentialColor)).size).toBe(5);
  });
});
