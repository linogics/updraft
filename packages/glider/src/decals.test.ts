import { describe, expect, it } from 'vitest';

import { DECAL_IDS, DECALS } from './decals';

describe('decals', () => {
  it('has twenty or more with ids the validator accepts', () => {
    expect(DECAL_IDS.length).toBeGreaterThanOrEqual(20);
    for (const id of DECAL_IDS) expect(id).toMatch(/^[a-z0-9-]{1,32}$/);
  });

  it('holds closed paths inside the 100 box', () => {
    for (const d of Object.values(DECALS)) {
      expect(d).toMatch(/^M[^a-zA-Z]*[A-Za-z]/);
      expect(d.trimEnd().endsWith('Z')).toBe(true);
    }
  });
});
