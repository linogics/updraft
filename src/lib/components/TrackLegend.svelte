<script lang="ts">
  import { colorPrefs } from '#lib/state/colorPrefs.svelte';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { legendOf } from '#lib/ui/legend';

  let { studio }: { studio: StudioState } = $props();

  const legend = $derived(
    colorPrefs.value.legend
      ? legendOf(
          studio.colorBy,
          studio.colorRange,
          studio.flights.filter((f) => f.visible),
          unitPrefs.units
        )
      : null
  );
</script>

{#if legend}
  <div class="legend" role="group" aria-label={legend.title}>
    <strong>{legend.title}</strong>
    {#if legend.kind === 'gradient'}
      <div class="bar" style:background="linear-gradient(to right, {legend.stops.join(', ')})"></div>
      <div class="labels">
        {#each legend.labels as label, i (i)}<span>{label}</span>{/each}
      </div>
    {:else}
      <!-- Focusable so the keyboard can scroll a long pilot list. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <ul tabindex="0" aria-label={legend.title}>
        {#each legend.items as item, i (i)}
          <li><i style:background={item.color}></i>{item.label}</li>
        {/each}
      </ul>
    {/if}
  </div>
{/if}

<style>
  .legend {
    position: absolute;
    z-index: 2;
    top: var(--space-2);
    left: var(--space-2);
    max-width: 220px;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--surface) 80%, transparent);
    font-size: var(--text-sm);
    pointer-events: none;
  }
  .bar {
    width: 180px;
    height: 10px;
    margin: var(--space-1) 0;
    border-radius: 2px;
  }
  .labels {
    display: flex;
    justify-content: space-between;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  ul {
    margin: var(--space-1) 0 0;
    padding: 0;
    list-style: none;
    max-height: 40vh;
    overflow-y: auto;
    pointer-events: auto;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  i {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
</style>
