<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { act, dismiss, toasts } from '#lib/state/toast.svelte';
</script>

<!-- The live region is always in the page, so a screen reader announces what is added to it. -->
<div class="toasts" role="status" aria-live="polite">
  {#each toasts as t (t.id)}
    <div class="toast">
      <span>{t.text}</span>
      {#if t.action}<button type="button" onclick={() => act(t.id)}>{t.action.label}</button>{/if}
      <button type="button" onclick={() => dismiss(t.id)} aria-label={m.common_close()}>×</button>
    </div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    right: var(--space-3);
    bottom: var(--space-3);
    z-index: 1000;
    display: grid;
    gap: var(--space-2);
    max-width: min(24rem, calc(100vw - 2 * var(--space-3)));
  }
  .toast {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
</style>
