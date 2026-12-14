import { beforeEach, describe, expect, it } from 'vitest';

import { clearPanelBadge, panelBadges, setPanelBadge, STATUS_MAX } from './panelBadges.svelte';

describe('panel status', () => {
  beforeEach(() => panelBadges.clear());

  it('stores a trimmed status', () => {
    setPanelBadge('a', { text: '  Foehn  ', level: 'warn' });
    expect(panelBadges.get('a')).toEqual({ text: 'Foehn', level: 'warn' });
  });

  it('cuts long text', () => {
    setPanelBadge('a', { text: 'x'.repeat(100), level: 'info' });
    expect(panelBadges.get('a')?.text).toHaveLength(STATUS_MAX);
  });

  it.each([null, undefined, { text: '   ', level: 'info' }, { text: 'x', level: 'bad' }, { text: 5, level: 'info' }])(
    'clears on %j',
    (s) => {
      setPanelBadge('a', { text: 'old', level: 'info' });
      setPanelBadge('a', s as never);
      expect(panelBadges.has('a')).toBe(false);
    }
  );

  it('clears one panel only', () => {
    setPanelBadge('a', { text: 'a', level: 'info' });
    setPanelBadge('b', { text: 'b', level: 'info' });
    clearPanelBadge('a');
    expect([...panelBadges.keys()]).toEqual(['b']);
  });
});
