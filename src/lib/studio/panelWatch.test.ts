import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { services } from '#lib/plugins/services';

import { panelBadges } from './panelBadges.svelte';
import { watchPanel } from './panelWatch';
import type { StudioPlugin } from './plugins';

const host = { overlayParent: () => null };
const base = { id: 't/p', name: 'P', kind: 'studio', apiVersion: 2, dock: 'right', mount: () => {} } as const;
const plugin = (watch?: StudioPlugin['watch'], requires?: string[]) => ({ ...base, watch, requires }) as StudioPlugin;

describe('watchPanel', () => {
  beforeEach(() => {
    panelBadges.clear();
    vi.stubGlobal('document', { createElement: () => ({ style: {}, remove() {} }) });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sets and clears the status of the panel', () => {
    let status!: (s: { text: string; level: 'warn' } | null) => void;
    watchPanel(
      'a',
      plugin((_, s) => void (status = s)),
      host
    );
    status({ text: 'Foehn', level: 'warn' });
    expect(panelBadges.get('a')).toEqual({ text: 'Foehn', level: 'warn' });
    status(null);
    expect(panelBadges.has('a')).toBe(false);
  });

  it('ignores a status set after the watch stopped', () => {
    let status!: (s: { text: string; level: 'warn' } | null) => void;
    const destroy = watchPanel(
      'a',
      plugin((_, s) => void (status = s)),
      host
    );
    destroy();
    status({ text: 'Late', level: 'warn' });
    expect(panelBadges.has('a')).toBe(false);
  });

  it('calls the stop function and clears the status on destroy', () => {
    const stop = vi.fn();
    const destroy = watchPanel(
      'a',
      plugin((_, s) => {
        s({ text: 'x', level: 'info' });
        return stop;
      }),
      host
    );
    destroy();
    expect(stop).toHaveBeenCalledOnce();
    expect(panelBadges.has('a')).toBe(false);
  });

  it('survives a throwing watch and a throwing stop', () => {
    const destroy = watchPanel(
      'a',
      plugin((_, s) => {
        s({ text: 'x', level: 'info' });
        throw new Error('boom');
      }),
      host
    );
    expect(panelBadges.has('a')).toBe(false);
    expect(() => destroy()).not.toThrow();
    const bad = watchPanel(
      'b',
      plugin(() => () => {
        throw new Error('boom');
      }),
      host
    );
    expect(() => bad()).not.toThrow();
  });

  it('skips a plugin without watch or with missing services', () => {
    const watch = vi.fn();
    expect(() => watchPanel('a', plugin(undefined), host)()).not.toThrow();
    watchPanel('a', plugin(watch, ['t/missing@1']), host)();
    expect(watch).not.toHaveBeenCalled();
    expect(services.missing(['t/missing@1'])).toEqual(['t/missing@1']);
  });
});
