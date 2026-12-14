import { afterEach, describe, expect, it } from 'vitest';

import type { GlideService } from '#lib/plugins/api';
import { services } from '#lib/plugins/services';

import { GLIDE_SERVICE, provideGlideService } from './glideService.svelte';

describe('updraft/glide@1', () => {
  afterEach(() => services.unregisterOwner('updraft'));

  it('gives frozen inputs and the glide over the ground with the wind', () => {
    const inputs = { altitude: 2000, ld: 10, airspeed: 10, windSpeed: 5, windFrom: 0, margin: 100 };
    provideGlideService({ inputs, polar: null });
    const g = services.use<GlideService>(GLIDE_SERVICE);
    expect(g.inputs()).toEqual(inputs);
    expect(Object.isFrozen(g.inputs())).toBe(true);
    expect(g.ratio(180)).toBeCloseTo(15);
    expect(g.ratio(0)).toBeCloseTo(5);
  });
});
