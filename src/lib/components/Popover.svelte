<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    label,
    icon,
    button = $bindable(),
    children
  }: { label: string; icon?: Snippet; button?: HTMLButtonElement; children: Snippet } = $props();

  const uid = $props.id();
  const id = `popover-${uid}`;
  const anchored = typeof CSS !== 'undefined' && CSS.supports('position-area: block-end');
  let panel: HTMLDivElement;

  // Native popover gives light dismiss and Escape. Without CSS anchor positioning, place it under its button when it opens.
  function place(e: ToggleEvent) {
    if (anchored || e.newState !== 'open') return;
    const r = button!.getBoundingClientRect();
    const left = Math.min(r.left, window.innerWidth - panel.offsetWidth - 8);
    panel.style.top = `${r.bottom + 6}px`;
    panel.style.left = `${Math.max(8, left)}px`;
  }
</script>

<button bind:this={button} popovertarget={id} aria-label={icon ? label : undefined} title={icon ? label : undefined}>
  {#if icon}{@render icon()}{:else}{label} ▾{/if}
</button>
<div bind:this={panel} {id} popover="auto" class="panel" ontoggle={place}>
  {@render children()}
</div>

<style>
  .panel {
    position: fixed;
    inset: auto;
    margin: 0;
    padding: var(--space-3) var(--space-3);
    min-width: 220px;
    font-size: var(--text-md);
  }
  @supports (position-area: block-end) {
    .panel {
      position-area: block-end span-inline-end;
      margin-block: var(--space-2);
      position-try-fallbacks:
        flip-block,
        flip-inline,
        flip-block flip-inline;
    }
  }
</style>
