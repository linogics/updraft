<script lang="ts">
  import Spinner from '#lib/components/Spinner.svelte';
  import { m } from '#lib/paraglide/messages';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { loadPanel } from '#lib/studio/panelLoad';
  import type { PanelDef } from '#lib/studio/panels';
  import type { PluginHostEnv } from '#lib/studio/pluginContext.svelte';

  import PanelError from './PanelError.svelte';

  let { panel, studio, host }: { panel: PanelDef; studio?: StudioState; host?: PluginHostEnv } = $props();

  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
</script>

<svelte:boundary>
  {#await loadPanel(panel)}
    <Spinner label={m.panel_loading({ title: panel.title() })} />
  {:then mod}
    {@const Panel = mod.default}
    <Panel {studio} {host} {...mod.props} />
  {:catch e}
    <PanelError message={m.panel_failed({ title: panel.title(), message: message(e) })} />
  {/await}
  {#snippet failed(e)}
    <PanelError message={m.panel_failed({ title: panel.title(), message: message(e) })} />
  {/snippet}
</svelte:boundary>
