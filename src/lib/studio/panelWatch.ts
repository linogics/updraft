import { services } from '#lib/plugins/services';

import { clearPanelBadge, setPanelBadge } from './panelBadges.svelte';
import { createPluginContext, type PluginHostEnv } from './pluginContext.svelte';
import type { StudioPlugin } from './plugins';

/** Runs the `watch` of a plugin for a panel and returns the function that stops it. Never throws. */
export function watchPanel(panelId: string, plugin: StudioPlugin, host: PluginHostEnv): () => void {
  if (!plugin.watch || services.missing(plugin.requires).length) return () => {};

  const fail = (what: string, err: unknown) => {
    console.error(`Plugin "${plugin.id}": ${what}`, err);
    clearPanelBadge(panelId);
  };

  const { ctx, dispose } = createPluginContext(host, plugin.id, plugin.requires ?? [], (err) =>
    fail('an event handler failed', err)
  );
  let stop: void | (() => void);
  // A plugin may report after it was stopped, for example when a fetch ends late.
  let stopped = false;
  try {
    stop = plugin.watch(ctx, (s) => !stopped && setPanelBadge(panelId, s));
  } catch (err) {
    fail('watch failed', err);
  }

  return () => {
    stopped = true;
    try {
      if (typeof stop === 'function') stop();
    } catch (err) {
      console.error(`Plugin "${plugin.id}": stopping watch failed`, err);
    }

    dispose();
    clearPanelBadge(panelId);
  };
}
