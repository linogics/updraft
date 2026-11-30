<script lang="ts">
  import { goto } from '$app/navigation';

  import PasteQrDialog from '#lib/components/task/PasteQrDialog.svelte';
  import ScanQrDialog from '#lib/components/task/ScanQrDialog.svelte';
  import {
    DEFAULT_RADIUS,
    defaultName,
    MAX_GATES,
    MAX_NAME,
    MAX_RADIUS,
    type TaskMeta,
    type TaskPoint,
    type TurnpointType
  } from '#lib/domain/task';
  import { m } from '#lib/paraglide/messages';
  import { importTaskText, importXctsk } from '#lib/plan/taskImport';
  import type { PlanState } from '#lib/state/plan.svelte';
  import { flightRepository } from '#lib/storage';
  import { studioHref } from '#lib/storage/importFlights';
  import { studioTask } from '#lib/task/studioTask.svelte';

  let { plan }: { plan: PlanState } = $props();
  let error = $state('');
  let input: HTMLInputElement;
  let gate = $state('');
  let paste: PasteQrDialog;
  let scan: ScanQrDialog;

  async function pick(e: Event & { currentTarget: HTMLInputElement }) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;

    error = '';
    try {
      await importXctsk(plan, file);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }

  /** Opens the studio with this task and the latest flight of the logbook. The studio needs a flight to open. */
  async function fly() {
    error = '';

    try {
      const last = (await flightRepository.list()).find((f) => !f.manual);
      if (!last) {
        error = m.task_fly_none();
        return;
      }

      studioTask.set({ name: plan.name.trim() || m.task_title(), points: plan.points, task: plan.task });
      await goto(studioHref([last.id]));
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }

  /** Changes one point. Only one point can be the start or the end of the speed section. */
  function edit(i: number, patch: Partial<TaskPoint>) {
    plan.points = plan.points.map((p, j) => {
      if (j === i) {
        const next = { ...p, ...patch };
        for (const k of ['name', 'radius', 'type'] as const) {
          if (next[k] === undefined || next[k] === '') delete next[k];
        }

        return next;
      }

      if (patch.type && patch.type !== 'takeoff' && p.type === patch.type) {
        const { type: _, ...rest } = p;
        return rest;
      }

      return p;
    });
  }

  const setRadius = (i: number, el: HTMLInputElement) => {
    const v = Math.round(el.valueAsNumber);
    edit(i, { radius: v >= 1 ? Math.min(v, MAX_RADIUS) : undefined });
    el.value = String(plan.points[i].radius ?? '');
  };

  const task = (patch: Partial<TaskMeta>) => plan.setTask({ ...plan.task, ...patch });
  const sss = $derived(plan.task.sss);
  const setSss = (patch: Partial<NonNullable<TaskMeta['sss']>>) =>
    sss && task({ sss: { ...sss, ...patch, gates: patch.gates ?? sss.gates } });

  const time = (v: string) => (v.length === 5 ? `${v}:00` : v);

  function addGate() {
    if (!sss || !gate || sss.gates.length >= MAX_GATES) return;
    setSss({ gates: [...new Set([...sss.gates, time(gate)])].sort() });
    gate = '';
  }

  const types: { value: TurnpointType | ''; label: () => string }[] = [
    { value: 'takeoff', label: () => m.task_type_takeoff() },
    { value: '', label: () => m.task_type_turnpoint() },
    { value: 'sss', label: () => m.task_type_sss() },
    { value: 'ess', label: () => m.task_type_ess() }
  ];
</script>

<div class="row">
  <button type="button" onclick={() => input.click()}>{m.task_import()}</button>
  <input bind:this={input} type="file" accept=".xctsk" hidden onchange={pick} />
  <button type="button" onclick={() => paste.open()}>{m.task_paste()}</button>
  <button type="button" onclick={() => scan.open()}>{m.task_scan()}</button>
  <button type="button" onclick={fly} disabled={plan.points.length < 2}>{m.task_fly()}</button>
</div>
<PasteQrDialog bind:this={paste} onimport={(text) => importTaskText(plan, text)} />
<ScanQrDialog bind:this={scan} onimport={(text) => importTaskText(plan, text)} />
{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if plan.points.length}
  <!-- Keyboard users need focus on the scroll area to scroll it. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="wrap" tabindex="0" role="region" aria-label={m.task_title()}>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>{m.task_col_name()}</th>
          <th>{m.task_col_type()}</th>
          <th>{m.task_col_radius()}</th>
        </tr>
      </thead>
      <tbody>
        {#each plan.points as p, i (i)}
          <tr class:sel={plan.selected === i} onfocusin={() => (plan.selected = i)}>
            <th scope="row">{i + 1}</th>
            <td>
              <input
                type="text"
                value={p.name ?? ''}
                placeholder={defaultName(i)}
                maxlength={MAX_NAME}
                aria-label={m.task_col_name()}
                autocomplete="off"
                onchange={(e) => edit(i, { name: e.currentTarget.value.trim() })}
              />
            </td>
            <td>
              {#if i === plan.points.length - 1}
                {m.task_goal()}
              {:else}
                <select
                  aria-label={m.task_col_type()}
                  value={p.type ?? ''}
                  onchange={(e) => edit(i, { type: (e.currentTarget.value || undefined) as TurnpointType | undefined })}
                >
                  {#each types as t (t.value)}<option value={t.value}>{t.label()}</option>{/each}
                </select>
              {/if}
            </td>
            <td>
              <input
                type="number"
                min="1"
                max={MAX_RADIUS}
                step="1"
                inputmode="numeric"
                value={p.radius ?? ''}
                placeholder={String(DEFAULT_RADIUS)}
                aria-label={m.task_col_radius()}
                onchange={(e) => setRadius(i, e.currentTarget)}
              />
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <fieldset>
    <legend>{m.task_sss()}</legend>
    <label>
      {m.task_sss()}
      <select
        value={sss?.type ?? ''}
        onchange={(e) => {
          const v = e.currentTarget.value;
          task({
            sss: v
              ? { type: v as 'race' | 'elapsed', direction: sss?.direction ?? 'enter', gates: sss?.gates ?? [] }
              : null
          });
        }}
      >
        <option value="">{m.task_sss_none()}</option>
        <option value="race">{m.task_sss_race()}</option>
        <option value="elapsed">{m.task_sss_elapsed()}</option>
      </select>
    </label>
    {#if sss}
      <label>
        {m.task_direction()}
        <select
          value={sss.direction}
          onchange={(e) => setSss({ direction: e.currentTarget.value as 'enter' | 'exit' })}
        >
          <option value="enter">{m.task_dir_enter()}</option>
          <option value="exit">{m.task_dir_exit()}</option>
        </select>
      </label>
      <div class="gates">
        <label>
          {m.task_gates()}
          <input type="time" step="1" bind:value={gate} />
        </label>
        <button type="button" onclick={addGate} disabled={!gate || sss.gates.length >= MAX_GATES}>
          {m.task_gate_add()}
        </button>
      </div>
      {#if sss.gates.length}
        <ul>
          {#each sss.gates as g (g)}
            <li>
              <time>{g}</time>
              <button
                type="button"
                aria-label={m.task_gate_remove({ time: g })}
                onclick={() => setSss({ gates: sss.gates.filter((x) => x !== g) })}
              >
                ×
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  </fieldset>

  <fieldset>
    <legend>{m.task_goal()}</legend>
    <label>
      {m.task_goal_type()}
      <select
        value={plan.task.goal.type}
        onchange={(e) => task({ goal: { ...plan.task.goal, type: e.currentTarget.value as 'cylinder' | 'line' } })}
      >
        <option value="cylinder">{m.task_goal_cylinder()}</option>
        <option value="line">{m.task_goal_line()}</option>
      </select>
    </label>
    <label>
      {m.task_deadline()}
      <input
        type="time"
        step="1"
        value={plan.task.goal.deadline ?? ''}
        onchange={(e) =>
          task({ goal: { ...plan.task.goal, deadline: e.currentTarget.value ? time(e.currentTarget.value) : null } })}
      />
    </label>
  </fieldset>
{:else}
  <p class="muted">{m.task_empty()}</p>
{/if}

<style>
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .error {
    color: var(--danger);
    margin: 0;
    font-size: var(--text-md);
  }
  .muted {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
  }
  .wrap {
    overflow: auto;
    max-block-size: min(360px, 60vh);
  }
  table {
    border-collapse: collapse;
    inline-size: 100%;
    font-size: var(--text-md);
  }
  th,
  td {
    padding: var(--space-1);
    text-align: start;
    white-space: nowrap;
  }
  thead th {
    position: sticky;
    inset-block-start: 0;
    color: var(--muted);
    font-weight: 500;
    background: var(--surface, var(--bg));
  }
  tr.sel {
    background: var(--bg);
  }
  td input[type='text'] {
    inline-size: 9em;
  }
  td input[type='number'] {
    inline-size: 6em;
  }
  td select {
    min-inline-size: 0;
  }
  fieldset {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }
  label {
    display: grid;
    gap: var(--space-1);
    font-size: var(--text-md);
    color: var(--muted);
  }
  .gates {
    display: flex;
    align-items: end;
    gap: var(--space-2);
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    font-variant-numeric: tabular-nums;
  }
</style>
