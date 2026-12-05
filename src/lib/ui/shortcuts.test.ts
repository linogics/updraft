import { describe, expect, it } from 'vitest';

import { shortcutPage, shortcutsFor } from './shortcuts';

describe('shortcuts', () => {
  it('lists keys with a label for every page', () => {
    for (const page of ['studio', 'plan', 'logbook'] as const) {
      const list = shortcutsFor(page, 'Ctrl+Z', 'Ctrl+Shift+Z');
      expect(list.length).toBeGreaterThan(0);
      for (const s of list) {
        expect(s.keys).not.toBe('');
        expect(s.label()).not.toBe('');
      }
    }
  });

  it('offers undo and redo only where the page has history', () => {
    const keys = (p: 'studio' | 'plan' | 'logbook') => shortcutsFor(p, 'U', 'R').map((s) => s.keys);
    expect(keys('studio')).toEqual(expect.arrayContaining(['U', 'R', 'Space']));
    expect(keys('plan')).toEqual(expect.arrayContaining(['U', 'R']));
    expect(keys('logbook')).not.toContain('U');
  });

  it('maps route ids to pages', () => {
    expect(shortcutPage('/studio')).toBe('studio');
    expect(shortcutPage('/plan')).toBe('plan');
    expect(shortcutPage('/(main)')).toBe('logbook');
    expect(shortcutPage(null)).toBe('logbook');
  });
});
