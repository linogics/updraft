<script lang="ts">
  import { m } from '#lib/paraglide/messages';

  /** Called with the text of the task. Throws an error with a message for the user when the text is not a valid task. */
  let { onimport }: { onimport: (text: string) => void } = $props();

  let dialog: HTMLDialogElement;
  let text = $state('');
  let error = $state('');

  /** Opens the dialog as a modal. Fills the field from the clipboard when it holds a task and the browser allows it. */
  export async function open() {
    text = '';
    error = '';
    dialog.showModal();

    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (clip.startsWith('XCTSK:') && !text) text = clip;
    } catch {
      // No permission or no clipboard API, the user pastes by hand.
    }
  }

  function onsubmit(e: SubmitEvent) {
    if ((e.submitter as HTMLButtonElement | null)?.value === 'cancel') return;

    e.preventDefault();
    try {
      onimport(text);
      dialog.close();
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }
</script>

<dialog bind:this={dialog} aria-labelledby="paste-qr-title" closedby="any">
  <h1 id="paste-qr-title">{m.task_paste_title()}</h1>

  <form method="dialog" {onsubmit}>
    <label for="paste-qr-text">{m.task_paste_label()}</label>
    <!-- svelte-ignore a11y_autofocus -->
    <textarea
      id="paste-qr-text"
      rows="6"
      required
      autofocus
      autocomplete="off"
      spellcheck="false"
      placeholder="XCTSK:..."
      aria-describedby={error ? 'paste-qr-error' : undefined}
      aria-invalid={error ? 'true' : undefined}
      bind:value={text}></textarea>

    {#if error}<p class="error" id="paste-qr-error" role="alert">{error}</p>{/if}

    <div class="row">
      <button value="cancel" formnovalidate>{m.common_cancel()}</button>
      <button value="import" class="primary">{m.task_import_submit()}</button>
    </div>
  </form>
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
  dialog::backdrop {
    overscroll-behavior: contain;
  }
  h1 {
    margin: 0 0 var(--space-2);
    font-size: var(--text-lg);
  }
  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  label {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  textarea {
    font-family: var(--font-mono, monospace);
    font-size: var(--text-sm);
    resize: vertical;
  }
  textarea[aria-invalid='true'] {
    border-color: var(--danger);
  }
  p {
    margin: 0;
  }
  .error {
    color: var(--danger);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }
  .row {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }
</style>
