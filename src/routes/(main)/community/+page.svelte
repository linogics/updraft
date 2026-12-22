<script lang="ts">
  import { onMount } from 'svelte';

  import { clubError } from '#lib/club/errors';
  import { communityClient } from '#lib/community/api';
  import { HIGHLIGHT_KINDS, toggleKind } from '#lib/community/highlights';
  import { HIGHLIGHT_LABEL } from '#lib/community/labels';
  import FeedList from '#lib/components/community/FeedList.svelte';
  import Following from '#lib/components/community/Following.svelte';
  import Profile from '#lib/components/community/Profile.svelte';
  import { m } from '#lib/paraglide/messages';
  import type { Follow, HighlightName, Profile as ProfileData } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';

  type View = 'feed' | 'highlights' | 'following' | 'profile';
  const TABS: { id: View; label: () => string }[] = [
    { id: 'feed', label: () => m.community_tab_feed() },
    { id: 'highlights', label: () => m.community_tab_highlights() },
    { id: 'following', label: () => m.community_tab_following() },
    { id: 'profile', label: () => m.community_tab_profile() }
  ];

  let view = $state<View>('highlights');
  let kinds = $state<HighlightName[]>([]);
  let follows = $state.raw<Follow[]>([]);
  let profile = $state.raw<ProfileData | null>(null);
  let error = $state('');
  // Bumps when the follows change, so the feed loads again.
  let feedKey = $state(0);

  const signedIn = $derived(!!syncClient.session);
  const followedIds = $derived(new Set(follows.flatMap((f) => ('pilot' in f.target ? [f.target.pilot] : []))));

  async function loadOwn() {
    try {
      [follows, profile] = await Promise.all([communityClient().listFollows(), communityClient().getProfile()]);
      error = '';
    } catch (e) {
      error = m.community_error({ error: clubError(e) });
    }
  }

  async function reloadFollows() {
    follows = await communityClient().listFollows();
    feedKey++;
  }

  async function follow(pilot: { id: string; name: string }, on: boolean) {
    const api = communityClient();
    await (on ? api.follow({ pilot: pilot.id }) : api.unfollow({ pilot: pilot.id }));
    follows = await api.listFollows();
  }

  onMount(() => void syncClient.init());

  $effect(() => {
    if (syncClient.hasCommunity && signedIn) void loadOwn();
  });
</script>

<svelte:head>
  <title>{m.community_title()}</title>
</svelte:head>

<div class="community">
  <h1 class="sr">{m.community_title()}</h1>

  {#if !syncClient.ready}
    <p class="muted" role="status">{m.club_loading()}</p>
  {:else if !syncClient.hasCommunity}
    <p class="muted">{m.community_unavailable()}</p>
    <p class="muted"><a href="/">{m.club_about_link()}</a></p>
  {:else}
    <div class="seg" role="group" aria-label={m.community_views()}>
      {#each TABS as t (t.id)}
        <button type="button" aria-pressed={view === t.id} onclick={() => (view = t.id)}>{t.label()}</button>
      {/each}
    </div>

    <p role="alert" class="error">{error}</p>

    {#if view === 'highlights'}
      <div class="seg" role="group" aria-label={m.community_highlight_filter()}>
        {#each HIGHLIGHT_KINDS as k (k)}
          <button type="button" aria-pressed={kinds.includes(k)} onclick={() => (kinds = toggleKind(kinds, k))}>
            {HIGHLIGHT_LABEL[k]()}
          </button>
        {/each}
      </div>
      <FeedList
        fetch={(token) => communityClient().listHighlights(kinds, token)}
        reloadKey={kinds.join()}
        empty={m.community_highlights_empty()}
        {followedIds}
        ownPilotId={profile?.pilotId ?? ''}
        onfollow={follow}
        onblock={reloadFollows}
      />
    {:else if !signedIn}
      <p class="muted">{m.community_signin()}</p>
    {:else if view === 'feed'}
      <FeedList
        fetch={(token) => communityClient().getFeed(token, 20, syncClient.hasFeedClubFlights)}
        reloadKey={String(feedKey)}
        empty={m.community_feed_empty()}
        {followedIds}
        ownPilotId={profile?.pilotId ?? ''}
        onfollow={follow}
        onblock={reloadFollows}
      />
    {:else if view === 'following'}
      <Following {follows} onchange={reloadFollows} />
    {:else if profile}
      <Profile {profile} onsaved={(p) => (profile = p)} />
    {/if}
  {/if}
</div>

<style>
  .community {
    display: grid;
    gap: var(--space-4);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .seg {
    display: flex;
    flex-wrap: wrap;
  }
  .seg button {
    border-radius: 0;
  }
  .seg button:first-child {
    border-radius: var(--radius) 0 0 var(--radius);
  }
  .seg button:last-child {
    border-radius: 0 var(--radius) var(--radius) 0;
  }
  .muted {
    margin: 0;
    color: var(--muted);
  }
  .error {
    margin: 0;
    color: var(--danger);
  }
  .error:empty {
    display: none;
  }
</style>
