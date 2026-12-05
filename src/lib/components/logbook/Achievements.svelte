<script lang="ts">
  import { type BadgeItem, badgeProgress, TIERS } from '@linogics/updraft-analysis/badges/progress';

  import { formatBadgeValue, labelOf, TIER_LABELS } from '#lib/badges/labels';
  import { countsForBadges, localBadgeItems } from '#lib/badges/local';
  import { type BadgeGroup, loadBadgeGroups } from '#lib/badges/registry';
  import TierMedal from '#lib/components/badges/TierMedal.svelte';
  import AddPluginDialog from '#lib/components/studio/AddPluginDialog.svelte';
  import { announce } from '#lib/components/studio/panelActions.svelte';
  import PluginGrants from '#lib/components/studio/PluginGrants.svelte';
  import { m } from '#lib/paraglide/messages';
  import { removePlugin } from '#lib/plugins/actions';
  import type { BadgeDef } from '#lib/plugins/badgeKind';
  import type { PluginEntry } from '#lib/plugins/entries';
  import { pluginPrefs } from '#lib/plugins/pluginPrefs.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { xcPrefs } from '#lib/state/xcPrefs.svelte';
  import { flightRepository, type FlightSummary } from '#lib/storage';
  import { studioHref } from '#lib/storage/importFlights';
  import { flash, scrollToSelector, sortByName } from '#lib/ui/attention';
  import { formatDate } from '#lib/ui/format';

  let { flights }: { flights: FlightSummary[] } = $props();

  let groups = $state.raw<BadgeGroup[]>([]);
  // Null until the first run is done, so the cards do not flash as locked.
  let items = $state.raw<BadgeItem<string>[] | null>(null);
  let analysing = $state<{ done: number; total: number } | null>(null);
  let addDialog: AddPluginDialog;
  let addButton = $state<HTMLButtonElement>();

  const u = $derived(unitPrefs.units);
  const installed = $derived(
    sortByName(
      pluginPrefs.list.filter((e) => e.kind === 'badge'),
      (e) => e.name
    )
  );

  const format = (unit: BadgeDef['unit'], v: number) => formatBadgeValue(unit, v, u);

  const cards = $derived(
    items
      ? groups.flatMap((g) =>
          g.badges.map((b) => ({ key: `${g.id}:${b.id}`, def: b, label: labelOf(g, b), p: badgeProgress(b, items!) }))
        )
      : []
  );

  $effect(() => {
    let current = true;
    void loadBadgeGroups(pluginPrefs.list).then((g) => current && (groups = g));
    return () => (current = false);
  });

  // Recomputed when the logbook or the league changes. A newer run supersedes this one.
  $effect(() => {
    let current = true;
    const total = flights.filter(countsForBadges).length;
    analysing = total ? { done: 0, total } : null;
    void localBadgeItems(flights, xcPrefs.league, {
      repo: flightRepository,
      isCurrent: () => current,
      onProgress: (done) => (analysing = { done, total })
    }).then((list) => {
      if (!list) return;
      items = list;
      analysing = null;
    });
    return () => (current = false);
  });

  function onadded(e: PluginEntry) {
    flash(addButton);
    announce(m.plugin_added({ name: e.name }));
    return scrollToSelector(`[data-id="${CSS.escape(e.id)}"]`);
  }
</script>

<div class="achievements">
  {#if analysing}
    <p class="muted" role="status">{m.achievements_analysing(analysing)}</p>
  {/if}

  {#if items}
    <ul class="grid">
      {#each cards as { key, def, label, p } (key)}
        {@const tier = p.tier}
        {@const at = tier ? TIERS.indexOf(tier) : -1}
        <li class="card" class:locked={!tier} style:--tier="var(--tier-{tier ?? 'none'})">
          <TierMedal {tier} size={28} aria-hidden="true" />
          <div class="body">
            <span class="tier">{tier ? TIER_LABELS[tier]() : m.achievements_locked()}</span>
            <h3>{label}</h3>
            <p class="value">{p.value ? format(def.unit, p.value) : '–'}</p>
            <progress
              max="1"
              value={p.ratio}
              aria-label={m.achievements_progress({ tier: TIER_LABELS[TIERS[at + 1] ?? 'legend']() })}
            ></progress>
            <small class="muted">
              {p.next === null ? m.achievements_maxed() : m.achievements_next({ value: format(def.unit, p.next) })}
            </small>
            {#if tier && p.unlocked[at]}
              <small class="muted">
                {m.achievements_unlocked({ tier: TIER_LABELS[tier](), date: formatDate(p.unlocked[at]) })}
              </small>
            {/if}
            {#if p.ref}<a href={studioHref([p.ref])}>{m.achievements_flight()}</a>{/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  <section class="plugins" aria-labelledby="badge-plugins">
    <h3 id="badge-plugins">{m.achievements_plugins()}</h3>
    {#if installed.length}
      <ul>
        {#each installed as e (e.id)}
          <li data-id={e.id}>
            <strong>{e.name}</strong>
            <button
              type="button"
              aria-label={m.plugin_uninstall_label({ name: e.name })}
              onclick={() => removePlugin(e.id)}
            >
              {m.plugin_uninstall()}
            </button>
            <PluginGrants id={e.id} />
          </li>
        {/each}
      </ul>
    {/if}
    <button bind:this={addButton} type="button" onclick={() => addDialog.open()}>
      {m.achievements_add_plugin()}
    </button>
  </section>
</div>

<AddPluginDialog bind:this={addDialog} kinds={['badge']} {onadded} />

<style>
  .achievements {
    display: grid;
    gap: var(--space-4);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .card {
    display: flex;
    gap: var(--space-3);
    padding: var(--space-3);
    border-left: 3px solid var(--tier);
  }
  .card > :global(svg) {
    flex: none;
  }
  .locked {
    opacity: 0.6;
  }
  .body {
    display: grid;
    gap: var(--space-half);
    min-width: 0;
    flex: 1;
  }
  .tier {
    color: var(--tier);
    font-size: var(--text-sm);
    font-weight: 600;
  }
  h3 {
    margin: 0;
    font-size: var(--text-md);
  }
  .value {
    margin: 0;
    font: 500 20px/1.2 var(--display);
    font-variant-numeric: tabular-nums;
  }
  progress {
    appearance: none;
    width: 100%;
    height: 6px;
    margin: var(--space-1) 0;
    border: 0;
    border-radius: 3px;
    background: var(--border);
    overflow: hidden;
  }
  progress::-webkit-progress-bar {
    background: var(--border);
  }
  progress::-webkit-progress-value {
    background: var(--tier);
  }
  progress::-moz-progress-bar {
    background: var(--tier);
  }
  small {
    font-size: var(--text-sm);
  }
  .muted {
    color: var(--muted);
  }
  a {
    justify-self: start;
    font-size: var(--text-sm);
    color: var(--primary-hi);
  }
  .plugins {
    display: grid;
    justify-items: start;
    gap: var(--space-2);
  }
  .plugins ul {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .plugins li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
  }
</style>
