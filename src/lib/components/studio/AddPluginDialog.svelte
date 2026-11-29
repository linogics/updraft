<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { addPlugin } from '#lib/plugins/actions';
  import type { PluginKind } from '#lib/plugins/core';
  import type { PluginEntry } from '#lib/plugins/entries';
  import type { WriteService } from '#lib/plugins/grants';

  /** Limits the accepted plugin kinds. Any kind when left out. `onadded` runs after a successful add. */
  let { kinds, onadded }: { kinds?: PluginKind[]; onadded?: (entry: PluginEntry) => void } = $props();

  let dialog: HTMLDialogElement;
  let url = $state('');
  let error = $state('');
  let busy = $state(false);
  // Set while the dialog asks which changes the plugin may make.
  let asking = $state<{ writes: WriteService[]; picked: string[]; done: (grants: string[] | null) => void }>();

  const consent = (writes: WriteService[]) =>
    new Promise<string[] | null>((done) => (asking = { writes, picked: writes.map((w) => w.name), done }));

  // Escape, Cancel or a click outside declines.
  function onclose() {
    asking?.done(null);
    asking = undefined;
  }

  /** Opens the dialog as a modal. The browser returns focus to the opener on close. */
  export function open() {
    url = '';
    error = '';
    dialog.showModal();
  }

  async function onsubmit(e: SubmitEvent) {
    // Cancel closes the dialog through its form method, nothing to check.
    if ((e.submitter as HTMLButtonElement | null)?.value === 'cancel') return;

    if (asking) {
      e.preventDefault();
      asking.done(asking.picked);
      asking = undefined;
      return;
    }

    e.preventDefault();
    busy = true;
    error = '';
    try {
      const entry = await addPlugin(url, { kinds, consent });
      dialog.close();
      onadded?.(entry);
    } catch (err) {
      if (!dialog.open) return;
      console.error('Could not add plugin', err);
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<dialog bind:this={dialog} aria-labelledby="add-plugin-title" closedby="any" {onclose}>
  <h1 id="add-plugin-title">{m.plugin_add_title()}</h1>

  <form method="dialog" {onsubmit}>
    {#if asking}
      <fieldset>
        <legend>{m.plugin_consent_title()}</legend>
        {#each asking.writes as w (w.name)}
          <label>
            <input type="checkbox" value={w.name} bind:group={asking.picked} />
            {m.plugin_consent_item({ service: w.name, methods: w.methods.join(', ') })}
          </label>
        {/each}
      </fieldset>

      <div class="row">
        <button value="cancel" formnovalidate>{m.common_cancel()}</button>
        <button value="allow" class="primary">{m.plugin_consent_allow()}</button>
      </div>
    {:else}
      <p class="warning" id="add-plugin-warning">{m.plugin_trust_warning()}</p>

      <p><a href="/api" target="_blank" rel="noopener">{m.api_link()}</a></p>

      <label for="add-plugin-url">{m.plugin_url_label()}</label>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        id="add-plugin-url"
        type="url"
        name="url"
        required
        autofocus
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        placeholder="https://example.com/plugin.js"
        aria-describedby="add-plugin-warning{error ? ' add-plugin-error' : ''}"
        aria-invalid={error ? 'true' : undefined}
        bind:value={url}
      />

      {#if error}
        <p class="error" id="add-plugin-error" role="alert">{error}</p>
      {/if}

      <div class="row">
        <button value="cancel" formnovalidate>{m.common_cancel()}</button>
        <button value="add" class="primary" disabled={busy}>{busy ? m.plugin_adding() : m.plugin_add_submit()}</button>
      </div>
    {/if}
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
    overflow: hidden;
    overscroll-behavior: contain;
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  h1 {
    margin: 0;
    font-size: var(--text-lg);
  }
  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  p {
    margin: 0;
  }
  .warning {
    padding: var(--space-2) 10px;
    border: 1px solid var(--warn, var(--border-hi));
    border-radius: var(--radius);
    background: var(--surface-2);
  }
  label {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  input[aria-invalid='true'] {
    border-color: var(--danger);
  }
  fieldset {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: var(--space-2) 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  fieldset label {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--text);
    font-size: var(--text-md);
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
