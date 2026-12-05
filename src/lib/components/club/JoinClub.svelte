<script lang="ts">
  import { Code } from '@connectrpc/connect';

  import { clubError } from '#lib/club/errors';
  import { m } from '#lib/paraglide/messages';
  import { ApiError, type InviteInfo } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';

  /** `ondone` runs after the pilot joined or applied, so the page can drop the token. */
  let {
    token,
    ondone,
    onclear,
    ondismiss
  }: {
    token: string;
    ondone: (joinedClubId: string | null) => void;
    /** The token is of no use any more, so the page forgets it. */
    onclear: () => void;
    ondismiss: () => void;
  } = $props();

  let info = $state.raw<InviteInfo | null>(null);
  let answers = $state<string[]>([]);
  let invalid = $state(false);
  let error = $state('');
  let busy = $state(false);
  let result = $state('');

  $effect(() => {
    if (!syncClient.hasClub) return;

    let current = true;
    syncClient
      .clubsApi()
      .getInvite(token)
      .then(
        (i) => {
          if (!current) return;

          // Already a member, so there is nothing to join: open the club.
          if (i.clubId) {
            result = m.club_join_member({ club: i.name });
            ondone(i.clubId);
            return;
          }

          info = i;
          answers = i.questions.map(() => '');
        },
        (e: unknown) => {
          if (!current) return;
          if (e instanceof ApiError && e.code === Code.NotFound) {
            invalid = true;
            onclear();
          } else error = clubError(e);
        }
      );
    return () => (current = false);
  });

  async function join(e: SubmitEvent) {
    e.preventDefault();
    if (!info) return;

    busy = true;
    error = '';

    try {
      const res = await syncClient.joinClub(token, answers);
      result =
        res.kind === 'joined' ? m.club_join_joined({ club: res.club.name }) : m.club_join_applied({ club: info.name });
      info = null;
      ondone(res.kind === 'joined' ? res.club.id : null);
    } catch (err) {
      if (err instanceof ApiError && err.code === Code.NotFound) {
        invalid = true;
        onclear();
      } else error = clubError(err);
    } finally {
      busy = false;
    }
  }
</script>

<section>
  {#if !syncClient.hasClub}
    <p role="status">{m.club_join_signin()} <a href="/">{m.home_logbook_title()}</a></p>
  {:else if result}
    <p role="status">{result}</p>
  {:else if invalid}
    <p class="error" role="alert">{m.club_join_invalid()}</p>
  {:else if info}
    <h2 id="club-join">{m.club_join_title({ club: info.name })}</h2>
    {#if info.description}<p class="muted">{info.description}</p>{/if}
    <form onsubmit={join}>
      {#each info.questions as q, i (i)}
        <label>{q} <textarea rows="2" required bind:value={answers[i]}></textarea></label>
      {/each}
      <div>
        <button type="submit" class="primary" disabled={busy || syncClient.readOnly}>
          {info.questions.length ? m.club_join_apply() : m.club_join_button()}
        </button>
      </div>
    </form>
  {:else if !error}
    <p class="muted" role="status">{m.club_loading()}</p>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <button type="button" class="dismiss" onclick={ondismiss}>{m.common_close()}</button>
</section>

<style>
  section {
    padding: var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }
  h2 {
    margin: 0 0 var(--space-2);
    font: 600 18px/1.1 var(--display);
  }
  form {
    display: grid;
    gap: var(--space-2);
    max-width: 480px;
  }
  label {
    display: grid;
    gap: var(--space-half);
  }
  p {
    margin: 0;
  }
  .dismiss {
    margin-top: var(--space-2);
  }
  .muted {
    color: var(--muted);
  }
  .error {
    color: var(--danger);
  }
</style>
