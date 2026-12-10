<script lang="ts">
  import { type Transition, transitionAlts } from '@linogics/updraft-analysis/domain/analysis/transitions';
  import { tailwind } from '@linogics/updraft-analysis/domain/analysis/wind';

  import { indexAt } from '#lib/domain/timeline';
  import { m } from '#lib/paraglide/messages';
  import { altRefPrefs } from '#lib/state/altRefPrefs.svelte';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { useNeed } from '#lib/state/useNeed.svelte';
  import { varioColor } from '#lib/ui/colors';
  import { formatClock, formatDuration, formatNumber } from '#lib/ui/format';
  import {
    formatAlt,
    formatDistance,
    formatSpeed,
    formatVario,
    fromAlt,
    fromVario,
    toAlt,
    toVario,
    UNIT_LABELS
  } from '#lib/ui/units';

  let { studio }: { studio: StudioState } = $props();

  /** Slider ranges in SI units; display steps per unit keep the values round. */
  const MAX_GAIN = 1500;
  const MAX_CLIMB = 4;
  const GAIN_STEP = { m: 25, ft: 100 } as const;
  const CLIMB_STEP = { ms: 0.1, fpm: 20, kt: 0.2 } as const;

  const KIND_LABELS = {
    launch: () => m.thermal_kind_launch(),
    glide: () => m.thermal_kind_glide(),
    final: () => m.thermal_kind_final()
  } as const;

  let tab = $state<'thermals' | 'transitions'>('thermals');
  const sel = $derived(studio.selected);
  const u = $derived(unitPrefs.units);
  const thermals = $derived(sel?.climbs.thermals ?? []);
  const transitions = $derived(sel?.climbs.transitions ?? []);
  const total = $derived(sel ? sel.analysis.thermals.filter((t) => t.gain > 0).length : 0);
  const current = $derived(sel ? indexAt(sel.flight.fixes, studio.time) : -1);

  const agl = $derived(altRefPrefs.ref === 'agl');
  useNeed(
    () => studio,
    'ground',
    () => agl
  );
  const windText = (t: Transition) => {
    const w = sel ? tailwind(sel.analysis.wind.samples, sel.source.fixes, t) : null;
    // Below 0.5 m/s the sign says little.
    if (w === null || Math.abs(w) < 0.5) return '';
    const speed = formatSpeed(Math.abs(w), u);
    return ` · ${w > 0 ? m.climbs_tailwind({ speed }) : m.climbs_headwind({ speed })}`;
  };
  /** Climbs that show their turns, by flight id and start index. */
  const open = $state<Record<string, boolean>>({});
  const openKey = (start: number) => `${sel?.flight.id}:${start}`;
  const circlesOf = (start: number) => sel?.analysis.circling.thermals.find((th) => th.start === start)?.circles ?? [];
  // -1 red, 0 yellow, 1 green. The value is also in the label, so colour is not the only cue.
  const centringColor = (c: number | null) => (c === null ? 'var(--muted)' : `hsl(${60 + 60 * c} 70% 45%)`);
  const dash = (v: number | null, f: (v: number) => string) => (v === null ? '–' : f(v));
  const alt = (t: Transition, end: 'start' | 'end') => {
    const v = transitionAlts(t, agl && sel ? (i) => studio.aglAt(sel, i) : undefined)[end];
    return v === undefined ? '–' : formatAlt(v, u);
  };

  const gainStep = $derived(GAIN_STEP[u.alt]);
  const climbStep = $derived(CLIMB_STEP[u.vario]);
  const snap = (v: number, step: number) => Math.round(v / step) * step;
  const gain = $derived(snap(toAlt(studio.thermalFilter.minGain, u.alt), gainStep));
  const climb = $derived(snap(toVario(studio.thermalFilter.minClimb, u.vario), climbStep));
</script>

{#if sel}
  <section>
    <div class="filter">
      <label for="min-gain">{m.climbs_min_gain()}</label>
      <input
        id="min-gain"
        type="range"
        min="0"
        max={snap(toAlt(MAX_GAIN, u.alt), gainStep)}
        step={gainStep}
        value={gain}
        oninput={(e) =>
          studio.setThermalFilter({ ...studio.thermalFilter, minGain: fromAlt(+e.currentTarget.value, u.alt) })}
      />
      <output for="min-gain">{gain ? formatAlt(studio.thermalFilter.minGain, u) : m.common_any()}</output>
      <label for="min-climb">{m.climbs_min_climb()}</label>
      <input
        id="min-climb"
        type="range"
        min="0"
        max={snap(toVario(MAX_CLIMB, u.vario), climbStep)}
        step={climbStep}
        value={climb}
        oninput={(e) =>
          studio.setThermalFilter({ ...studio.thermalFilter, minClimb: fromVario(+e.currentTarget.value, u.vario) })}
      />
      <output for="min-climb">
        {climb ? `${formatNumber(climb, 1, 0)} ${UNIT_LABELS.vario[u.vario]}` : m.common_any()}
      </output>
    </div>
    <div class="tabs" role="tablist">
      <button role="tab" aria-selected={tab === 'thermals'} onclick={() => (tab = 'thermals')}>
        {m.climbs_tab_thermals()}
        <span class="count">
          {thermals.length === total ? total : m.climbs_count_of({ count: thermals.length, total })}
        </span>
      </button>
      <button role="tab" aria-selected={tab === 'transitions'} onclick={() => (tab = 'transitions')}>
        {m.climbs_tab_transitions()} <span class="count">{transitions.length}</span>
      </button>
    </div>
    {#if tab === 'transitions'}
      <ol>
        {#each transitions as t (t.start)}
          <li class:active={current >= t.start && current < t.end}>
            <button class="row" onclick={() => studio.seek(sel.flight.fixes[t.start].t)}>
              <span class="n" class:kind={t.kind !== 'glide'}>
                {t.kind === 'glide' ? '↘' : t.kind === 'launch' ? '⇢' : '⇥'}
              </span>
              <span class="time">{formatClock(sel.flight.fixes[t.start].t)}</span>
              <span class="gain">{formatDistance(t.distance, u)}</span>
              <span class="climb">{t.glideRatio ? `${formatNumber(t.glideRatio, 1)} : 1` : '–'}</span>
              <span class="meta">
                {#if t.kind === 'glide'}
                  {m.climbs_meta_plain({
                    from: alt(t, 'start'),
                    to: alt(t, 'end'),
                    agl: agl ? ' AGL' : '',
                    speed: formatSpeed(t.speed, u),
                    duration: formatDuration(t.duration)
                  })}{windText(t)}
                {:else}
                  {m.climbs_meta_kind({
                    kind: KIND_LABELS[t.kind](),
                    from: alt(t, 'start'),
                    to: alt(t, 'end'),
                    agl: agl ? ' AGL' : '',
                    speed: formatSpeed(t.speed, u),
                    duration: formatDuration(t.duration)
                  })}{windText(t)}
                {/if}
              </span>
            </button>
          </li>
        {/each}
      </ol>
    {:else if thermals.length === 0}
      <p class="empty">{total ? m.climbs_none_match() : m.climbs_none_detected()}</p>
    {:else}
      <ol>
        {#each thermals as t, i (t.start)}
          {@const cs = circlesOf(t.start)}
          <li class:active={current >= t.start && current <= t.end}>
            <button class="row" onclick={() => studio.seek(sel.flight.fixes[t.start].t)}>
              <span class="n">
                <span class="swatch" style="background: {varioColor(t.avgClimb)}" aria-hidden="true"></span>{i + 1}
              </span>
              <span class="time">{formatClock(sel.flight.fixes[t.start].t)}</span>
              <span class="gain">+{formatAlt(t.gain, u)}</span>
              <span class="climb">
                {formatVario(t.avgClimb, u)}
                {#if studio.bestClimb}
                  {@const pct = Math.round((t.avgClimb / studio.bestClimb) * 100)}
                  <span class="pct" title={m.climbs_percent_of_best({ percent: pct })}>{pct}%</span>
                {/if}
              </span>
              <span class="meta">
                {m.climbs_thermal_meta({ duration: formatDuration(t.duration), alt: formatAlt(t.exitAlt, u) })}
              </span>
            </button>
            {#if cs.length}
              {@const key = openKey(t.start)}
              <button class="more" aria-expanded={!!open[key]} onclick={() => (open[key] = !open[key])}>
                <span aria-hidden="true">{open[key] ? '▴' : '▾'}</span>
                {m.climbs_circles({ count: cs.length })}
              </button>
            {/if}
            {#if open[openKey(t.start)] && cs.length}
              {@const top = Math.max(0.1, ...cs.map((c) => c.climb))}
              <ol class="circles">
                {#each cs as c, k (c.start)}
                  {@const label = m.climbs_circle_detail({
                    n: k + 1,
                    direction: c.direction === 'left' ? m.climbs_turn_left() : m.climbs_turn_right(),
                    climb: formatVario(c.climb, u),
                    radius: dash(c.radius, (r) => formatDistance(r, u)),
                    bank: dash(c.bank, (b) => `${Math.round(b)}°`),
                    centring: dash(c.centring, (x) => `${Math.round(x * 100)}%`)
                  })}
                  <li>
                    <button
                      class="bar"
                      aria-label={label}
                      title={label}
                      onclick={() => studio.seek(sel.flight.fixes[c.start].t)}
                    >
                      <span
                        style:height="{Math.max(2, (Math.max(0, c.climb) / top) * 100)}%"
                        style:background={centringColor(c.centring)}
                      ></span>
                    </button>
                  </li>
                {/each}
              </ol>
            {/if}
          </li>
        {/each}
      </ol>
    {/if}
  </section>
{/if}

<style>
  .count {
    color: var(--muted);
    font-weight: 400;
  }
  .filter {
    display: grid;
    grid-template-columns: auto 1fr 72px;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    margin-bottom: var(--space-2);
    font-size: var(--text-sm);
    color: var(--muted);
  }
  .filter input {
    min-width: 0;
  }
  .filter output {
    text-align: right;
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }
  .empty {
    color: var(--muted);
    font-size: var(--text-md);
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .tabs {
    display: flex;
    gap: var(--space-half);
    margin-bottom: var(--space-1);
    border-bottom: 1px solid var(--border);
  }
  .tabs button {
    min-height: 0;
    padding: var(--space-half) var(--space-2);
    font-size: var(--text-sm);
  }
  @media (pointer: coarse) {
    .tabs button {
      min-block-size: 44px;
    }
  }
  .row {
    all: unset;
    box-sizing: border-box;
    width: 100%;
    display: grid;
    grid-template-columns: 30px max-content minmax(max-content, 1fr) max-content;
    gap: var(--space-half) var(--space-1);
    padding: var(--space-2) var(--space-1);
    border-radius: var(--radius);
    cursor: pointer;
    font-size: var(--text-md);
    font-variant-numeric: tabular-nums;
  }
  .row:hover,
  li.active .row {
    background: var(--surface-2);
  }
  .n {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--muted);
  }
  .swatch {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  .n.kind {
    color: var(--text);
  }
  .time,
  .gain,
  .climb {
    white-space: nowrap;
  }
  .gain {
    font-weight: 600;
    text-align: right;
  }
  .climb {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
  }
  .pct {
    color: var(--muted);
    font-size: var(--text-xs);
  }
  .meta {
    grid-column: 2 / -1;
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .more {
    display: block;
    min-height: 0;
    margin: 0 0 var(--space-1) 34px;
    padding: var(--space-half) var(--space-1);
    font-size: var(--text-xs);
  }
  @media (pointer: coarse) {
    .more {
      min-block-size: 44px;
    }
  }
  .circles {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: 40px;
    list-style: none;
    margin: var(--space-1) 0 var(--space-2) 34px;
    padding: 0;
  }
  .circles li {
    height: 100%;
    flex: 1;
    max-width: 24px;
  }
  .bar {
    all: unset;
    box-sizing: border-box;
    display: flex;
    align-items: flex-end;
    width: 100%;
    height: 100%;
    cursor: pointer;
  }
  .bar:focus-visible {
    outline: 2px solid var(--accent, currentColor);
  }
  .bar span {
    width: 100%;
    border-radius: 2px 2px 0 0;
  }
</style>
