<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { importTaskText } from '#lib/plan/taskImport';
  import type { PlanState } from '#lib/state/plan.svelte';

  let { plan }: { plan: PlanState } = $props();

  /** Time between two decode attempts on the camera image, milliseconds. */
  const SCAN_INTERVAL = 250;

  let dialog: HTMLDialogElement;
  let video: HTMLVideoElement;
  let picker: HTMLInputElement;
  let error = $state('');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stream: MediaStream | undefined;

  /** Opens the dialog as a modal and starts the camera. Without a camera the image picker stays usable. */
  export async function open() {
    error = '';
    dialog.showModal();

    if (!navigator.mediaDevices?.getUserMedia) {
      error = m.task_scan_nocamera();
      return;
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    } catch (err) {
      error =
        err instanceof DOMException && err.name === 'NotFoundError' ? m.task_scan_nocamera() : m.task_scan_denied();
      return;
    }

    // The dialog was closed while the browser asked for permission.
    if (!dialog.open) {
      stop();
      return;
    }

    video.srcObject = stream;
    try {
      await video.play();
    } catch {
      // Closing the dialog interrupts play.
      return;
    }

    void scan();
  }

  function stop() {
    clearTimeout(timer);
    timer = undefined;
    stream?.getTracks().forEach((t) => t.stop());
    stream = undefined;
    if (video) video.srcObject = null;
  }

  /** Takes a text of a code. Returns true when the task was imported. */
  function take(text: string | null): boolean {
    if (!text) return false;

    try {
      importTaskText(plan, text);
      dialog.close();

      return true;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);

      return false;
    }
  }

  async function scan() {
    // Loaded here so the decoder stays out of the page until a user scans.
    const { decodeQr } = await import('#lib/qr/decode');
    const tick = async () => {
      if (!stream) return;

      try {
        if (take(await decodeQr(video))) return;
      } catch (err) {
        console.error('QR decode failed', err);
      }

      timer = setTimeout(() => void tick(), SCAN_INTERVAL);
    };

    await tick();
  }

  async function pick(e: Event & { currentTarget: HTMLInputElement }) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;

    error = '';
    try {
      const bitmap = await createImageBitmap(file);
      const { decodeQr } = await import('#lib/qr/decode');
      const text = await decodeQr(bitmap);
      bitmap.close();
      if (!take(text) && !text) error = m.task_scan_none();
    } catch {
      error = m.task_scan_none();
    }
  }
</script>

<dialog bind:this={dialog} aria-labelledby="scan-qr-title" closedby="any" onclose={stop}>
  <h1 id="scan-qr-title">{m.task_scan_title()}</h1>

  <p class="hint">{m.task_scan_hint()}</p>
  <!-- A live camera preview has no captions or transcript. -->
  <!-- svelte-ignore a11y_media_has_caption -->
  <video bind:this={video} playsinline muted aria-hidden="true"></video>

  {#if error}<p class="error" role="alert">{error}</p>{/if}

  <div class="row">
    <button type="button" onclick={() => picker.click()}>{m.task_scan_pick()}</button>
    <input bind:this={picker} type="file" accept="image/*" hidden onchange={pick} />
    <button type="button" class="primary" onclick={() => dialog.close()}>{m.common_close()}</button>
  </div>
</dialog>

<style>
  dialog {
    width: min(480px, calc(100vw - 32px));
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
  video {
    inline-size: 100%;
    aspect-ratio: 4 / 3;
    object-fit: cover;
    border-radius: var(--radius);
    background: #000;
  }
  .error {
    color: var(--danger);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }
  .row {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }
</style>
