<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { DEFAULT_GAP, parseGapParams } from '#lib/task/gap';
  import { studioTask } from '#lib/task/studioTask.svelte';
  import { formatDistance } from '#lib/ui/units';

  let { studio }: { studio: StudioState } = $props();

  const gap = $derived(studioTask.gap);
  const day = $derived(studio.taskResults.gap);
  const two = (x: number) => x.toFixed(2);

  /** Applies the form when every value is inside its limits. */
  function commit(e: Event & { currentTarget: HTMLFormElement }) {
    const form = e.currentTarget;
    if (!form.checkValidity()) return;

    const d = new FormData(form);
    const n = (k: string) => Number(d.get(k));
    studioTask.setGap(
      parseGapParams({
        nominalDistance: n('nominalDistance'),
        minDistance: n('minDistance'),
        nominalTime: n('nominalTime'),
        leadingRatio: n('leadingRatio'),
        useLeading: d.has('useLeading'),
        pilotsPresent: n('pilotsPresent')
      })
    );
  }
</script>

<details>
  <summary>{m.task_gap_title()}</summary>
  <form onchange={commit} onsubmit={(e) => e.preventDefault()}>
    <label>
      {m.task_gap_nominal_distance()}
      <input
        name="nominalDistance"
        type="number"
        inputmode="decimal"
        min="0"
        max="2000"
        step="any"
        value={gap.nominalDistance}
        aria-describedby="gap-nd"
      />
      <span id="gap-nd" class="hint">{m.task_gap_nominal_distance_hint()}</span>
    </label>
    <label>
      {m.task_gap_min_distance()}
      <input
        name="minDistance"
        type="number"
        inputmode="decimal"
        min="0"
        max="100"
        step="any"
        value={gap.minDistance}
        aria-describedby="gap-md"
      />
      <span id="gap-md" class="hint">{m.task_gap_min_distance_hint({ value: DEFAULT_GAP.minDistance })}</span>
    </label>
    <label>
      {m.task_gap_nominal_time()}
      <input
        name="nominalTime"
        type="number"
        inputmode="numeric"
        min="1"
        max="1440"
        step="1"
        value={gap.nominalTime}
        aria-describedby="gap-nt"
      />
      <span id="gap-nt" class="hint">{m.task_gap_nominal_time_hint({ value: DEFAULT_GAP.nominalTime })}</span>
    </label>
    <label>
      {m.task_gap_leading_ratio()}
      <input
        name="leadingRatio"
        type="number"
        inputmode="decimal"
        min="0"
        max="26"
        step="any"
        value={gap.leadingRatio}
        aria-describedby="gap-lr"
      />
      <span id="gap-lr" class="hint">{m.task_gap_leading_ratio_hint({ value: DEFAULT_GAP.leadingRatio })}</span>
    </label>
    <label class="check">
      <input name="useLeading" type="checkbox" checked={gap.useLeading} />
      {m.task_gap_use_leading()}
    </label>
    <label>
      {m.task_gap_present()}
      <input
        name="pilotsPresent"
        type="number"
        inputmode="numeric"
        min="0"
        max="10000"
        step="1"
        value={gap.pilotsPresent}
        aria-describedby="gap-pp"
      />
      <span id="gap-pp" class="hint">{m.task_gap_present_hint()}</span>
    </label>
    <p class="hint">{m.task_gap_fixed()}</p>
    <button type="button" onclick={() => studioTask.setGap(DEFAULT_GAP)}>{m.task_gap_reset()}</button>
  </form>

  {#if day}
    <dl>
      <dt>{m.task_gap_day()}</dt>
      <dd>{two(day.validity.task)}</dd>
      <dt>{m.task_gap_launch_validity()}</dt>
      <dd>{two(day.validity.launch)}</dd>
      <dt>{m.task_gap_distance_validity()}</dt>
      <dd>{two(day.validity.distance)}</dd>
      <dt>{m.task_gap_time_validity()}</dt>
      <dd>{two(day.validity.time)}</dd>
      <dt>{m.task_gap_nominal_used()}</dt>
      <dd>{formatDistance(day.nominalDistance, unitPrefs.units)}</dd>
      <dt>{m.task_gap_goal_pilots()}</dt>
      <dd>{day.goal} / {day.flying}</dd>
      <dt>{m.task_gap_avail_distance()}</dt>
      <dd>{day.available.distance}</dd>
      <dt>{m.task_gap_avail_time()}</dt>
      <dd>{day.available.time}</dd>
      <dt>{m.task_gap_avail_leading()}</dt>
      <dd>{day.available.leading}</dd>
    </dl>
  {/if}
</details>

<style>
  details {
    margin-bottom: var(--space-2);
  }
  summary {
    cursor: pointer;
    font-size: var(--text-md);
  }
  form {
    display: grid;
    gap: var(--space-2);
    margin-block: var(--space-2);
  }
  label {
    display: grid;
    gap: var(--space-half);
    font-size: var(--text-md);
  }
  .check {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .hint {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  input[type='number']:user-invalid {
    outline: 2px solid var(--danger);
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-1) var(--space-3);
    margin: 0;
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
</style>
