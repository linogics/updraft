import { describe, expect, it } from 'vitest';

import { storedLocale } from './locale-pref';

describe('storedLocale', () => {
  it('gives a known locale back', () => {
    expect(storedLocale('de')).toBe('de');
  });

  it('gives undefined for nothing or an unknown value, so the browser language applies', () => {
    expect(storedLocale(undefined)).toBeUndefined();
    expect(storedLocale('xx')).toBeUndefined();
    expect(storedLocale('')).toBeUndefined();
  });
});
