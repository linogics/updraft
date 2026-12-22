<script lang="ts">
  import { nameOf } from '#lib/domain/task';
  import { flights } from '#lib/domain/task';
  import { m } from '#lib/paraglide/messages';
  import { planExports, type PlannerExport } from '#lib/plan/exports';
  import type { PlanState } from '#lib/state/plan.svelte';

  import QrExportDialog from './QrExportDialog.svelte';

  let { plan }: { plan: PlanState } = $props();
  let error = $state('');
  let qr: QrExportDialog;

  const KEY = 'updraft.planExport';
  const exports = $derived(planExports());
  let chosen = $state(read());
  const current = $derived(exports.find((e) => e.id === chosen) ?? exports[0]);

  /** A task file holds one flight, so a route with walk legs gives one file per flown stretch. */
  const stretches = $derived(flights(plan.points, plan.task));
  let picked = $state(0);
  const at = $derived(Math.min(picked, stretches.length - 1));
  const flight = $derived(stretches[at] ?? { points: [], task: plan.task });
  const ready = $derived((current.flight ? flight : plan).points.length > 1);

  function read(): string {
    try {
      return localStorage.getItem(KEY) ?? '';
    } catch {
      return '';
    }
  }

  function pick(id: string) {
    chosen = id;
    try {
      localStorage.setItem(KEY, id);
    } catch {
      // Storage blocked: the choice only lasts for this visit.
    }
  }

  async function download(e: PlannerExport) {
    error = '';
    let bytes: Uint8Array;
    try {
      bytes = await e.write({
        ...(e.flight ? flight : { points: plan.pathPoints, task: plan.task }),
        speed: plan.speed
      });
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      return;
    }

    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: e.mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `updraft-route-${new Date().toISOString().slice(0, 10)}.${e.extension}`;
    a.click();
    // Revoking at once can cancel the download in some browsers.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
</script>

<div class="row">
  <label for="plan-export-format">{m.plan_export_format()}</label>
  <select id="plan-export-format" value={current.id} onchange={(ev) => pick(ev.currentTarget.value)}>
    {#each exports as e (e.id)}<option value={e.id}>
        {e.title()} (.{e.extension})
      </option>{/each}
  </select>
  {#if stretches.length > 1}
    <label for="plan-export-flight">{m.plan_export_flight()}</label>
    <select id="plan-export-flight" value={at} onchange={(ev) => (picked = Number(ev.currentTarget.value))}>
      {#each stretches as s, i (i)}<option value={i}>
          {m.plan_export_flight_item({
            n: i + 1,
            from: nameOf(s.points[0], 0),
            to: nameOf(s.points[s.points.length - 1], 0)
          })}
        </option>{/each}
    </select>
  {/if}
  <button onclick={() => download(current)} disabled={!ready}>{m.plan_export_download()}</button>
  <button onclick={() => qr.open()} disabled={flight.points.length < 2}>{m.task_qr_export()}</button>
</div>
<QrExportDialog bind:this={qr} {flight} />
{#if error}<p class="error" role="alert">{error}</p>{/if}

<style>
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .error {
    color: var(--danger);
    margin: 0;
    font-size: 0.85rem;
  }
</style>
