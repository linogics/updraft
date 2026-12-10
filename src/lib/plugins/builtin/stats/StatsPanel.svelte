<script lang="ts">
  import { untrack } from 'svelte';

  import AltRefSwitch from '#lib/components/AltRefSwitch.svelte';
  import { m } from '#lib/paraglide/messages';
  import type { NeedKind } from '#lib/state/studio.svelte';
  import type { AnalysisService } from '#lib/studio/analysisService.svelte';
  import type { StudioService } from '#lib/studio/studioService.svelte';
  import { phaseColor } from '#lib/ui/colors';
  import { formatClock, formatDuration, formatNumber } from '#lib/ui/format';
  import { formatAlt, formatDistance, formatSpeed, formatVario } from '#lib/ui/units';

  /** Data comes only from the services. `need` is `ctx.need` of the hosting plugin. */
  let {
    studio,
    analysis,
    need
  }: { studio: StudioService; analysis: AnalysisService; need: (kind: NeedKind) => () => void } = $props();

  const id = $derived(studio.selectedId() ?? '');
  const stats = $derived(analysis.stats(id));
  const u = $derived(studio.units());
  const items = $derived(
    stats
      ? [
          [m.export_row_duration(), formatDuration(stats.duration)],
          [m.export_row_track(), formatDistance(stats.trackLength, u)],
          [m.stats_max_from_takeoff(), formatDistance(stats.maxDistanceFromTakeoff, u)],
          [m.stats_takeoff_landing(), formatDistance(stats.straightDistance, u)],
          [m.export_row_max_altitude(), formatAlt(stats.maxAlt, u)],
          [m.stats_takeoff_alt(), formatAlt(stats.takeoffAlt, u)],
          [m.stats_max_climb(), formatVario(stats.maxClimb, u)],
          [m.stats_max_sink(), formatVario(stats.maxSink, u)],
          [m.stats_glide_ratio(), stats.glideRatio ? `${formatNumber(stats.glideRatio, 1)} : 1` : '–']
        ]
      : []
  );
  const agl = $derived(studio.altRef() === 'agl');
  $effect(() => {
    // need() reads and writes studio state, keep that out of this effect's dependencies.
    if (agl) return untrack(() => need('ground'));
  });
  const summary = $derived(analysis.transitions(id, studio.altRef()));
  const alt = (v: number | null) => (v == null ? '–' : formatAlt(v, u));
  const transitionItems = $derived(
    summary && summary.count
      ? [
          [agl ? m.stats_leave_climbs_agl() : m.stats_leave_climbs(), alt(summary.avgStartAlt)],
          [agl ? m.stats_arrive_next_agl() : m.stats_arrive_next(), alt(summary.avgEndAlt)],
          [agl ? m.stats_lowest_arrival_agl() : m.stats_lowest_arrival(), alt(summary.lowestArrival)],
          [m.stats_glide_avg(), summary.avgGlideRatio ? `${formatNumber(summary.avgGlideRatio, 1)} : 1` : '–'],
          [m.stats_speed_good(), summary.avgSpeed ? formatSpeed(summary.avgSpeed, u) : '–']
        ]
      : []
  );
  const wind = $derived(analysis.wind(id));
  // A calm wind has no direction worth showing.
  const windValue = (w: { speed: number; direction: number }) =>
    w.speed < 0.5
      ? formatSpeed(w.speed, u)
      : m.stats_wind_value({ speed: formatSpeed(w.speed, u), direction: Math.round(w.direction) % 360 });
  const windItems = $derived(
    wind?.average
      ? [
          [m.stats_wind_avg(), windValue(wind.average)],
          // Highest band first, like an altitude axis.
          ...wind.profile
            .toReversed()
            .map((b) => [m.stats_wind_band({ from: formatAlt(b.alt, u), to: formatAlt(b.alt + 250, u) }), windValue(b)])
        ]
      : []
  );
  const circling = $derived(analysis.circling(id)?.summary);
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const vario = (v: number | null) => (v == null ? '–' : formatVario(v, u));
  const circlingItems = $derived(
    circling && circling.leftShare + circling.rightShare > 0
      ? [
          [m.stats_turns_left(), pct(circling.leftShare)],
          [m.stats_turns_right(), pct(circling.rightShare)],
          [m.stats_climb_left(), vario(circling.leftClimb)],
          [m.stats_climb_right(), vario(circling.rightClimb)],
          [m.stats_avg_bank(), circling.avgBank == null ? '–' : `${Math.round(circling.avgBank)}°`],
          [m.stats_avg_radius(), circling.avgRadius == null ? '–' : formatDistance(circling.avgRadius, u)]
        ]
      : []
  );

  // Ground heights load only while the safety section is open.
  let safetyOpen = $state(false);
  $effect(() => {
    if (safetyOpen) return untrack(() => need('ground'));
  });
  const safety = $derived(safetyOpen ? analysis.safety(id) : null);
  const PHASE_LABELS = {
    thermalling: () => m.phase_thermalling(),
    gliding: () => m.phase_gliding(),
    searching: () => m.phase_searching()
  } as const;
  const shares = $derived(
    stats ? (['thermalling', 'gliding', 'searching'] as const).map((k) => ({ k, v: stats.phaseShare[k] })) : []
  );
</script>

{#if stats}
  <section>
    <h3>{m.stats_flight()}</h3>
    <dl>
      {#each items as [label, value] (label)}
        <dt>{label}</dt>
        <dd>{value}</dd>
      {/each}
    </dl>
    <div class="phases" role="img" aria-label={m.stats_phase_share()}>
      {#each shares as s (s.k)}
        <span style:flex={s.v} style:background={phaseColor(s.k)} title="{PHASE_LABELS[s.k]()} {Math.round(s.v * 100)}%"
        ></span>
      {/each}
    </div>
    <ul class="legend">
      {#each shares as s (s.k)}
        <li>
          <span class="dot" style:background={phaseColor(s.k)}></span>{PHASE_LABELS[s.k]()}
          {Math.round(s.v * 100)}%
        </li>
      {/each}
    </ul>
    {#if transitionItems.length}
      <h4>{m.climbs_tab_transitions()}</h4>
      <AltRefSwitch />
      <dl>
        {#each transitionItems as [label, value] (label)}
          <dt>{label}</dt>
          <dd>{value}</dd>
        {/each}
      </dl>
    {/if}
    {#if circlingItems.length}
      <h4>{m.stats_circling()}</h4>
      <dl>
        {#each circlingItems as [label, value] (label)}
          <dt>{label}</dt>
          <dd>{value}</dd>
        {/each}
      </dl>
    {/if}
    {#if windItems.length}
      <h4>{m.stats_wind()}</h4>
      <dl>
        {#each windItems as [label, value] (label)}
          <dt>{label}</dt>
          <dd>{value}</dd>
        {/each}
      </dl>
    {/if}
    <details bind:open={safetyOpen}>
      <summary>{m.stats_safety()}</summary>
      <p class="note">{m.stats_safety_note()}</p>
      {#if !safety}
        <p class="note">{m.stats_safety_loading()}</p>
      {:else}
        <dl>
          <dt>{m.stats_lowest()}</dt>
          <dd>
            {#if safety.lowest}
              {@const low = safety.lowest}
              <button class="link" onclick={() => studio.seek(low.t)}>
                {formatAlt(low.agl, u)} · {formatClock(low.t)}
              </button>
            {:else}–{/if}
          </dd>
          <dt>{m.stats_lee_time()}</dt>
          <dd>{safety.leeTime == null ? '–' : formatDuration(safety.leeTime)}</dd>
          <dt>{m.stats_strongest_wind()}</dt>
          <dd>
            {#if safety.strongestWind}
              {@const w = safety.strongestWind}
              <button class="link" onclick={() => studio.seek(w.t)}>{windValue(w)} · {formatClock(w.t)}</button>
            {:else}–{/if}
          </dd>
          <dt>{m.stats_low_saves()}</dt>
          <dd>
            {#if safety.lowSaves.length}
              {#each safety.lowSaves as save (save.t)}
                <button class="link" onclick={() => studio.seek(save.t)}>
                  {m.stats_low_save({
                    time: formatClock(save.t),
                    agl: formatAlt(save.startAgl, u),
                    gain: formatAlt(save.gain, u)
                  })}
                </button>
              {/each}
            {:else}{m.stats_none()}{/if}
          </dd>
        </dl>
      {/if}
    </details>
  </section>
{/if}

<style>
  dl {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--space-1) var(--space-3);
    margin: 0 0 var(--space-3);
    font-size: var(--text-md);
  }
  dt {
    color: var(--muted);
  }
  h4 {
    margin: var(--space-4) 0 var(--space-2);
    font-size: var(--text-md);
  }
  dd {
    margin: 0;
    text-align: right;
    overflow-wrap: anywhere;
    font-variant-numeric: tabular-nums;
  }
  details {
    margin-top: var(--space-4);
  }
  summary {
    cursor: pointer;
    font-weight: 600;
    font-size: var(--text-md);
  }
  .note {
    margin: var(--space-2) 0;
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .link {
    all: unset;
    display: block;
    cursor: pointer;
    text-decoration: underline dotted;
  }
  .link:focus-visible {
    outline: 2px solid currentColor;
  }
  .phases {
    display: flex;
    gap: var(--space-half);
    height: 8px;
  }
  .phases span:first-child {
    border-radius: var(--radius-sm) 0 0 var(--radius-sm);
  }
  .phases span:last-child {
    border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  }
  .legend {
    display: flex;
    gap: var(--space-3);
    list-style: none;
    padding: 0;
    margin: var(--space-2) 0 0;
    font-size: var(--text-sm);
    color: var(--muted);
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }
</style>
