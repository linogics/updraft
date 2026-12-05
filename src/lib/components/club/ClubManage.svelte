<script lang="ts">
  import { clubError } from '#lib/club/errors';
  import { m } from '#lib/paraglide/messages';
  import type { Club } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';

  import ClubApplications from './ClubApplications.svelte';
  import ClubInvite from './ClubInvite.svelte';
  import ClubMembers from './ClubMembers.svelte';
  import ClubTags from './ClubTags.svelte';

  let { club, onedit, ontags }: { club: Club; onedit: () => void; ontags?: () => void } = $props();

  const ROLES = {
    owner: () => m.club_role_owner(),
    admin: () => m.club_role_admin(),
    member: () => m.club_role_member()
  };
  let error = $state('');
  let busy = $state(false);
  // Bumped when the member list changes outside of it.
  let members = $state(0);
  const admin = $derived(club.role !== 'member');

  async function end(confirmText: string, call: () => Promise<void>) {
    if (!confirm(confirmText)) return;
    error = '';
    busy = true;

    try {
      await call();
    } catch (e) {
      error = clubError(e);
    } finally {
      busy = false;
    }
  }
</script>

{#key club.id}
  <div class="manage">
    <section aria-labelledby="club-about">
      <h2 id="club-about">{club.name}</h2>
      {#if club.description}<p>{club.description}</p>{/if}
      <p class="muted">{m.club_your_role({ role: ROLES[club.role]() })}</p>
      <div class="row">
        {#if admin}<button type="button" disabled={syncClient.readOnly || busy} onclick={onedit}>
            {m.club_edit()}
          </button>{/if}
        <button
          type="button"
          disabled={syncClient.readOnly || busy || club.role === 'owner'}
          aria-describedby={club.role === 'owner' ? 'club-leave-owner' : undefined}
          onclick={() => end(m.club_leave_confirm({ club: club.name }), () => syncClient.leaveClub(club.id))}
        >
          {m.club_leave()}
        </button>
        {#if club.role === 'owner'}
          <button
            type="button"
            class="danger"
            disabled={syncClient.readOnly || busy}
            onclick={() => end(m.club_delete_confirm({ club: club.name }), () => syncClient.deleteClub(club.id))}
          >
            {m.club_delete()}
          </button>
        {/if}
      </div>
      {#if club.role === 'owner'}<p id="club-leave-owner" class="muted">{m.club_leave_owner()}</p>{/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
    </section>

    {#key members}<ClubMembers {club} />{/key}
    {#if admin}<ClubInvite {club} />{/if}
    {#if admin && syncClient.hasApplications}<ClubApplications {club} onaccepted={() => members++} />{/if}
    {#if syncClient.hasClubTags}<ClubTags {club} onchanged={ontags} />{/if}
  </div>
{/key}

<style>
  .manage {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr));
    align-items: start;
    gap: var(--space-3);
  }
  .manage :global(section),
  section {
    padding: var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }
  h2 {
    margin: 0 0 var(--space-2);
    font: 600 18px/1.1 var(--display);
    overflow-wrap: anywhere;
  }
  p {
    margin: 0 0 var(--space-2);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .muted {
    color: var(--muted);
  }
  .error {
    color: var(--danger);
  }
</style>
