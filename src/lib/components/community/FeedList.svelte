<script lang="ts">
  import { clubError } from '#lib/club/errors';
  import { communityClient } from '#lib/community/api';
  import { dropPilot, EMPTY_FEED, type FeedState, itemKey, mergePage, patchItem } from '#lib/community/feed';
  import { m } from '#lib/paraglide/messages';
  import type { FeedItem, FeedPage } from '#lib/sync/api/http';

  import FeedCard from './FeedCard.svelte';

  /** A paged list of flights. `fetch` loads one page, `reloadKey` makes the list start again when it changes. */
  let {
    fetch: load,
    reloadKey = '',
    empty,
    followedIds,
    ownPilotId,
    onfollow,
    onblock
  }: {
    fetch: (token: string) => Promise<FeedPage>;
    reloadKey?: string;
    empty: string;
    followedIds: Set<string>;
    ownPilotId: string;
    onfollow: (pilot: { id: string; name: string }, on: boolean) => Promise<void>;
    onblock: (pilot: { id: string; name: string }) => Promise<void>;
  } = $props();

  let feed = $state.raw<FeedState>(EMPTY_FEED);
  let loaded = $state(false);
  let busy = $state(false);
  let error = $state('');
  let notice = $state('');
  // A slow answer of an older request must not replace a newer list.
  let stamp = 0;

  async function page(append: boolean) {
    const mine = ++stamp;
    busy = true;
    error = '';
    try {
      const res = await load(append ? feed.next : '');
      if (mine !== stamp) return;

      feed = mergePage(feed, res, append);
      loaded = true;
    } catch (e) {
      if (mine === stamp) error = m.community_error({ error: clubError(e) });
    } finally {
      if (mine === stamp) busy = false;
    }
  }

  $effect(() => {
    void reloadKey;
    feed = EMPTY_FEED;
    loaded = false;
    void page(false);
  });

  async function block(pilot: { id: string; name: string }) {
    await communityClient().blockPilot(pilot.id);
    feed = dropPilot(feed, pilot.id);
    notice = m.community_blocked({ pilot: pilot.name });
    await onblock(pilot);
  }

  const patch = (item: FeedItem, p: Parameters<typeof patchItem>[2]) => (feed = patchItem(feed, itemKey(item), p));
</script>

<div class="list">
  <p role="alert" class="error">{error}</p>
  <p role="status" class="muted">{notice}</p>

  {#if loaded && !feed.items.length}<p class="muted">{empty}</p>{/if}

  {#each feed.items as item (itemKey(item))}
    <FeedCard
      {item}
      {ownPilotId}
      followed={!!item.pilot && followedIds.has(item.pilot.id)}
      onpatch={(p) => patch(item, p)}
      {onfollow}
      onblock={block}
      onnotice={(t) => (notice = t)}
    />
  {/each}

  {#if feed.next}
    <button type="button" disabled={busy} onclick={() => void page(true)}>{m.community_more()}</button>
  {/if}
</div>

<style>
  .list {
    display: grid;
    gap: var(--space-3);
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
