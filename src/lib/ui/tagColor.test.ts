import { describe, expect, it } from 'vitest';

import { pilotColor } from './colors';
import { tagColor } from './tagColor';

describe('tagColor', () => {
  const palette = Array.from({ length: 8 }, (_, i) => pilotColor(i));

  it('is stable, ignores case and stays in the palette', () => {
    expect(tagColor('Thermik')).toBe(tagColor(' thermik '));
    for (const t of ['a', 'Soaring', 'Streckenflug', '🪂', '']) expect(palette).toContain(tagColor(t));
  });

  it('uses more than one colour', () => {
    expect(new Set(['a', 'b', 'c', 'd', 'e'].map(tagColor)).size).toBeGreaterThan(1);
  });
});
