<script lang="ts">
  import { clubError } from '#lib/club/errors';
  import { m } from '#lib/paraglide/messages';
  import type { Club } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';

  /** Called with the club the server stored. */
  let { onsaved }: { onsaved?: (club: Club) => void } = $props();

  let dialog: HTMLDialogElement;
  let editing = $state.raw<Club | null>(null);
  let name = $state('');
  let description = $state('');
  let questions = $state('');
  let error = $state('');
  let busy = $state(false);

  /** Opens the form empty for a new club, or filled for `club`. */
  export function open(club?: Club) {
    editing = club ?? null;
    name = club?.name ?? '';
    description = club?.description ?? '';
    questions = club?.questions.join('\n') ?? '';
    error = '';
    dialog.showModal();
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = '';

    const input = {
      name: name.trim(),
      description: description.trim(),
      questions: syncClient.hasApplications
        ? questions
            .split('\n')
            .map((q) => q.trim())
            .filter(Boolean)
        : []
    };

    try {
      const club = editing ? await syncClient.updateClub(editing.id, input) : await syncClient.createClub(input);
      dialog.close();
      onsaved?.(club);
    } catch (err) {
      error = clubError(err);
    } finally {
      busy = false;
    }
  }
</script>

<dialog bind:this={dialog} aria-labelledby="club-dialog-title" closedby="closerequest">
  <h1 id="club-dialog-title">{editing ? m.club_edit_title({ club: editing.name }) : m.club_new()}</h1>
  <form onsubmit={submit}>
    <label>{m.club_name()} <input required maxlength="100" autocomplete="off" bind:value={name} /></label>
    <label>{m.club_description()} <textarea rows="2" bind:value={description}></textarea></label>
    {#if syncClient.hasApplications}
      <label>
        {m.club_questions()}
        <textarea rows="3" aria-describedby="club-questions-hint" bind:value={questions}></textarea>
      </label>
      <p id="club-questions-hint" class="muted">{m.club_questions_hint()}</p>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="row">
      <button type="submit" class="primary" disabled={busy || syncClient.readOnly}>
        {editing ? m.common_save() : m.club_create()}
      </button>
      <button type="button" onclick={() => dialog.close()}>{m.common_cancel()}</button>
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
  h1 {
    margin: 0 0 var(--space-2);
    font-size: var(--text-lg);
  }
  form {
    display: grid;
    gap: var(--space-2);
  }
  label {
    display: grid;
    gap: var(--space-half);
  }
  p {
    margin: 0;
  }
  .muted {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .error {
    color: var(--danger);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
</style>
