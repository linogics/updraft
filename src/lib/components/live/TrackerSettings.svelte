<script lang="ts">
  import { onMount } from 'svelte';

  import { m } from '#lib/paraglide/messages';
  import type { Tracker, TrackerSourceName } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';

  const SOURCES: Record<TrackerSourceName, () => string> = {
    inreach: () => m.livetrack_source_inreach(),
    spot: () => m.livetrack_source_spot(),
    ogn: () => m.livetrack_source_ogn()
  };
  const HINTS: Record<TrackerSourceName, () => string> = {
    inreach: () => m.livetrack_hint_inreach(),
    spot: () => m.livetrack_hint_spot(),
    ogn: () => m.livetrack_hint_ogn()
  };

  let trackers = $state.raw<Tracker[]>([]);
  let error = $state('');
  let busy = $state(false);
  // The form adds a tracker, or edits the label and the clubs of the one in `editing`.
  let editing = $state<Tracker | null>(null);
  let adding = $state(false);
  let source = $state<TrackerSourceName>('inreach');
  let identifier = $state('');
  let password = $state('');
  let label = $state('');
  let clubIds = $state<string[]>([]);

  const failure = (e: unknown) => m.livetrack_action_error({ error: e instanceof Error ? e.message : String(e) });
  const clubName = (id: string) => syncClient.clubs.find((c) => c.id === id)?.name ?? id;

  async function load() {
    try {
      trackers = await syncClient.liveApi().listTrackers();
    } catch (e) {
      error = failure(e);
    }
  }

  function reset() {
    editing = null;
    adding = false;
    identifier = '';
    // The password leaves the page state as soon as the form closes.
    password = '';
    label = '';
    clubIds = [];
    source = 'inreach';
  }

  function edit(t: Tracker) {
    reset();
    editing = t;
    label = t.label;
    clubIds = [...t.clubIds];
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = '';
    try {
      const api = syncClient.liveApi();
      if (editing) {
        await api.updateTracker(editing.id, { label: label.trim(), clubIds });
      } else {
        await api.addTracker({
          source,
          identifier: identifier.trim(),
          label: label.trim(),
          clubIds,
          password: source === 'inreach' ? password : ''
        });
      }

      reset();
      await load();
    } catch (err) {
      error = failure(err);
    } finally {
      busy = false;
      // A failed add keeps the other fields, the password is never kept.
      password = '';
    }
  }

  async function remove(t: Tracker) {
    busy = true;
    error = '';
    try {
      await syncClient.liveApi().removeTracker(t.id);
      if (editing?.id === t.id) reset();
      await load();
    } catch (err) {
      error = failure(err);
    } finally {
      busy = false;
    }
  }

  onMount(() => void load());
</script>

<section class="trackers" aria-labelledby="trackers-title">
  <h3 id="trackers-title">{m.livetrack_trackers_title()}</h3>
  <p class="muted">{m.livetrack_trackers_note()}</p>

  {#if trackers.length}
    <ul>
      {#each trackers as t (t.id)}
        <li>
          <span>
            <strong>{t.label || t.identifier}</strong>
            <span class="muted">{SOURCES[t.source]()}, {t.identifier}</span>
            <span class="muted">
              {t.clubIds.length
                ? m.livetrack_shared_with({ clubs: t.clubIds.map(clubName).join(', ') })
                : m.livetrack_private()}
            </span>
          </span>
          {#if t.error}<span class="error">{m.livetrack_poll_error({ error: t.error })}</span>{/if}
          <span class="row">
            <button type="button" disabled={busy} onclick={() => edit(t)}>{m.livetrack_edit()}</button>
            <button type="button" disabled={busy} onclick={() => void remove(t)}>{m.livetrack_remove()}</button>
          </span>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted">{m.livetrack_trackers_none()}</p>
  {/if}

  {#if adding || editing}
    <form onsubmit={submit}>
      {#if !editing}
        <label>
          {m.livetrack_field_source()}
          <select bind:value={source}>
            {#each Object.keys(SOURCES) as s (s)}
              <option value={s}>{SOURCES[s as TrackerSourceName]()}</option>
            {/each}
          </select>
        </label>
        <label>
          {m.livetrack_field_identifier()}
          <input
            type="text"
            name="tracker-identifier"
            autocomplete="off"
            autocapitalize="none"
            spellcheck="false"
            required
            pattern={source === 'ogn' ? '[0-9a-fA-F]{6}' : undefined}
            bind:value={identifier}
          />
          <span class="muted">{HINTS[source]()}</span>
        </label>
        {#if source === 'inreach'}
          <label>
            {m.livetrack_field_password()}
            <input type="password" name="tracker-password" autocomplete="new-password" bind:value={password} />
            <span class="muted">{m.livetrack_password_note()}</span>
          </label>
        {/if}
      {/if}
      <label>
        {m.livetrack_field_label()}
        <input type="text" name="tracker-label" maxlength="40" autocomplete="off" bind:value={label} />
      </label>
      {#if syncClient.clubs.length}
        <fieldset>
          <legend>{m.livetrack_field_clubs()}</legend>
          {#each syncClient.clubs as c (c.id)}
            <label class="check">
              <input type="checkbox" value={c.id} bind:group={clubIds} />
              {c.name}
            </label>
          {/each}
        </fieldset>
      {/if}
      <div class="row">
        <button type="submit" class="primary" disabled={busy}>
          {editing ? m.livetrack_save() : m.livetrack_add()}
        </button>
        <button type="button" onclick={reset}>{m.common_cancel()}</button>
      </div>
    </form>
  {:else}
    <div class="row">
      <button type="button" onclick={() => (adding = true)}>{m.livetrack_add_tracker()}</button>
    </div>
  {/if}
  <div role="alert">
    {#if error}<p class="error">{error}</p>{/if}
  </div>
</section>

<style>
  .trackers ul {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  li > span:first-child {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .muted {
    color: var(--muted);
    margin: var(--space-1) 0;
  }
  .error {
    color: var(--danger);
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
  label.check {
    display: flex;
    gap: var(--space-2);
  }
  fieldset {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    border: 0;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: var(--space-2) 0;
  }
</style>
