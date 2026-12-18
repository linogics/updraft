import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_KINDS, toggleKind } from './highlights';

describe('toggleKind', () => {
  it('adds a kind in the display order', () => {
    expect(toggleKind(['first_100km'], 'day_longest')).toEqual(['day_longest', 'first_100km']);
  });

  it('removes a kind that is set', () => {
    expect(toggleKind(['day_longest', 'personal_best'], 'day_longest')).toEqual(['personal_best']);
  });

  it('knows all four kinds', () => {
    expect(HIGHLIGHT_KINDS).toHaveLength(4);
  });
});
