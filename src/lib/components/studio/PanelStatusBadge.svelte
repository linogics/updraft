<script lang="ts">
  import { panelBadges } from '#lib/studio/panelBadges.svelte';

  /** The short status a watching plugin sets for a panel, shown after the title. */
  let { id }: { id: string } = $props();

  const s = $derived(panelBadges.get(id));
</script>

{#if s}<span class="status" class:warn={s.level === 'warn'} role="status">{s.text}</span>{/if}

<style>
  .status {
    flex: none;
    max-width: 40%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0 var(--space-2);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--muted);
  }
  .warn {
    border-color: var(--warn);
    color: var(--text);
    background: color-mix(in srgb, var(--warn) 20%, transparent);
  }
</style>
