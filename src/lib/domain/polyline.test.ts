import { describe, expect, it } from 'vitest';

import { decodePolyline, encodePolyline } from './polyline';

describe('polyline', () => {
  it('matches the values of the Google reference', () => {
    expect(encodePolyline([-17998321])).toBe('`~oia@');
    expect(encodePolyline([3850000, -12020000])).toBe('_p~iF~ps|U');
  });

  it('round trips signed values', () => {
    const v = [0, 1, -1, 8_000_000, -17_999_999, 3000, 100_000];
    expect(decodePolyline(encodePolyline(v))).toEqual(v);
  });

  it('rejects truncated and invalid text', () => {
    expect(decodePolyline('_p~i')).toBeNull();
    expect(decodePolyline('ab cd')).toBeNull();
  });
});
