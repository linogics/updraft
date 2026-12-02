import { describe, expect, it } from 'vitest';

import { ANALYSIS_VERSION } from './index';

describe('analysis package', () => {
  it('exports the package version', () => {
    expect(ANALYSIS_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });
});
