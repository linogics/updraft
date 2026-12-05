<script lang="ts">
  import { onDestroy, untrack } from 'svelte';

  import { nameOf } from '#lib/domain/task';
  import { m } from '#lib/paraglide/messages';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { type LiveRow, TaskLive } from '#lib/task/live.svelte';
  import { studioTask } from '#lib/task/studioTask.svelte';
  import { formatDuration } from '#lib/ui/format';
  import { formatDistance } from '#lib/ui/units';

  let { studio }: { studio: StudioState } = $props();

  const live = new TaskLive(() => studio);
  const value = $derived(studioTask.value);
  const dash = '–';
  const flights = $derived(new Map(studio.flights.map((f) => [f.flight.id, f])));
  const status = {
    'before-takeoff': () => m.live_status_before_takeoff(),
    'not-started': () => m.live_status_not_started(),
    racing: () => m.live_status_racing(),
    ess: () => m.live_status_ess(),
    goal: () => m.live_status_goal(),
    landed: () => m.live_status_landed()
  } as const;

  // Reads the inputs here so the effect reruns when one changes. The work itself is not tracked.
  $effect(() => {
    void [studio.time, studio.playing, studio.flights, studio.taskResults.results, studioTask.route];
    untrack(() => live.schedule());
  });

  onDestroy(() => live.dispose());

  function toggleFollow(e: Event & { currentTarget: HTMLInputElement }) {
    live.setFollow(e.currentTarget.checked);
    // A free camera does not follow the selected pilot.
    if (live.follow && studio.camera === 'free') studio.camera = 'follow';
  }

  const nextName = (r: LiveRow) =>
    r.nextPoint === null || !value ? dash : nameOf(value.points[r.nextPoint], r.nextPoint);
  const dist = (v: number | null) => (v === null ? dash : formatDistance(v, unitPrefs.units));
</script>

{#if value}
  <label class="follow">
    <input type="checkbox" checked={live.follow} onchange={toggleFollow} />
    {m.live_follow()}
  </label>
  {#if live.rows.length}
    <!-- The scroll area must take focus, so a keyboard can scroll the table. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="results" role="region" aria-labelledby="task-live-title" tabindex="0">
      <table>
        <caption id="task-live-title">{m.live_caption()}</caption>
        <thead>
          <tr>
            <th scope="col">{m.task_res_rank()}</th>
            <th scope="col">{m.task_res_pilot()}</th>
            <th scope="col">{m.live_col_status()}</th>
            <th scope="col">{m.live_col_next()}</th>
            <th scope="col">{m.live_col_to_next()}</th>
            <th scope="col">{m.live_col_to_goal()}</th>
            <th scope="col">{m.live_col_time()}</th>
          </tr>
        </thead>
        <tbody>
          {#each live.rows as r, i (r.id)}
            {@const f = flights.get(r.id)}
            <tr class:selected={r.id === studio.selected?.flight.id}>
              <td>{i + 1}</td>
              <th scope="row">
                <button type="button" onclick={() => (studio.selectedId = r.id)}>
                  <span class="dot" style:background={f?.color}></span>
                  <span class="pilot">{f?.source.pilot}</span>
                </button>
              </th>
              <td>{status[r.status]()}</td>
              <td class="next">{nextName(r)}</td>
              <td>{dist(r.toNext)}</td>
              <td>{dist(r.toGoal)}</td>
              <td>{r.speedTime === null ? dash : formatDuration(r.speedTime / 1000)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
{:else}
  <p class="muted">{m.live_empty()}</p>
{/if}

<style>
  .results {
    overflow: auto;
    max-block-size: 50vh;
  }
  table {
    inline-size: 100%;
    border-collapse: separate;
    border-spacing: 0;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  caption {
    text-align: start;
    font-size: var(--text-md);
    padding-block-end: var(--space-1);
  }
  thead th {
    position: sticky;
    inset-block-start: 0;
    z-index: 1;
    background: var(--surface);
    color: var(--muted);
    font-weight: normal;
    text-align: start;
    white-space: nowrap;
  }
  th,
  td {
    padding: var(--space-half) var(--space-2) var(--space-half) 0;
    white-space: nowrap;
  }
  tbody th {
    font-weight: normal;
    text-align: start;
  }
  tr.selected {
    background: color-mix(in srgb, var(--primary-hi) 18%, transparent);
  }
  .results button {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-height: 0;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
  }
  .dot {
    inline-size: 9px;
    block-size: 9px;
    border-radius: 50%;
    flex: none;
  }
  .pilot,
  .next {
    max-inline-size: 10ch;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .follow {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
    font-size: var(--text-md);
  }
  .muted {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
  }
</style>
