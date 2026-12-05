<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { addPlugin } from '#lib/plugins/actions';
  import { flightRepository } from '#lib/storage';
  import { downloadBackup, restoreBackup } from '#lib/storage/backup';
  import { syncClient } from '#lib/sync/client.svelte';

  let { ondone }: { ondone: () => void } = $props();

  let includeToken = $state(false);
  // Raw: a deep state proxy cannot be stored in IndexedDB.
  let pending = $state.raw<unknown>(null);
  let message = $state('');
  let failed = $state(false);
  let restored = $state(false);
  let offered = $state<{ id: string; name: string; url: string }[]>([]);
  let chosen = $state<string[]>([]);
  let installing = $state(false);
  let replaceDialog: HTMLDialogElement;
  let counts = $state({ local: 0, backup: 0 });

  function say(text: string, error = false) {
    message = text;
    failed = error;
    restored = false;
  }

  async function exportBackup() {
    try {
      const count = await downloadBackup(includeToken);
      say(m.backup_exported({ count }));
    } catch (err) {
      say(err instanceof Error ? err.message : String(err), true);
    }
  }

  async function pick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    try {
      pending = JSON.parse(await file.text());
      say(m.backup_loaded({ name: file.name }));
    } catch {
      pending = null;
      say(m.backup_invalid_json(), true);
    }
  }

  async function askReplace() {
    const b = pending as { flights?: unknown[]; manual?: unknown[] };
    counts = {
      local: (await flightRepository.list()).length,
      backup: (b.flights?.length ?? 0) + (b.manual?.length ?? 0)
    };
    replaceDialog.showModal();
  }

  async function restore(mode: 'merge' | 'replace') {
    replaceDialog.close();

    try {
      const n = await restoreBackup(pending, mode);
      pending = null;
      say(m.backup_restored({ flights: n.flights, manual: n.manual, cameraPaths: n.cameraPaths }));
      restored = true;
      offered = n.plugins;
      chosen = [];
      ondone();
    } catch (err) {
      say(err instanceof Error ? err.message : String(err), true);
    }
  }

  async function installChosen() {
    installing = true;
    const errors: string[] = [];
    const failedUrls: string[] = [];
    let done = 0;
    for (const p of offered.filter((e) => chosen.includes(e.url))) {
      try {
        await addPlugin(p.url);
        done++;
      } catch (err) {
        failedUrls.push(p.url);
        errors.push(m.backup_plugins_failed({ name: p.name, error: err instanceof Error ? err.message : String(err) }));
      }
    }

    offered = offered.filter((e) => !chosen.includes(e.url) || failedUrls.includes(e.url));
    chosen = [];
    installing = false;
    say([m.backup_plugins_done({ count: done }), ...errors].join(' '), errors.length > 0);
    restored = true;
  }
</script>

<div>
  <p class="muted">{m.backup_intro()}</p>
  <label class="check"><input type="checkbox" bind:checked={includeToken} /> {m.backup_include_keys()}</label>
  {#if includeToken}<p class="muted">{m.backup_keys_warning()}</p>{/if}
  <div class="row">
    <button onclick={exportBackup}>{m.backup_export()}</button>
    <label class="file">
      <input type="file" accept=".json,application/json" onchange={pick} />
      <span>{m.backup_import()}</span>
    </label>
  </div>
  {#if pending}
    <div class="row">
      <button
        onclick={() => restore('merge')}
        disabled={syncClient.readOnly}
        title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
      >
        {m.backup_merge()}
      </button>
      <button
        onclick={askReplace}
        disabled={syncClient.readOnly}
        title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
      >
        {m.backup_replace()}
      </button>
    </div>
  {/if}
  <dialog bind:this={replaceDialog} aria-labelledby="backup-replace-title" closedby="any">
    <h1 id="backup-replace-title">{m.backup_replace_title()}</h1>
    <p>{m.backup_replace_text(counts)}</p>
    <div class="row">
      <button type="button" onclick={exportBackup}>{m.backup_export_first()}</button>
      <button type="button" class="danger" onclick={() => restore('replace')}>{m.backup_replace()}</button>
      <button type="button" onclick={() => replaceDialog.close()}>{m.common_cancel()}</button>
    </div>
  </dialog>
  {#if offered.length}
    <fieldset>
      <legend>{m.backup_plugins_legend()}</legend>
      {#each offered as p (p.url)}
        <label class="check"><input type="checkbox" value={p.url} bind:group={chosen} /> {p.name} ({p.url})</label>
      {/each}
      <p class="muted">{m.plugin_trust_warning()}</p>
      <p class="muted">{m.backup_plugins_grants()}</p>
      <button onclick={installChosen} disabled={installing || !chosen.length}>{m.backup_plugins_install()}</button>
    </fieldset>
  {/if}
  {#if message}<p class:error={failed} role="status">{message}</p>{/if}
  {#if restored}<button onclick={() => location.reload()}>{m.backup_reload()}</button>{/if}
</div>

<style>
  dialog {
    width: min(480px, calc(100vw - 32px));
    margin: auto;
    padding: var(--space-4);
    font-size: var(--text-md);
  }
  h1 {
    margin: 0 0 var(--space-2);
    font-size: var(--text-lg);
  }
  dialog p {
    margin: 0 0 var(--space-3);
  }
  .muted {
    color: var(--muted);
    margin: var(--space-1) 0;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: var(--space-2) 0;
  }
  fieldset {
    margin: var(--space-2) 0;
  }
  .error {
    color: var(--danger);
  }
  .file {
    position: relative;
  }
  /* Visually hidden but focusable, the span shows the focus ring. */
  .file input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
  .file span {
    display: inline-flex;
    align-items: center;
    min-height: var(--control-h);
    padding: 0 var(--space-3);
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: var(--btn);
    font-size: var(--text-md);
  }
  .file:hover span {
    background: var(--btn-hi);
  }
  .file:focus-within span {
    outline: 2px solid var(--ring);
    outline-offset: 2px;
  }
</style>
