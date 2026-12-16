import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadPlugin } from '#lib/plugins/core';
import { pluginPrefs } from '#lib/plugins/pluginPrefs.svelte';

import { pluginPanel } from './registry.svelte';

vi.mock('#lib/plugins/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/plugins/core')>()),
  loadPlugin: vi.fn()
}));
vi.mock('#lib/plugins/startup', () => ({ startServicePlugins: async () => {} }));
vi.mock('#lib/components/studio/PluginPanel.svelte', () => ({ default: {} }));

const module = (watch?: () => void) =>
  ({ id: 'acme/wind', name: 'Wind', kind: 'studio', apiVersion: 2, dock: 'right', mount: () => {}, watch }) as never;

describe('the watches flag of an added plugin', () => {
  afterEach(() => pluginPrefs.remove('acme/wind'));

  const add = (watches?: true) => {
    const url = `https://example.com/${watches ? 'on' : 'off'}.js`;
    pluginPrefs.add({ url, id: 'acme/wind', name: 'Wind', kind: 'studio', dock: 'right', ...(watches && { watches }) });
    return pluginPanel(pluginPrefs.list.find((e) => e.id === 'acme/wind')!);
  };

  it('is stored when the loaded module has gained a watch', async () => {
    const def = add();
    expect(def.watches).toBeUndefined();
    vi.mocked(loadPlugin).mockResolvedValue(module(() => {}));

    await def.load();

    expect(pluginPrefs.list.at(-1)?.watches).toBe(true);
    expect(def.watches).toBe(true);
  });

  it('is removed when the watch is gone', async () => {
    const def = add(true);
    vi.mocked(loadPlugin).mockResolvedValue(module());

    await def.load();

    expect(pluginPrefs.list.at(-1)).not.toHaveProperty('watches');
    expect(def.watches).toBeUndefined();
  });
});
