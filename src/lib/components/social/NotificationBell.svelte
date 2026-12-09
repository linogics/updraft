<script lang="ts">
  import { clubError } from '#lib/club/errors';
  import { notificationHref, notificationText } from '#lib/club/social';
  import { m } from '#lib/paraglide/messages';
  import type { SocialNotification } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatDateTime } from '#lib/ui/format';

  let open = $state(false);
  let items = $state.raw<SocialNotification[]>([]);
  let next = $state('');
  let loaded = $state(false);
  let busy = $state(false);
  let error = $state('');

  async function load(token: string) {
    busy = true;
    error = '';

    try {
      const page = await syncClient.clubsApi().listNotifications(token);
      items = token ? [...items, ...page.items] : page.items;
      next = page.next;
      loaded = true;

      // Reading the list is what marks it read, only the first page holds the newest one.
      if (!token && page.items.length && syncClient.unread) {
        await syncClient.clubsApi().markNotificationsRead(page.items[0].id);
        syncClient.unread = 0;
      }
    } catch (e) {
      error = clubError(e);
    } finally {
      busy = false;
    }
  }

  // Opens with the first page, and reloads while open when the server says the list changed.
  $effect(() => {
    void syncClient.notificationsRev;
    if (open) void load('');
  });
</script>

<svelte:window onkeydown={(e) => open && e.key === 'Escape' && (open = false)} />

<span class="bell">
  <button
    aria-expanded={open}
    aria-label={syncClient.unread ? m.social_bell_unread({ count: syncClient.unread }) : m.social_bell()}
    onclick={() => (open = !open)}
  >
    <span aria-hidden="true">🔔</span>
    {#if syncClient.unread}<span class="badge" aria-hidden="true">{syncClient.unread}</span>{/if}
  </button>
  {#if open}
    <div class="panel" role="region" aria-label={m.social_bell()}>
      <div role="alert">{error}</div>
      {#if loaded && !items.length}<p class="muted">{m.social_notif_empty()}</p>{/if}
      <ul>
        {#each items as n (n.id)}
          <li class:unread={!n.read}>
            <a href={notificationHref(n)} onclick={() => (open = false)}>{notificationText(n.kind, n.actor)}</a>
            <span class="muted">{formatDateTime(n.time.getTime())}</span>
          </li>
        {/each}
      </ul>
      {#if next}<button disabled={busy} onclick={() => load(next)}>{m.social_notif_more()}</button>{/if}
      <button onclick={() => (open = false)}>{m.social_notif_close()}</button>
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
