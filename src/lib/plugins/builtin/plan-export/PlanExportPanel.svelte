<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { planExports, type PlannerExport } from '#lib/plan/exports';
  import type { PlanState } from '#lib/state/plan.svelte';

  import QrExportDialog from './QrExportDialog.svelte';

  let { plan }: { plan: PlanState } = $props();
  let error = $state('');
  let qr: QrExportDialog;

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
  {#each planExports() as e (e.id)}
    <button onclick={() => download(e)} disabled={plan.points.length < 2}>{e.title()}</button>
  {/each}
  <button onclick={() => qr.open()} disabled={plan.points.length < 2}>{m.task_qr_export()}</button>
</div>
<QrExportDialog bind:this={qr} {plan} />
{#if error}<p class="error" role="alert">{error}</p>{/if}

<style>
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .error {
    color: var(--danger);
    margin: 0;
    font-size: 0.85rem;
  }
</style>
