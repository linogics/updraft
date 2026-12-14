<script lang="ts">
  import type { StudioState } from '#lib/state/studio.svelte';
  import { loadPanel } from '#lib/studio/panelLoad';
  import type { PanelDef } from '#lib/studio/panels';
  import { watchPanel } from '#lib/studio/panelWatch';
  import { type PluginHostEnv, studioHost } from '#lib/studio/pluginContext.svelte';
  import type { StudioPlugin } from '#lib/studio/plugins';

  /** Runs the `watch` of a plugin panel while the panel is in the layout, folded or open. It renders nothing. */
  let { panel, studio, host }: { panel: PanelDef; studio?: StudioState; host?: PluginHostEnv } = $props();

  $effect(() => {
    let alive = true;
    let stop = () => {};

    loadPanel(panel)
      .then((mod) => {
        const plugin = mod.props?.plugin as StudioPlugin | undefined;
        if (alive && plugin) stop = watchPanel(panel.id, plugin, host ?? studioHost(studio!));
      })
      .catch((err: unknown) => console.error(`Panel "${panel.id}": watch could not load`, err));

    return () => {
      alive = false;
      stop();
    };
  });
</script>
