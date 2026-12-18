<script lang="ts">
  import { liveLayerPrefs } from '#lib/live/prefs.svelte';
  import { m } from '#lib/paraglide/messages';
  import { syncClient } from '#lib/sync/client.svelte';
</script>

<label class="switch">
  <input
    type="checkbox"
    {...{ switch: true }}
    disabled={!syncClient.hasLive}
    checked={liveLayerPrefs.enabled}
    onchange={(e) => liveLayerPrefs.set(e.currentTarget.checked)}
  />
  {m.livetrack_layer_show()}
</label>
{#if !syncClient.hasLive}<p class="hint">{m.livetrack_layer_unavailable()}</p>{/if}

<style>
  .hint {
    margin: var(--space-2) 0 0;
    color: var(--muted);
  }
</style>
