<script lang="ts">
  import Plug from '@lucide/svelte/icons/plug';

  import { m } from '#lib/paraglide/messages';
  import { removePlugin } from '#lib/plugins/actions';
  import type { PluginEntry } from '#lib/plugins/entries';
  import { studioLayout } from '#lib/state/studioLayout.svelte';
  import { PLUGIN_PREFIX, pluginEntry, pluginPanelId, registry } from '#lib/studio/registry.svelte';
  import { flash, scrollToPanel, sortByName } from '#lib/ui/attention';

  import Popover from '../Popover.svelte';
  import AddPluginDialog from './AddPluginDialog.svelte';
  import { announce } from './panelActions.svelte';
  import { groupPanels } from './panelGroups';
  import PluginGrants from './PluginGrants.svelte';

  const groups = $derived(
    groupPanels(
      sortByName(registry.list, (p) => p.title()),
      studioLayout.value.docks,
      studioLayout.value.hidden
    )
  );
  const GROUP_LABELS = {
    left: () => m.panels_group_left(),
    right: () => m.panels_group_right(),
    bottom: () => m.panels_group_bottom(),
    hidden: () => m.panels_group_hidden()
  };

  let addPlugin: AddPluginDialog;
  let trigger = $state<HTMLButtonElement>();

  async function onadded(e: PluginEntry) {
    flash(trigger);
    announce(m.plugin_added({ name: e.name }));
    // A planner only plugin has no studio panel.
    if (e.kind !== 'studio' || (e.hosts && !e.hosts.includes('studio'))) return;
    studioLayout.reveal(pluginPanelId(e.id));
    await scrollToPanel(pluginPanelId(e.id));
  }
</script>

<Popover label={m.panels_menu_studio()} bind:button={trigger}>
  {#snippet icon()}<Plug size={16} aria-hidden="true" />{/snippet}
  {#each groups as g (g.key)}
    <h3>{GROUP_LABELS[g.key]()}</h3>
    <ul>
      {#each g.items as p (p.id)}
        <li>
          <label>
            <!-- The switch attribute is Safari only for now, other browsers draw a checkbox. -->
            <input
              type="checkbox"
              {...{ switch: true }}
              checked={!studioLayout.value.hidden.includes(p.id)}
              onchange={(e) => (e.currentTarget.checked ? studioLayout.show(p.id) : studioLayout.hide(p.id))}
            />
            {p.title()}
          </label>
          {#if pluginEntry(p.id)}
            <button
              type="button"
              aria-label={m.plugin_uninstall_label({ name: p.title() })}
              onclick={() => removePlugin(p.id.slice(PLUGIN_PREFIX.length))}
            >
              {m.plugin_uninstall()}
            </button>
            <PluginGrants id={p.id.slice(PLUGIN_PREFIX.length)} />
          {/if}
        </li>
      {/each}
    </ul>
  {/each}
  <div class="actions">
    <button type="button" onclick={() => addPlugin.open()}>{m.plugin_add_menu()}</button>
    <button type="button" onclick={() => studioLayout.restoreDefaults()}>{m.panels_restore()}</button>
  </div>
</Popover>

<AddPluginDialog bind:this={addPlugin} {onadded} />

<style>
  h3 {
    margin: 0 0 var(--space-1);
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  ul {
    display: grid;
    gap: var(--space-2);
    margin: 0 0 var(--space-3);
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .actions {
    display: grid;
    gap: var(--space-2);
  }
  label {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  input[type='checkbox'] {
    margin: 0;
    cursor: pointer;
  }
</style>
