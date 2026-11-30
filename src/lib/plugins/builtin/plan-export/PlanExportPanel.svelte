<script lang="ts">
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
      bytes = await e.write({ points: plan.points, speed: plan.speed, task: plan.task });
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
  <button onclick={() => download(current)} disabled={plan.points.length < 2}>{m.plan_export_download()}</button>
  <button onclick={() => qr.open()} disabled={plan.points.length < 2}>{m.task_qr_export()}</button>
</div>
<QrExportDialog bind:this={qr} {plan} />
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
