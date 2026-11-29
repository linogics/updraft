import { describe, expect, it } from 'vitest';

import { validatePlugin } from '#lib/plugins/core';

import example from '../../../static/plugins/studio/example.js';

describe('static/plugins/studio/example.js', () => {
  it('follows the plugin contract', () => {
    expect(validatePlugin(example).id).toBe('example/altitude');
    expect(typeof example.drawExport).toBe('function');
  });
});
