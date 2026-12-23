<script lang="ts">
  import { radiusOf } from '@linogics/updraft-analysis/task/model';
  import { onMount } from 'svelte';

  import PasteQrDialog from '#lib/components/task/PasteQrDialog.svelte';
  import ScanQrDialog from '#lib/components/task/ScanQrDialog.svelte';
  import { nameOf, readXctsk } from '#lib/domain/task';
  import { m } from '#lib/paraglide/messages';
  import { savedPlans } from '#lib/plan/savedPlans.svelte';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { GAP_EDITION } from '#lib/task/gap';
  import { studioTask } from '#lib/task/studioTask.svelte';
  import { formatClock, formatDuration } from '#lib/ui/format';
  import { formatDistance } from '#lib/ui/units';

  import GapScoring from './GapScoring.svelte';

  let { studio }: { studio: StudioState } = $props();

  let error = $state('');
  let input: HTMLInputElement;
  let paste: PasteQrDialog;
  let scan: ScanQrDialog;
  let planId = $state('');

  const plans = $derived(savedPlans.list.filter((p) => p.points.length >= 2));
  const value = $derived(studioTask.value);
  const route = $derived(studioTask.route);
  const rows = $derived(
    studio.taskResults.ranking.flatMap((r) => {
      const f = studio.flights.find((x) => x.flight.id === r.id);
      return f ? [{ ...r, f }] : [];
    })
  );
  const dash = '–';
  const scores = $derived(new Map(studio.taskResults.gap?.pilots.map((p) => [p.id, p])));

  onMount(() => void savedPlans.load());

  /** Loads a task text. Throws an error with a message for the user when it is not a valid task. */
  function take(text: string, name: string) {
    const { points, task } = readXctsk(text);
    studioTask.set({ name, points, task });
    error = '';
  }

  async function pick(e: Event & { currentTarget: HTMLInputElement }) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;

    try {
      take(await file.text(), file.name.replace(/\.[^.]*$/, '') || m.task_title());
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }

  function loadPlan(e: SubmitEvent) {
    e.preventDefault();
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return;

    studioTask.set({ name: plan.name, points: plan.points, task: plan.task });
    error = '';
  }

  const typeLabel = (type: string | undefined, last: boolean) =>
    last
      ? m.task_goal()
      : type === 'takeoff'
        ? m.task_type_takeoff()
        : type === 'sss'
          ? m.task_type_sss()
          : type === 'ess'
            ? m.task_type_ess()
            : m.task_type_turnpoint();
</script>

{#if value}
  <h3>{value.name}</h3>
  <ol>
    {#each value.points as p, i (i)}
      <li>
        <span class="name">{nameOf(p, i)}</span>
        <span class="badge">{typeLabel(p.type, i === value.points.length - 1)}</span>
        <span class="radius">{formatDistance(radiusOf(p), unitPrefs.units)}</span>
      </li>
    {/each}
  </ol>

  <dl>
    {#if route}
      <dt>{m.task_distance()}</dt>
      <dd>{formatDistance(route.distance, unitPrefs.units)}</dd>
    {/if}
    <dt>{m.task_sss()}</dt>
    <dd>
      {#if value.task.sss}
        {value.task.sss.type === 'race' ? m.task_sss_race() : m.task_sss_elapsed()}, {value.task.sss.direction ===
        'enter'
          ? m.task_dir_enter()
          : m.task_dir_exit()}
      {:else}
        {m.task_sss_none()}
      {/if}
    </dd>
    {#if value.task.sss?.gates.length}
      <dt>{m.task_gates()}</dt>
      <dd>{value.task.sss.gates.join(', ')}</dd>
    {/if}
    <dt>{m.task_goal_type()}</dt>
    <dd>{value.task.goal.type === 'line' ? m.task_goal_line() : m.task_goal_cylinder()}</dd>
    {#if value.task.goal.deadline}
      <dt>{m.task_deadline()}</dt>
      <dd>{value.task.goal.deadline}</dd>
    {/if}
  </dl>

  <GapScoring {studio} />

  {#if rows.length}
    <!-- The scroll area must take focus, so a keyboard can scroll the table. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="results" role="region" aria-labelledby="task-results-title" tabindex="0">
      <table>
        <caption id="task-results-title">{m.task_results()}</caption>
        <thead>
          <tr>
            <th scope="col">{m.task_res_rank()}</th>
            <th scope="col">{m.task_res_pilot()}</th>
            <th scope="col">{m.task_res_start()}</th>
            <th scope="col">{m.task_res_speed()}</th>
            <th scope="col">{m.task_res_distance()}</th>
            <th scope="col">{m.task_res_goal()}</th>
            <th scope="col">{m.task_res_dist_pts()}</th>
            <th scope="col">{m.task_res_time_pts()}</th>
            <th scope="col">{m.task_res_lead_pts()}</th>
            <th scope="col">{m.task_res_total()}</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as r (r.id)}
            <tr class:selected={r.id === studio.selected?.flight.id}>
              <td>{r.rank ?? dash}</td>
              <th scope="row">
                <button type="button" onclick={() => (studio.selectedId = r.id)}>
                  <span class="dot" style:background={r.f.color}></span>
                  <span class="pilot">{r.f.source.pilot}</span>
                </button>
              </th>
              <td>{r.result.startTime === null ? dash : formatClock(r.result.startTime, 'UTC')}</td>
              <td>{r.result.speedTime === null ? dash : formatDuration(r.result.speedTime / 1000)}</td>
              <td>{r.result.started ? formatDistance(r.result.distance, unitPrefs.units) : dash}</td>
              <td>{r.result.inGoal ? m.task_res_yes() : m.task_res_no()}</td>
              <td>{scores.get(r.id)?.distance.toFixed(1) ?? dash}</td>
              <td>{scores.get(r.id)?.time.toFixed(1) ?? dash}</td>
              <td>{scores.get(r.id)?.leading.toFixed(1) ?? dash}</td>
              <td>{scores.get(r.id)?.total.toFixed(1) ?? dash}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="note">{m.task_res_unofficial({ edition: GAP_EDITION })}</p>
  {/if}

  <button type="button" onclick={() => studioTask.clear()}>{m.task_remove()}</button>
{:else}
  <p class="muted">{m.task_studio_empty()}</p>

  <form class="plan" onsubmit={loadPlan}>
    <label>
      {m.task_from_plan()}
      <select bind:value={planId} required disabled={!plans.length}>
        <option value="" disabled>{plans.length ? m.task_plan_pick() : m.task_plan_none()}</option>
        {#each plans as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
      </select>
    </label>
    <button type="submit" disabled={!planId}>{m.task_plan_load()}</button>
  </form>

  <div class="row">
    <button type="button" onclick={() => input.click()}>{m.task_import()}</button>
    <button type="button" onclick={() => paste.open()}>{m.task_paste()}</button>
    <button type="button" onclick={() => scan.open()}>{m.task_scan()}</button>
  </div>
{/if}
<input bind:this={input} type="file" accept=".xctsk" hidden onchange={pick} />
<PasteQrDialog bind:this={paste} onimport={(text) => take(text, m.task_title())} />
<ScanQrDialog bind:this={scan} onimport={(text) => take(text, m.task_title())} />
{#if error}<p class="error" role="alert">{error}</p>{/if}

<style>
  h3 {
    margin: 0 0 var(--space-2);
    font-size: var(--text-md);
  }
  ol {
    display: grid;
    gap: var(--space-1);
    margin: 0 0 var(--space-2);
    padding: 0;
    list-style: none;
    font-size: var(--text-md);
  }
  li {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
  }
  .name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .badge,
  .radius {
    color: var(--muted);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-1) var(--space-3);
    margin: 0 0 var(--space-2);
    font-size: var(--text-md);
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
    text-align: end;
    font-variant-numeric: tabular-nums;
  }
  .results {
    overflow: auto;
    max-block-size: 40vh;
    margin-bottom: var(--space-1);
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
  .pilot {
    max-inline-size: 10ch;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .note {
    margin: 0 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .plan {
    display: flex;
    align-items: end;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
  }
  .plan label {
    flex: 1;
    display: grid;
    gap: var(--space-1);
    color: var(--muted);
    font-size: var(--text-md);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .muted {
    margin: 0 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-md);
  }
  .error {
    color: var(--danger);
    margin: var(--space-2) 0 0;
    font-size: var(--text-md);
  }
</style>
