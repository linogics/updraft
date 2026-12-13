<script lang="ts">
  import { clubError } from '#lib/club/errors';
  import { notificationHref, notificationText } from '#lib/club/social';
  import { m } from '#lib/paraglide/messages';
  import type { SocialNotification } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatDateTime } from '#lib/ui/format';

  /** Tells whether a flight of the club shown has a track. Other clubs are not known, their links open the club page. */
  let { hasTrack = () => false }: { hasTrack?: (clubId: string, key: string) => boolean } = $props();

  let open = $state(false);
  let items = $state.raw<SocialNotification[]>([]);
  let next = $state('');
  let loaded = $state(false);
  let busy = $state(false);
  let error = $state('');
  let bell: HTMLButtonElement;
  let panel = $state<HTMLElement>();
  // A newer load replaces an older one that is still running.
  let stamp = 0;

  async function load(token: string) {
    const mine = ++stamp;
    busy = true;
    error = '';

    try {
      const page = await syncClient.clubsApi().listNotifications(token);
      if (mine !== stamp) return;

      items = token ? [...items, ...page.items] : page.items;
      next = page.next;
      loaded = true;

      // Reading the list is what marks it read, only the first page holds the newest one.
      if (!token && page.items.length && syncClient.unread) {
        await syncClient.clubsApi().markNotificationsRead(page.items[0].id);
        syncClient.unread = 0;
      }
    } catch (e) {
      if (mine === stamp) error = clubError(e);
    } finally {
      if (mine === stamp) busy = false;
    }
  }

  function close() {
    open = false;
    bell.focus();
  }

  // Moves focus into the list, so a keyboard user does not have to tab back through the page.
  $effect(() => {
    if (open) panel?.focus();
  });

  // Opens with the first page, and reloads while open when the server says the list changed.
  $effect(() => {
    void syncClient.notificationsRev;
    if (open) void load('');
  });
</script>

<svelte:window onkeydown={(e) => open && e.key === 'Escape' && close()} />

<span class="bell">
  <button
    bind:this={bell}
    aria-expanded={open}
    aria-label={syncClient.unread ? m.social_bell_unread({ count: syncClient.unread }) : m.social_bell()}
    onclick={() => (open = !open)}
  >
    <span aria-hidden="true">🔔</span>
    {#if syncClient.unread}<span class="badge" aria-hidden="true">{syncClient.unread}</span>{/if}
  </button>
  {#if open}
    <div class="panel" role="region" tabindex="-1" bind:this={panel} aria-label={m.social_bell()}>
      <div role="alert">{error}</div>
      {#if loaded && !items.length}<p class="muted">{m.social_notif_empty()}</p>{/if}
      <ul>
        {#each items as n (n.id)}
          <li class:unread={!n.read}>
            <a href={notificationHref(n, hasTrack(n.clubId, n.key))} onclick={() => (open = false)}>
              {notificationText(n.kind, n.actor, n.commentId)}
            </a>
            <span class="muted">{formatDateTime(n.time.getTime())}</span>
          </li>
        {/each}
      </ul>
      {#if next}<button disabled={busy} onclick={() => load(next)}>{m.social_notif_more()}</button>{/if}
      <button onclick={close}>{m.social_notif_close()}</button>
    </div>
  {/if}
</span>

<style>
  .bell {
    position: relative;
  }
  .badge {
    margin-left: var(--space-1);
    padding: 0 var(--space-2);
    border-radius: 999px;
    background: var(--danger);
    color: #fff;
    font-size: var(--text-xs);
  }
  .panel {
    position: absolute;
    right: 0;
    z-index: 10;
    display: grid;
    gap: var(--space-2);
    width: min(92vw, 24rem);
    max-height: 70vh;
    overflow: auto;
    padding: var(--space-3);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }
  ul {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: grid;
  }
  .unread a {
    font-weight: 700;
  }
  .muted {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  [role='alert'] {
    color: var(--danger);
  }
  [role='alert']:empty {
    display: none;
  }
</style>
