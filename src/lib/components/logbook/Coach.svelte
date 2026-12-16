<script lang="ts">
  import { countsForCoach, coachItems } from '#lib/coach/local';
  import type { CoachItem } from '#lib/coach/figures';
  import { profile } from '#lib/coach/profile';
  import { coachWorker } from '#lib/coach/worker';
  import { m } from '#lib/paraglide/messages';
  import type { FlightSummary } from '#lib/plugins/api';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { flightRepository } from '#lib/storage';
  import { formatNumber } from '#lib/ui/format';
  import { formatAlt, formatVario } from '#lib/ui/units';

  let { shown }: { shown: FlightSummary[] } = $props();

  // Every part starts folded. Nothing is computed before the pilot opens one that needs the tracks.
  const open = $state({ profile: false });
  const needsFigures = $derived(open.profile);

  // Null until the first run is done.
  let result = $state.raw<{ items: CoachItem[]; missing: number } | null>(null);
  let reading = $state<{ done: number; total: number } | null>(null);

  const u = $derived(unitPrefs.units);
  const total = $derived(shown.filter(countsForCoach).length);
  const items = $derived(result?.items ?? []);
  const prof = $derived(profile(items));

  // A newer run supersedes this one, so a changed filter never mixes two selections.
  $effect(() => {
    if (!needsFigures) return;
    let current = true;
    const list = shown;
    const worker = coachWorker();
    reading = { done: 0, total };

    void coachItems(list, {
      repo: flightRepository,
      compute: worker.compute,
      isCurrent: () => current,
      onProgress: (done, all) => (reading = { done, total: all })
    })
      .then((res) => {
        if (!res) return;
        result = res;
        reading = null;
      })
      .finally(worker.close);

    return () => {
      current = false;
      worker.close();
    };
  });

  const percent = (v: number) => `${formatNumber(v * 100, 0)} %`;
  const climb = (v: number | null) => (v === null ? '–' : formatVario(v, u));
</script>

{#snippet status()}
  {#if !total}
    <p class="muted">{m.coach_none()}</p>
  {:else if reading}
    <p class="muted" role="status">{m.coach_reading(reading)}</p>
  {/if}
  {#if total && result?.missing}<p class="muted">{m.coach_missing({ count: result.missing })}</p>{/if}
{/snippet}

<div class="coach">
  <p class="muted">{m.coach_disclaimer()}</p>

  <details bind:open={open.profile}>
    <summary>{m.coach_profile()}</summary>
    {@render status()}
    {#if total && result}
      {#if !prof.circles}
        <p class="muted">{m.coach_no_circles()}</p>
      {:else}
        {#if !prof.enough}<p>{m.coach_few_circles({ count: prof.circles })}</p>{/if}
        <p class="muted">{m.coach_basis({ circles: prof.circles, flights: prof.flights })}</p>
        <dl>
          <dt>{m.coach_bank()}</dt>
          <dd>{prof.bank === null ? '–' : `${formatNumber(prof.bank, 0)}°`}</dd>
          <dt>{m.coach_radius()}</dt>
          <dd>{prof.radius === null ? '–' : formatAlt(prof.radius, u)}</dd>
          <dt>{m.coach_centring()}</dt>
          <dd>{prof.centring === null ? '–' : percent(prof.centring)}</dd>
          <dt>{m.coach_climb()}</dt>
          <dd>{climb(prof.climb)}</dd>
          <dt>{m.coach_balance()}</dt>
          <dd>
            {prof.leftShare === null
              ? '–'
              : m.coach_left_right({
                  left: Math.round(prof.leftShare * 100),
                  right: 100 - Math.round(prof.leftShare * 100)
                })}
          </dd>
        </dl>
        <p class="muted">{m.coach_centring_hint()}</p>
        <table>
          <caption>{m.coach_by_bank()}</caption>
          <thead>
            <tr>
              <th scope="col">{m.coach_col_bank()}</th>
              <th scope="col" class="num">{m.coach_col_circles()}</th>
              <th scope="col" class="num">{m.coach_col_climb()}</th>
            </tr>
          </thead>
          <tbody>
            {#each prof.bands as b (b.from)}
              <tr>
                <th scope="row">
                  {b.to === null ? m.coach_band_over({ from: b.from }) : m.coach_band({ from: b.from, to: b.to })}
                </th>
                <td class="num">{b.circles}</td>
                <td class="num">{climb(b.climb)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
    {/if}
  </details>
</div>

<style>
  .coach {
    display: grid;
    gap: var(--space-2);
  }
  p {
    margin: var(--space-2) 0 0;
    font-size: var(--text-md);
  }
  .muted {
    color: var(--muted);
  }
  details {
    border-top: 1px solid var(--border);
  }
  summary {
    min-height: var(--control-h);
    padding: var(--space-1) 0;
    font-weight: 600;
    cursor: pointer;
  }
  dl {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--space-1) var(--space-3);
    margin: var(--space-2) 0 0;
  }
  dd {
    margin: 0;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  table {
    width: 100%;
    margin-top: var(--space-2);
    border-collapse: collapse;
  }
  caption {
    text-align: left;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  th,
  td {
    padding: var(--space-1) var(--space-2);
    border-bottom: 1px solid var(--border);
    text-align: left;
    font-weight: 400;
  }
  thead th {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
</style>
