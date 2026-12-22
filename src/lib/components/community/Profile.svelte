<script lang="ts">
  import { clubError } from '#lib/club/errors';
  import { communityClient } from '#lib/community/api';
  import { m } from '#lib/paraglide/messages';
  import type { Profile } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';

  let { profile, onsaved }: { profile: Profile; onsaved: (p: Profile) => void } = $props();

  // The form starts from the saved profile and keeps the pilot's edits until saved.
  // svelte-ignore state_referenced_locally
  let enabled = $state(profile.enabled);
  // svelte-ignore state_referenced_locally
  let name = $state(profile.name);
  // svelte-ignore state_referenced_locally
  let clubFlights = $state(profile.showClubFlights);
  const uid = $props.id();
  let busy = $state(false);
  let error = $state('');
  let notice = $state('');

  async function save(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = '';
    notice = '';
    try {
      // Left out, the server keeps the setting.
      const show = syncClient.hasFeedClubFlights ? clubFlights : undefined;
      onsaved(await communityClient().updateProfile(enabled, name.trim(), show));
      notice = m.community_profile_saved();
    } catch (err) {
      error = m.community_error({ error: clubError(err) });
    } finally {
      busy = false;
    }
  }
</script>

<form onsubmit={save}>
  <p class="muted">{m.community_profile_hint()}</p>
  <label class="check"><input type="checkbox" bind:checked={enabled} /> {m.community_profile_enabled()}</label>
  <label>
    {m.community_profile_name()}
    <input bind:value={name} minlength="1" maxlength="40" required={enabled} autocomplete="nickname" />
  </label>
  {#if syncClient.hasFeedClubFlights}
    <div>
      <label class="check">
        <input type="checkbox" bind:checked={clubFlights} disabled={!enabled} aria-describedby="{uid}-club" />
        {m.community_profile_club_flights()}
      </label>
      <p class="muted" id="{uid}-club">{m.community_profile_club_flights_hint()}</p>
    </div>
  {/if}
  <button type="submit" disabled={busy}>{m.community_profile_save()}</button>
  <p role="alert" class="error">{error}</p>
  <p role="status" class="muted">{notice}</p>
</form>

<style>
  form {
    display: grid;
    gap: var(--space-3);
    max-width: 32rem;
  }
  label {
    display: grid;
    gap: var(--space-1);
    color: var(--muted);
  }
  .check {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: inherit;
  }
  .muted {
    margin: 0;
    color: var(--muted);
  }
  .error {
    margin: 0;
    color: var(--danger);
  }
  .error:empty,
  .muted:empty {
    display: none;
  }
</style>
