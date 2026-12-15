<script lang="ts">
  import { goto } from '$app/navigation';

  import { PENDING_JOIN } from '#lib/club';
  import { ownerFirst } from '#lib/club/errors';
  import NotificationSettings from '#lib/components/social/NotificationSettings.svelte';
  import { m } from '#lib/paraglide/messages';
  import { getLocale } from '#lib/paraglide/runtime';
  import { downloadBackup } from '#lib/storage/backup';
  import type { SignInDiscovery } from '#lib/sync/api/http';
  import { syncClient as client } from '#lib/sync/client.svelte';
  import type { AuthMethod } from '#lib/sync/types';

  // Null means untouched, so the form follows the deploy preset until the user types.
  let urlDraft = $state<string | null>(null);
  let connecting = $state(false);
  let identity = $state('');
  let password = $state('');
  let signingUp = $state(false);
  // The answer of DiscoverSignIn for `identity`. Null shows the email step.
  let discovered = $state.raw<SignInDiscovery | null>(null);
  let signOutDialog: HTMLDialogElement;
  let linkDialog: HTMLDialogElement;
  let exportNote = $state('');
  let deleteDialog: HTMLDialogElement;
  let deleting = $state(false);
  let confirmEmail = $state('');
  let accountNote = $state('');
  let accountError = $state(false);

  // An answer belongs to one server and one signed out visit.
  $effect(() => {
    void [client.session, client.config?.url];
    discovered = null;
  });

  // The client asks through `pending`, the dialog follows it.
  $effect(() => {
    if (client.pending && !linkDialog.open) linkDialog.showModal();
    else if (!client.pending && linkDialog.open) linkDialog.close();
  });

  // A pilot who opened an invite while signed out goes back to its join card once signed in.
  $effect(() => {
    if (client.session && sessionStorage.getItem(PENDING_JOIN)) void goto('/club');
  });

  // The numbers follow the sync runs.
  $effect(() => {
    void client.engine?.lastSyncAt;
    void client.refreshUsage();
  });

  const size = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;
  const usageLines = $derived.by(() => {
    const u = client.usage;
    if (!u) return [];

    return [
      u.storageLimitBytes
        ? m.sync_usage_storage({ used: size(u.storageBytes), limit: size(u.storageLimitBytes) })
        : m.sync_usage_storage_free({ used: size(u.storageBytes) }),
      u.flightsLimit
        ? m.sync_usage_flights({ count: u.flights, limit: u.flightsLimit })
        : m.sync_usage_flights_free({ count: u.flights })
    ];
  });

  async function account(run: () => Promise<string | void>) {
    accountError = false;
    try {
      accountNote = (await run()) ?? '';
    } catch (err) {
      accountError = true;
      accountNote = ownerFirst(err) ?? (err instanceof Error ? err.message : String(err));
    }
  }

  const exportAccount = () =>
    account(async () => {
      await client.exportAccount();
      return m.sync_export_done();
    });

  function askDelete() {
    accountNote = '';
    accountError = false;
    confirmEmail = '';
    deleting = true;
    deleteDialog.showModal();
  }

  async function deleteAccount(e: SubmitEvent) {
    e.preventDefault();
    await account(() => client.deleteAccount(confirmEmail.trim()));
    // A failure stays in the dialog, a success has signed out.
    if (!accountError) deleteDialog.close();
  }

  function askSignOut() {
    exportNote = '';
    signOutDialog.showModal();
  }

  async function exportBackup() {
    try {
      exportNote = m.backup_exported({ count: await downloadBackup(false) });
    } catch (err) {
      exportNote = err instanceof Error ? err.message : String(err);
    }
  }

  function signOut() {
    signOutDialog.close();
    void client.signOut();
  }

  const url = $derived(urlDraft ?? client.preset?.url ?? '');
  const passwordMethod = $derived(client.methods?.some((x) => x.kind === 'password') ?? false);
  const redirects = $derived(
    client.methods?.filter((x): x is Extract<AuthMethod, { kind: 'redirect' }> => x.kind === 'redirect') ?? []
  );
  const status = $derived(client.engine?.status);
  // Another server may not offer discovery, then the old answer is ignored.
  const found = $derived(client.canDiscover ? discovered : null);

  const time = (t: number) => new Date(t).toLocaleTimeString(getLocale(), { timeStyle: 'short' });

  function statusText() {
    const e = client.engine;
    if (!e) return '';
    if (e.status === 'syncing') return m.sync_status_syncing();
    if (e.status === 'offline') return m.sync_status_offline();
    if (e.status === 'error') return m.sync_status_error({ error: e.lastError ?? '' });
    return e.lastSyncAt ? m.sync_status_idle({ time: time(e.lastSyncAt) }) : m.sync_status_never();
  }

  async function connect(e: SubmitEvent) {
    e.preventDefault();
    connecting = true;
    await client.connect({ url });
    connecting = false;
  }

  // Called straight from the click, an OAuth popup needs the user gesture.
  function signInPassword(e: SubmitEvent) {
    e.preventDefault();
    void client.signIn({ kind: 'password' }, { identity, password });
    password = '';
  }

  async function discover(e: SubmitEvent) {
    e.preventDefault();
    discovered = await client.discover(identity);
  }

  async function signUpPassword(e: SubmitEvent) {
    e.preventDefault();
    const signing = client.signUp({ email: identity, password });
    password = '';
    await signing;
    if (client.confirming) signingUp = false;
  }
</script>

<div>
  {#if !client.ready}
    <p class="muted">{m.sync_connecting()}</p>
  {:else if !client.config}
    <p class="muted">{m.sync_intro()}</p>
    <form onsubmit={connect} novalidate>
      <label>
        {m.sync_server()}
        <input
          type="url"
          name="server"
          autocomplete="url"
          placeholder="https://sync.example.com"
          required
          spellcheck="false"
          aria-invalid={client.error !== null}
          value={url}
          oninput={(e) => (urlDraft = e.currentTarget.value)}
        />
      </label>
      <div class="row"><button type="submit" disabled={connecting}>{m.sync_connect()}</button></div>
    </form>
  {:else}
    <p class="muted">
      {m.sync_server_in_use({ url: client.config.url })}
      {#if !client.session}
        <button type="button" class="link" onclick={() => client.disconnect()}>{m.sync_change_server()}</button>
      {/if}
    </p>

    {#if client.session}
      <p>{m.sync_signed_in_as({ user: client.session.user || m.sync_pilot_fallback() })}</p>
      <p class:error={status === 'error'} role="status" data-status={status}>{statusText()}</p>
      <div class="row">
        <button onclick={() => client.syncNow()} disabled={status === 'syncing'}>{m.sync_now()}</button>
      </div>
      {#if client.uploadErrors.length}
        <ul class="error">
          {#each client.uploadErrors as e (e)}<li>{e}</li>{/each}
        </ul>
      {/if}
      {#each usageLines as line (line)}<p class="muted" data-usage>{line}</p>{/each}
      <p class="muted">{m.sync_settings_note()}</p>
      {#if client.hasNotifications}<NotificationSettings />{/if}
      <div class="row">
        <button onclick={askSignOut}>{m.sync_sign_out()}</button>
        <button onclick={() => client.disconnect()}>{m.sync_disconnect()}</button>
      </div>
      <div class="row">
        <button onclick={exportAccount}>{m.sync_export_account()}</button>
        <button onclick={askDelete}>{m.sync_delete_account()}</button>
      </div>
      {#if accountNote && !deleting}<p class:error={accountError} role="status">{accountNote}</p>{/if}
    {:else if !client.methods}
      {#if !client.error}<p class="muted">{m.sync_asking_methods()}</p>{/if}
    {:else}
      {#if client.canDiscover && !found}
        <form onsubmit={discover}>
          <label>
            {m.sync_email()}
            <input
              type="email"
              name="email"
              autocomplete="email"
              autocapitalize="none"
              spellcheck="false"
              required
              bind:value={identity}
            />
          </label>
          <div class="row">
            <button type="submit" disabled={client.busy}>{m.sync_continue()}</button>
          </div>
        </form>
      {/if}
      {#if found}
        <div class="row">
          <span>{identity}</span>
          <button type="button" class="link" onclick={() => (discovered = null)}>{m.sync_other_email()}</button>
        </div>
        {#if found.provider}
          {@const org = found.provider}
          <div class="row">
            <button type="button" disabled={client.busy} onclick={() => client.signIn({ kind: 'redirect', ...org })}>
              {m.sync_continue_with_org({ label: org.label })}
            </button>
          </div>
        {:else if !found.password}
          <p class="muted">{m.sync_no_method_for_address()}</p>
        {/if}
      {/if}
      {#if passwordMethod && (!client.canDiscover || found?.password)}
        {@const up = signingUp && client.canSignUp}
        {#if client.confirming}
          <p role="status">{m.sync_confirm_email({ email: client.confirming })}</p>
        {/if}
        <form onsubmit={up ? signUpPassword : signInPassword}>
          <!-- Kept for password managers, step 1 shows the address. -->
          <label class:visually-hidden={!!found}>
            {up ? m.sync_email() : m.sync_identity()}
            <input
              type={up ? 'email' : 'text'}
              name={up ? 'email' : 'identity'}
              autocomplete={up ? 'email' : 'username'}
              autocapitalize="none"
              spellcheck="false"
              required
              readonly={!!found}
              tabindex={found ? -1 : undefined}
              bind:value={identity}
            />
          </label>
          <label>
            {m.sync_password()}
            <input
              type="password"
              name="password"
              autocomplete={up ? 'new-password' : 'current-password'}
              minlength={up ? 8 : undefined}
              required
              bind:value={password}
            />
          </label>
          <div class="row">
            <button type="submit" disabled={client.busy}>{up ? m.sync_create_account() : m.sync_sign_in()}</button>
          </div>
        </form>
        {#if client.passwordResetUrl && !up}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a page of the sync server -->
          <a href={client.passwordResetUrl} target="_blank" rel="noopener noreferrer">{m.sync_forgot_password()}</a>
        {/if}
        {#if client.canSignUp}
          <button type="button" class="link" onclick={() => (signingUp = !signingUp)}>
            {up ? m.sync_have_account() : m.sync_create_account()}
          </button>
        {/if}
      {/if}
      {#if redirects.length}
        <div class="row">
          {#each redirects as r (r.id)}
            <button type="button" disabled={client.busy} onclick={() => client.signIn(r)}>
              {m.sync_sign_in_with({ label: r.label })}
            </button>
          {/each}
        </div>
      {/if}
      {#if !passwordMethod && !redirects.length}<p class="muted">{m.sync_no_methods()}</p>{/if}
    {/if}
  {/if}

  <dialog bind:this={signOutDialog} aria-labelledby="sync-signout-title" closedby="any">
    <h1 id="sync-signout-title">{m.sync_signout_title()}</h1>
    <p>{m.sync_signout_text()}</p>
    {#if exportNote}<p class="muted" role="status">{exportNote}</p>{/if}
    <div class="row">
      <button type="button" onclick={exportBackup}>{m.sync_signout_export()}</button>
      <button type="button" class="primary" onclick={signOut}>{m.sync_sign_out()}</button>
      <button type="button" onclick={() => signOutDialog.close()}>{m.common_cancel()}</button>
    </div>
  </dialog>

  <dialog
    bind:this={deleteDialog}
    aria-labelledby="sync-delete-title"
    closedby="any"
    onclose={() => (deleting = false)}
  >
    <h1 id="sync-delete-title">{m.sync_delete_title()}</h1>
    <form onsubmit={deleteAccount}>
      <p>{m.sync_delete_text()}</p>
      <label>
        {m.sync_delete_email()}
        <input
          type="email"
          name="confirm-email"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          required
          bind:value={confirmEmail}
        />
      </label>
      {#if accountNote}<p class="error" role="alert">{accountNote}</p>{/if}
      <div class="row">
        <button type="submit" class="primary">{m.sync_delete_account()}</button>
        <button type="button" onclick={() => deleteDialog.close()}>{m.common_cancel()}</button>
      </div>
    </form>
  </dialog>

  <!-- Escape cancels, a click outside does not, the choice replaces data. -->
  <dialog
    bind:this={linkDialog}
    aria-labelledby="sync-choose-title"
    closedby="closerequest"
    onclose={() => client.choose('cancel')}
  >
    <h1 id="sync-choose-title">{m.sync_choose_title()}</h1>
    {#if client.pending}
      {@const q = client.pending}
      <p>{m.sync_choose_text()}</p>
      <p>{m.sync_choose_device(q.local)}</p>
      <p>{m.sync_choose_server(q.server)}</p>
      <p class="muted">{m.sync_choose_keep_device_note({ uploads: q.uploads, deletes: q.deletes })}</p>
      <p class="muted">{m.sync_choose_keep_server_note()}</p>
      <p class="muted">{m.sync_choose_cancel_note()}</p>
    {/if}
    <div class="row">
      <button type="button" onclick={() => client.choose('local')}>{m.sync_choose_keep_device()}</button>
      <button type="button" onclick={() => client.choose('server')}>{m.sync_choose_keep_server()}</button>
      <button type="button" onclick={() => client.choose('cancel')}>{m.common_cancel()}</button>
    </div>
  </dialog>

  <div role="alert">
    {#if client.error}<p class="error">{client.error}</p>{/if}
  </div>
</div>

<style>
  .muted {
    color: var(--muted);
    margin: var(--space-1) 0;
  }
  form {
    display: grid;
    gap: var(--space-2);
    max-width: 360px;
  }
  label {
    display: grid;
    gap: var(--space-half);
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: var(--space-2) 0;
  }
  .error {
    color: var(--danger);
  }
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
    gap: var(--space-2);
  }
  dialog h1 {
    margin: 0;
    font-size: var(--text-lg);
  }
  dialog p {
    margin: 0;
  }
</style>
