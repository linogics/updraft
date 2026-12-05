<script lang="ts">
  let {
    bars,
    label,
    format
  }: { bars: { label: string; value: number }[]; label: string; format: (v: number) => string } = $props();
  const peak = $derived(Math.max(...bars.map((b) => b.value)) || 1);
  // Cap the slot width so a single bar stays slim, bars are left aligned.
  const step = $derived(Math.min(120 / bars.length, 12));
</script>

<figure>
  <svg viewBox="0 0 120 40" preserveAspectRatio="none" role="img" aria-label={label}>
    {#each bars as b, i (b.label)}
      {@const h = (b.value / peak) * 36 + 1}
      <rect x={i * step + step * 0.12} width={step * 0.76} y={40 - h} height={h} class:now={i === bars.length - 1}>
        <title>{b.label}: {format(b.value)}</title>
      </rect>
    {/each}
  </svg>
  <figcaption>{label}</figcaption>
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
  figcaption {
    margin-top: var(--space-1);
    color: var(--muted);
    font-size: var(--text-sm);
  }
</style>
