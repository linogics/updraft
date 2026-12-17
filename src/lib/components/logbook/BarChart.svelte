<script lang="ts">
  import { m } from '#lib/paraglide/messages';

  let {
    bars,
    label,
    format
  }: {
    /** A null value is a gap, not a zero. */
    bars: { label: string; value: number | null }[];
    label: string;
    format: (v: number) => string;
  } = $props();
  const values = $derived(bars.flatMap((b) => (b.value === null ? [] : [b.value])));
  const max = $derived(values.length ? Math.max(...values) : 0);
  const peak = $derived(Math.max(0, ...values.map(Math.abs)) || 1);
  // Bars grow up from the bottom. With a negative value the zero line moves to the middle.
  const signed = $derived(values.some((v) => v < 0));
  const zero = $derived(signed ? 20 : 40);
  const room = $derived(signed ? 18 : 36);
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
      {#if b.value !== null}
        {@const h = (Math.abs(b.value) / peak) * room + 1}
        <rect
          x={i * step + step * 0.12}
          width={step * 0.76}
          y={b.value < 0 ? zero : zero - h}
          height={h}
          class:now={i === bars.length - 1}
        >
          <title>{b.label}: {format(b.value)}</title>
        </rect>
      {/if}
    {/each}
    {#if signed}<line x1="0" x2="120" y1={zero} y2={zero} />{/if}
  </svg>
  {#if bars.length}
    <!-- Only as wide as the bars, so the last label stays under the last bar. -->
    <div class="axis" aria-hidden="true" style:width="{(step * bars.length) / 1.2}%">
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
  line {
    stroke: var(--border-hi);
    vector-effect: non-scaling-stroke;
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
    min-width: max-content;
    margin-top: var(--space-1);
  }
</style>
