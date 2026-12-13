<script lang="ts">
  import { clubError } from '#lib/club/errors';
  import ClubComments from '#lib/components/social/ClubComments.svelte';
  import KudosButton from '#lib/components/social/KudosButton.svelte';
  import { m } from '#lib/paraglide/messages';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { syncClient } from '#lib/sync/client.svelte';

  let { studio }: { studio: StudioState } = $props();

  const club = $derived(studio.club);
  // The flight id of a club flight is its feed key. The panel follows the selected pilot.
  const entry = $derived(club?.entries.find((e) => e.key === studio.selected?.flight.id));
  let members = $state.raw<{ id: string; name: string }[]>([]);
  let error = $state('');

  // The mention list is optional, so a failed call only leaves it empty.
  $effect(() => {
    const id = club?.id;
    members = [];
    if (!id || !syncClient.hasSocial) return;

    let current = true;
    syncClient
      .clubsApi()
      .listMembers(id)
      .then(
        (list) => current && (members = list.map((x) => ({ id: x.id, name: x.name }))),
        (e) => current && (error = clubError(e))
      );
    return () => (current = false);
  });

  // The feed entry keeps the kudos the pilot gave, so switching pilots shows them again.
  function kudos(key: string, given: boolean, count: number) {
    if (club) {
      studio.club = {
        ...club,
        entries: club.entries.map((e) => (e.key === key ? { ...e, kudosGiven: given, kudosCount: count } : e))
      };
    }
  }
</script>

{#if club && entry && syncClient.hasSocial}
  <p class="head">
    <KudosButton
      clubId={club.id}
      flightKey={entry.key}
      pilot={entry.stats.pilot}
      count={entry.kudosCount}
      given={entry.kudosGiven}
      onerror={(e) => (error = e)}
      onchange={(given, n) => kudos(entry.key, given, n)}
    />
    <span>{entry.stats.pilot}</span>
  </p>
  <div role="alert">{error}</div>
  <ClubComments clubId={club.id} flightKey={entry.key} role={club.role} flightOwner={entry.mine} {members} />
{:else}
  <p class="muted">{m.social_panel_empty()}</p>
{/if}

<style>
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  [role='alert']:empty {
    display: none;
  }
</style>
