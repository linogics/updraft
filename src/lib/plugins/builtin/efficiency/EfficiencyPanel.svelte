<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import type { AnalysisService } from '#lib/studio/analysisService.svelte';
  import type { StudioService } from '#lib/studio/studioService.svelte';
  import { phaseColor } from '#lib/ui/colors';
  import { formatDuration } from '#lib/ui/format';
  import { formatSpeed, formatVario } from '#lib/ui/units';

  /** Data comes only from the services. */
  let { studio, analysis }: { studio: StudioService; analysis: AnalysisService } = $props();

  const u = $derived(studio.units());
  const pilots = $derived(
    studio
      .flights()
      .filter((f) => f.visible)
      .map((f) => ({ f, e: analysis.efficiency(f.id) }))
  );
  const best = $derived(pilots.find((p) => p.e)?.e?.bestClimb ?? null);
  const PHASES = ['thermalling', 'gliding', 'searching'] as const;
  const PHASE_LABELS = {
    thermalling: () => m.phase_thermalling(),
    gliding: () => m.phase_gliding(),
    searching: () => m.phase_searching()
  } as const;
  type Eff = NonNullable<(typeof pilots)[number]['e']>;
  const dash = (v: number | null, fmt: (v: number) => string) => (v == null ? '–' : fmt(v));
  const rows = $derived<{ label: string; value: (e: Eff) => string }[]>([
    { label: m.efficiency_avg_climb(), value: (e) => dash(e.avgClimb, (v) => formatVario(v, u)) },
    {
      label: m.efficiency_passed_lift(),
      value: (e) =>
        e.skippedLift == null
          ? '–'
          : m.efficiency_used_passed({
              used: dash(e.avgClimb, (v) => formatVario(v, u)),
              passed: formatVario(e.skippedLift, u)
            })
    },
    { label: m.efficiency_climb_share(), value: (e) => dash(e.climbEfficiency, (v) => `${Math.round(v * 100)}%`) },
    { label: m.efficiency_glide_speed(), value: (e) => dash(e.glideSpeed, (v) => formatSpeed(v, u)) },
    { label: m.efficiency_overall_speed(), value: (e) => dash(e.overallSpeed, (v) => formatSpeed(v, u)) },
    { label: m.efficiency_time_climbing(), value: (e) => formatDuration(e.phaseTime.thermalling) },
    { label: m.efficiency_time_searching(), value: (e) => formatDuration(e.phaseTime.searching) },
    { label: m.efficiency_time_lost(), value: (e) => formatDuration(e.timeLost) }
  ]);
</script>

{#if pilots.length}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <!-- A scrollable region needs focus so that keyboard users can scroll it. -->
  <div class="wrap" tabindex="0" role="region" aria-labelledby="efficiency-caption">
    <table>
      <caption id="efficiency-caption">{m.efficiency_caption()}</caption>
      <thead>
        <tr>
          <td></td>
          {#each pilots as { f } (f.id)}
            <th scope="col" class:selected={f.id === studio.selectedId()}>
              <span class="dot" style:background={f.color}></span>{f.pilot}
            </th>
          {/each}
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">{m.efficiency_phases()}</th>
          {#each pilots as { f, e } (f.id)}
            <td class:selected={f.id === studio.selectedId()}>
              {#if e}
                {@const total = e.phaseTime.thermalling + e.phaseTime.gliding + e.phaseTime.searching}
                <div class="phases">
                  {#each PHASES as k (k)}
                    <span
                      style:flex={e.phaseTime[k]}
                      style:background={phaseColor(k)}
                      title="{PHASE_LABELS[k]()} {total ? Math.round((e.phaseTime[k] / total) * 100) : 0}%"
                    ></span>
                  {/each}
                </div>
              {/if}
            </td>
          {/each}
        </tr>
        {#each rows as row (row.label)}
          <tr>
            <th scope="row">{row.label}</th>
            {#each pilots as { f, e } (f.id)}
              <td class:selected={f.id === studio.selectedId()}>{e ? row.value(e) : '–'}</td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="best">{best == null ? m.efficiency_best_none() : m.efficiency_best({ climb: formatVario(best, u) })}</p>
{/if}

<style>
  .wrap {
    overflow-x: auto;
    max-inline-size: 100%;
  }
  table {
    border-collapse: separate;
    border-spacing: 0;
    inline-size: 100%;
    font-size: var(--text-md);
    font-variant-numeric: tabular-nums;
  }
  caption {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
  }
  th,
  td {
    padding: var(--space-1) var(--space-2);
    text-align: end;
    white-space: nowrap;
  }
  thead th {
    font-weight: 600;
  }
  tbody th {
    position: sticky;
    inset-inline-start: 0;
    background: var(--surface);
    color: var(--muted);
    font-weight: 400;
    text-align: start;
  }
  .selected {
    background: var(--surface-2);
  }
  .dot {
    display: inline-block;
    inline-size: 8px;
    block-size: 8px;
    margin-inline-end: var(--space-1);
    border-radius: 50%;
  }
  .phases {
    display: flex;
    gap: var(--space-half);
    block-size: 8px;
    min-inline-size: 64px;
  }
  .phases span:first-child {
    border-radius: var(--radius-sm) 0 0 var(--radius-sm);
  }
  .phases span:last-child {
    border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  }
  .best {
    margin: var(--space-2) 0 0;
    font-size: var(--text-sm);
    color: var(--muted);
  }
</style>
