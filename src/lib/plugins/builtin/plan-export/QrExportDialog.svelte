<script lang="ts">
  import type { TaskMeta, TaskPoint } from '@linogics/updraft-analysis/task/model';

  import { encodeTaskQr } from '#lib/domain/xctskQr';
  import { m } from '#lib/paraglide/messages';

  let { flight }: { flight: { points: TaskPoint[]; task: TaskMeta } } = $props();

  let dialog: HTMLDialogElement;
  let canvas: HTMLCanvasElement;
  let error = $state('');

  /** Opens the dialog as a modal and draws the code of the current task. */
  export async function open() {
    error = '';
    dialog.showModal();

    try {
      const { drawQr } = await import('#lib/qr/encode');
      await drawQr(canvas, encodeTaskQr(flight.points, flight.task));
    } catch (err) {
      console.error('Could not draw the QR code', err);
      error = m.task_qr_big();
    }
  }

  function download() {
    canvas.toBlob((blob) => {
      if (!blob) return;

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `updraft-task-${new Date().toISOString().slice(0, 10)}.png`;
      a.click();
      // Revoking at once can cancel the download in some browsers.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  }
</script>

<dialog bind:this={dialog} aria-labelledby="qr-export-title" closedby="any">
  <h1 id="qr-export-title">{m.task_qr_title()}</h1>

  <p class="hint">{m.task_qr_hint()} {m.task_qr_points({ n: flight.points.length })}</p>
  <canvas bind:this={canvas} aria-label={m.task_qr_alt()} hidden={!!error}>{m.task_qr_alt()}</canvas>
  {#if error}<p class="error" role="alert">{error}</p>{/if}

  <div class="row">
    <button type="button" onclick={download} disabled={!!error}>{m.task_qr_download()}</button>
    <button type="button" class="primary" onclick={() => dialog.close()}>{m.common_close()}</button>
  </div>
</dialog>

<style>
  dialog {
    width: min(560px, calc(100vw - 32px));
    max-height: calc(100vh - 32px);
    margin: auto;
    padding: var(--space-4);
    font-size: var(--text-md);
  }
  dialog:modal {
    overscroll-behavior: contain;
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  dialog::backdrop {
    overscroll-behavior: contain;
  }
  h1 {
    margin: 0;
    font-size: var(--text-lg);
  }
  p {
    margin: 0;
  }
  .hint {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  canvas {
    align-self: center;
    inline-size: min(100%, 480px);
    aspect-ratio: 1;
    image-rendering: pixelated;
  }
  .error {
    color: var(--danger);
    font-size: var(--text-sm);
  }
  .row {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }
</style>
