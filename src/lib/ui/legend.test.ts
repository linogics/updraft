import { describe, expect, it } from 'vitest';

import { formatGlide, legendOf, scaleUnit } from './legend';
import { UNIT_PRESETS } from './units';

const flights = [{ color: '#111111', source: { pilot: 'Ann' } }];

describe('legendOf', () => {
  it('has a gradient with min, mid and max in the unit preference', () => {
    const l = legendOf('altitude', { min: 0, max: 3000 }, flights, UNIT_PRESETS.metric);
    expect(l).toMatchObject({ kind: 'gradient', labels: ['0 m', '1500 m', '3000 m'] });
    expect(l!.kind === 'gradient' && l!.stops).toHaveLength(8);
    expect(legendOf('speed', { min: 0, max: 100 / 3.6 }, flights, UNIT_PRESETS.metric)).toMatchObject({
      labels: ['0 km/h', '50 km/h', '100 km/h']
    });
    expect(legendOf('altitude', { min: 0, max: 1000 }, flights, UNIT_PRESETS.imperial)).toMatchObject({
      labels: ['0 ft', '1640 ft', '3281 ft']
    });
  });

  it('shows glide as ratio', () => {
    expect(legendOf('glide', { min: 4, max: 24 }, flights, UNIT_PRESETS.metric)).toMatchObject({
      labels: ['4:1', '14:1', '24:1']
    });
    expect(formatGlide(11.6)).toBe('12:1');
  });

  it('is null for a value mode without range', () => {
    expect(legendOf('agl', null, flights, UNIT_PRESETS.metric)).toBeNull();
  });

  it('lists swatches for phase and pilots', () => {
    expect(legendOf('phase', null, flights, UNIT_PRESETS.metric)).toMatchObject({ kind: 'swatches' });
    expect(legendOf('pilot', null, flights, UNIT_PRESETS.metric)).toMatchObject({
      items: [{ color: '#111111', label: 'Ann' }]
    });
  });
});

describe('legendOf pilots', () => {
  it('lists every pilot', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ color: '#111111', source: { pilot: `P${i}` } }));
    const l = legendOf('pilot', null, many, UNIT_PRESETS.metric);
    expect(l).toMatchObject({ kind: 'swatches' });
    expect(l && l.kind === 'swatches' && l.items).toHaveLength(12);
  });
});

describe('scaleUnit', () => {
  it('converts between SI and the display unit', () => {
    const s = scaleUnit('altitude', UNIT_PRESETS.imperial);
    expect(s.label).toBe('ft');
    expect(s.from(s.to(1000))).toBeCloseTo(1000);
  });
});
