<script lang="ts">
  import { Code } from '@connectrpc/connect';

  import { clubError } from '#lib/club/errors';
  import { m } from '#lib/paraglide/messages';
  import { ApiError, type Club, type ClubApplication } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';

  /** `onaccepted` runs after a pilot became a member. */
  let { club, onaccepted }: { club: Club; onaccepted?: () => void } = $props();

  let apps = $state.raw<ClubApplication[]>([]);
  let error = $state('');
  let busy = $state(false);
  const name = (a: ClubApplication) => a.pilot.name || m.sync_pilot_fallback();

  async function load() {
    try {
      apps = await syncClient.clubsApi().listApplications(club.id);
    } catch (e) {
      error = clubError(e);
    }
  }

  async function decide(a: ClubApplication, accept: boolean) {
    error = '';
    busy = true;
    try {
      const api = syncClient.clubsApi();
      await (accept ? api.acceptApplication(club.id, a.id) : api.rejectApplication(club.id, a.id));
      if (accept) onaccepted?.();
    } catch (e) {
      // Another admin closed it first, the reload shows that.
      if (!(e instanceof ApiError && e.code === Code.NotFound)) error = clubError(e);
    }

    await load();
    busy = false;
  }

  $effect(() => void load());
</script>

<!-- Changes by other admins show when the pilot comes back to the tab. -->
<svelte:window onfocus={() => !busy && void load()} />

<section aria-labelledby="club-apps">
  <h2 id="club-apps">{m.club_applications()}</h2>
  {#if !apps.length}
    <p class="muted">{m.club_app_none()}</p>
  {:else}
    <ul>
      {#each apps as a (a.id)}
        <li>
          <strong>{name(a)}</strong>
          <dl>
            {#each a.questions as q, i (i)}
              <dt>{q}</dt>
              <dd>{a.answers[i] ?? ''}</dd>
            {/each}
          </dl>
          <div class="row">
            <button
              type="button"
              class="primary"
              aria-label={m.club_app_accept_aria({ pilot: name(a) })}
              disabled={syncClient.readOnly || busy}
              onclick={() => decide(a, true)}
            >
              {m.club_app_accept()}
            </button>
            <button
              type="button"
              aria-label={m.club_app_reject_aria({ pilot: name(a) })}
              disabled={syncClient.readOnly || busy}
              onclick={() => decide(a, false)}
            >
              {m.club_app_reject()}
            </button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
  h2 {
    margin: 0 0 var(--space-2);
    font: 600 18px/1.1 var(--display);
  }
  ul {
    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  dl {
    display: grid;
    gap: var(--space-half);
    margin: var(--space-1) 0;
  }
  dt {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  dd {
    margin: 0 0 var(--space-1);
    overflow-wrap: anywhere;
  }
  .row {
    display: flex;
    gap: var(--space-2);
  }
  p {
    margin: 0;
  }
  .muted {
    color: var(--muted);
  }
  .error {
    margin-top: var(--space-2);
    color: var(--danger);
  }
</style>
