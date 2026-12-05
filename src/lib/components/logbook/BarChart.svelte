<script lang="ts">
  import { m } from '#lib/paraglide/messages';

  let {
    bars,
    label,
    format
  }: { bars: { label: string; value: number }[]; label: string; format: (v: number) => string } = $props();
  const max = $derived(Math.max(0, ...bars.map((b) => b.value)));
  const peak = $derived(max || 1);
  // Cap the slot width so a single bar stays slim, bars are left aligned.
  const step = $derived(Math.min(120 / bars.length, 12));
</script>

<figure>
  <figcaption>
    <span class="title" title={label}>{label}</span>
    <span class="peak">{m.logbook_chart_peak({ value: format(max) })}</span>
  </figcaption>
  <svg viewBox="0 0 120 40" preserveAspectRatio="none" role="img" aria-label={label}>
    {#each bars as b, i (b.label)}
      {@const h = (b.value / peak) * 36 + 1}
      <rect x={i * step + step * 0.12} width={step * 0.76} y={40 - h} height={h} class:now={i === bars.length - 1}>
        <title>{b.label}: {format(b.value)}</title>
      </rect>
    {/each}
  </svg>
  {#if bars.length}
    <div class="axis" aria-hidden="true">
      <span>{bars[0].label}</span>
      {#if bars.length > 1}<span>{bars[bars.length - 1].label}</span>{/if}
    </div>
  {/if}
</figure>

<style>
  figure {
    margin: 0;
    padding: var(--space-3);
    border-radius: var(--radius-lg);
    background: var(--surface);
    border: 1px solid var(--border);
  }
  svg {
    width: 100%;
    height: 72px;
    display: block;
  }
  rect {
    fill: var(--border-hi);
  }
  rect.now {
    fill: var(--primary);
  }
  figcaption,
  .axis {
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
    color: var(--muted);
    font-size: var(--text-sm);
    white-space: nowrap;
  }
  figcaption {
    margin-bottom: var(--space-1);
  }
  .title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .peak {
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }
  .axis {
    margin-top: var(--space-1);
  }
</style>
