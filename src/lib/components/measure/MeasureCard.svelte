<script lang="ts">
  import type { LatLon } from '@linogics/updraft-analysis/domain/geo';

  import { m } from '#lib/paraglide/messages';
  import { measure } from '#lib/state/measure.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { formatAlt, formatDistance, fromAlt, toAlt, UNIT_LABELS } from '#lib/ui/units';

  /** In the studio: the selected pilot at the playhead, with the flight altitude in m MSL. */
  let { pilot }: { pilot?: () => (LatLon & { alt: number }) | null } = $props();

  const u = $derived(unitPrefs.units);
  const signed = (v: number) => (v > 0 ? '+' : '') + formatAlt(v, u);
  const glide = (g: number | null) => (g === null ? '-' : g.toFixed(1));
  // The leg that ends at the selected point, else the last one.
  const leg = $derived(Math.max(0, Math.min((measure.selected ?? measure.rows.length) - 1, measure.rows.length - 1)));
  const row = $derived(measure.rows[leg]);

  const W = 240;
  const H = 70;
  /** Ground as an area and the straight line between the two point heights, scaled into the chart. */
  const chart = $derived.by(() => {
    const p = row?.profile;
    const a = measure.points[leg];
    const b = measure.points[leg + 1];
    const ha = a && measure.height(a);
    const hb = b && measure.height(b);
    if (!p?.length || ha == null || hb == null) return null;

    const total = p.at(-1)!.distance || 1;
    const lo = Math.min(...p.map((s) => s.height), ha, hb);
    const hi = Math.max(...p.map((s) => s.height), ha, hb);
    const y = (h: number) => H - ((h - lo) / (hi - lo || 1)) * (H - 4) - 2;
    const x = (d: number) => (d / total) * W;
    return {
      ground: `0,${H} ${p.map((s) => `${x(s.distance)},${y(s.height)}`).join(' ')} ${W},${H}`,
      line: { y1: y(ha), y2: y(hb) }
    };
  });

  function setAlt(i: number, value: string) {
    measure.setAlt(i, value === '' ? null : fromAlt(Number(value), u.alt));
  }
</script>

<section class="card" aria-label={m.measure_tool()}>
  <header>
    <strong>{m.measure_tool()}</strong>
    <span class="grow"></span>
    {#if pilot}
      <button
        type="button"
        onclick={() => {
          const p = pilot();
          if (p) measure.add(p, p.alt);
        }}
      >
        {m.measure_pilot()}
      </button>
    {/if}
    <button type="button" onclick={() => measure.clear()} disabled={!measure.points.length}>{m.common_clear()}</button>
    <button type="button" onclick={() => measure.toggle(false)}>{m.common_close()}</button>
  </header>

  {#if measure.points.length < 2}
    <p class="muted">{m.measure_hint()}</p>
  {/if}

  {#if measure.points.length}
    <ol class="points">
      {#each measure.points as p, i (i)}
        <li class:sel={measure.selected === i}>
          <button type="button" class="pt" onclick={() => (measure.selected = i)}>{i + 1}</button>
          <label>
            <span class="sr">{m.measure_point_height({ n: i + 1, unit: UNIT_LABELS.alt[u.alt] })}</span>
            <input
              type="number"
              step="any"
              placeholder={p.ground === null ? '' : String(Math.round(toAlt(p.ground, u.alt)))}
              value={p.alt === null ? '' : Math.round(toAlt(p.alt, u.alt))}
              onchange={(e) => setAlt(i, e.currentTarget.value)}
            />
          </label>
          <span class="muted">{UNIT_LABELS.alt[u.alt]}</span>
        </li>
      {/each}
    </ol>
  {/if}

  {#if measure.rows.length}
    <table>
      <thead>
        <tr>
          <th scope="col"></th>
          <th scope="col">{m.measure_distance()}</th>
          <th scope="col">{m.measure_bearing()}</th>
          <th scope="col">{m.measure_height()}</th>
          <th scope="col">{m.measure_glide()}</th>
          <th scope="col">{m.measure_clearance()}</th>
        </tr>
      </thead>
      <tbody>
        {#each measure.rows as r, i (i)}
          <tr class:sel={i === leg}>
            <th scope="row">{i + 1}-{i + 2}</th>
            <td>{formatDistance(r.distance, u)}</td>
            <td>{Math.round(r.bearing)}°</td>
            <td>{r.heightDiff === null ? '-' : signed(r.heightDiff)}</td>
            <td>{glide(r.glide)}</td>
            <td class:bad={r.clearance && r.clearance.min < 0}>
              {r.clearance ? formatAlt(r.clearance.min, u) : '-'}
            </td>
          </tr>
        {/each}
        {#if measure.rows.length > 1}
          <tr class="total">
            <th scope="row">{m.measure_total()}</th>
            <td>{formatDistance(measure.total.distance, u)}</td>
            <td></td>
            <td>{measure.total.heightDiff === null ? '-' : signed(measure.total.heightDiff)}</td>
            <td></td>
            <td>{measure.total.clearance === null ? '-' : formatAlt(measure.total.clearance, u)}</td>
          </tr>
        {/if}
      </tbody>
    </table>
  {/if}

  {#if chart}
    <svg viewBox="0 0 {W} {H}" role="img" aria-label={m.measure_profile({ n: leg + 1 })}>
      <polygon points={chart.ground} class="ground" />
      <line x1="0" x2={W} y1={chart.line.y1} y2={chart.line.y2} class="line" />
    </svg>
  {/if}
</section>

<style>
  .card {
    position: absolute;
    left: var(--space-3);
    bottom: var(--space-3);
    z-index: 20;
    display: grid;
    gap: var(--space-2);
    max-width: min(420px, calc(100% - 2 * var(--space-3)));
    max-height: calc(100% - 2 * var(--space-3));
    overflow: auto;
    padding: var(--space-3);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius, 6px);
    font-size: var(--text-md);
  }
  header {
    display: flex;
    gap: var(--space-2);
    align-items: center;
  }
  .grow {
    flex: 1;
  }
  .points {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .points li {
    display: flex;
    gap: var(--space-1);
    align-items: center;
  }
  .points input {
    width: 6ch;
  }
  .sel .pt {
    outline: 2px solid var(--accent);
  }
  table {
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    padding: 2px var(--space-2);
    text-align: right;
    white-space: nowrap;
  }
  tr.sel {
    background: var(--hover, rgb(255 255 255 / 0.06));
  }
  .total {
    border-top: 1px solid var(--border);
  }
  .bad {
    color: var(--danger, #e5484d);
  }
  svg {
    width: 100%;
    height: auto;
  }
  .ground {
    fill: var(--muted);
    opacity: 0.4;
  }
  .line {
    stroke: var(--accent, #ffd400);
    stroke-width: 2;
  }
  .muted {
    margin: 0;
    color: var(--muted);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
</style>
