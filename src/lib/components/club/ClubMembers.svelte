<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import type { Club, ClubMember } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';

  let { club }: { club: Club } = $props();

  const RANK = { owner: 0, admin: 1, member: 2 };
  const ROLES = {
    owner: () => m.club_role_owner(),
    admin: () => m.club_role_admin(),
    member: () => m.club_role_member()
  };

  let members = $state.raw<ClubMember[]>([]);
  let error = $state('');
  const sorted = $derived([...members].sort((a, b) => RANK[a.role] - RANK[b.role] || a.name.localeCompare(b.name)));
  const self = $derived(syncClient.userId);
  const name = (x: ClubMember) => x.name || m.sync_pilot_fallback();

  async function load() {
    try {
      members = await syncClient.clubsApi().listMembers(club.id);
    } catch (e) {
      error = m.club_action_error({ error: e instanceof Error ? e.message : String(e) });
    }
  }

  async function act(call: () => Promise<unknown>) {
    error = '';
    try {
      await call();
    } catch (e) {
      error = m.club_action_error({ error: e instanceof Error ? e.message : String(e) });
    }

    await load();
  }

  function remove(x: ClubMember) {
    if (confirm(m.club_remove_confirm({ pilot: name(x), club: club.name }))) {
      void act(() => syncClient.clubsApi().removeMember(club.id, x.id));
    }
  }

  function hand(x: ClubMember) {
    if (confirm(m.club_transfer_confirm({ pilot: name(x), club: club.name }))) {
      void act(() => syncClient.transferOwnership(club.id, x.id));
    }
  }

  $effect(() => void load());
</script>

<section aria-labelledby="club-members">
  <h2 id="club-members">{m.club_members()}</h2>
  <ul>
    {#each sorted as x (x.id)}
      {@const other = x.id !== self}
      <li>
        <span class="who">
          {name(x)}{#if !other}<em>{m.club_you()}</em>{/if}
        </span>
        {#if club.role !== 'member' && other && x.role !== 'owner'}
          <select
            aria-label={m.club_member_role({ pilot: name(x) })}
            value={x.role}
            disabled={syncClient.readOnly}
            onchange={(e) =>
              void act(() =>
                syncClient.clubsApi().setRole(club.id, x.id, e.currentTarget.value === 'admin' ? 'admin' : 'member')
              )}
          >
            <option value="member">{ROLES.member()}</option>
            <option value="admin">{ROLES.admin()}</option>
          </select>
          <button type="button" disabled={syncClient.readOnly} onclick={() => remove(x)}>
            {m.club_member_remove({ pilot: name(x) })}
          </button>
        {:else}
          <span class="muted">{ROLES[x.role]()}</span>
        {/if}
        {#if club.role === 'owner' && other}
          <button type="button" disabled={syncClient.readOnly} onclick={() => hand(x)}>
            {m.club_member_owner({ pilot: name(x) })}
          </button>
        {/if}
      </li>
    {/each}
  </ul>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
  h2 {
    margin: 0 0 var(--space-2);
    font: 600 18px/1.1 var(--display);
  }
  ul {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .who {
    flex: 1 1 10em;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  em {
    margin-left: 6px;
    padding: 1px 6px;
    border: 1px solid var(--primary-hi);
    border-radius: 999px;
    color: var(--primary-hi);
    font-size: var(--text-xs);
    font-style: normal;
    font-weight: 500;
  }
  .muted {
    color: var(--muted);
  }
  .error {
    margin: var(--space-2) 0 0;
    color: var(--danger);
  }
</style>
