<script lang="ts">
  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import ChevronsLeft from '@lucide/svelte/icons/chevrons-left';
  import ChevronsRight from '@lucide/svelte/icons/chevrons-right';
  import Compass from '@lucide/svelte/icons/compass';
  import Mountain from '@lucide/svelte/icons/mountain';
  import Radio from '@lucide/svelte/icons/radio';
  import RouteIcon from '@lucide/svelte/icons/route';
  import Users from '@lucide/svelte/icons/users';
  import UsersRound from '@lucide/svelte/icons/users-round';
  import type { Component } from 'svelte';
  import { onMount } from 'svelte';
  import { page } from '$app/state';

  import { m } from '#lib/paraglide/messages';
  import { getLocale } from '#lib/paraglide/runtime';
  import type { FlightsService } from '#lib/plugins/api';
  import { services } from '#lib/plugins/services';
  import { studioHref } from '#lib/storage/importFlights';
  import { syncClient } from '#lib/sync/client.svelte';
  import { railSync } from '#lib/ui/railSync';

  import Logo from './Logo.svelte';

  /** The page the rail sits on. It keys the saved collapse state, the studio starts collapsed. */
  let { view }: { view: 'logbook' | 'studio' | 'plan' } = $props();

  const flights = services.use<FlightsService>('updraft/flights@1');
  const key = $derived(`updraft:rail:${view}`);
  // The page never changes for one rail, so the default is read once.
  // svelte-ignore state_referenced_locally
  let collapsed = $state(view === 'studio');
  let studioId = $state<string>();
  let loaded = $state(false);
  let now = $state(Date.now());

  // Prerendered files may be served with or without a trailing slash.
  const path = $derived(page.url.pathname.replace(/\/$/, '') || '/');

  // Manual logbook entries have no track to play back.
  async function refresh() {
    studioId = (await flights.list()).find((f) => !f.manual)?.id;
    loaded = true;
  }

  onMount(() => {
    const saved = localStorage.getItem(key);
    if (saved) collapsed = saved === '1';

    void refresh();
    const stop = flights.on('changed', () => void refresh());
    const tick = setInterval(() => (now = Date.now()), 30_000);

    return () => {
      stop();
      clearInterval(tick);
    };
  });

  function toggle() {
    collapsed = !collapsed;
    localStorage.setItem(key, collapsed ? '1' : '0');
  }

  const links: { href: string; label: () => string; icon: Component }[] = [
    { href: '/', label: () => m.home_logbook_title(), icon: BookOpen },
    { href: '/studio', label: () => m.home_studio_title(), icon: Mountain },
    { href: '/plan', label: () => m.home_planner_title(), icon: RouteIcon },
    { href: '/club', label: () => m.home_club_title(), icon: Users },
    { href: '/discover', label: () => m.discover_title(), icon: Compass },
    { href: '/community', label: () => m.community_title(), icon: UsersRound },
    { href: '/live', label: () => m.livetrack_title(), icon: Radio },
    { href: '/convert', label: () => m.home_convert_title(), icon: ArrowLeftRight }
  ];
  const shown = $derived(
    links.filter(
      (l) =>
        (l.href !== '/discover' || syncClient.hasDiscover) &&
        (l.href !== '/community' || syncClient.hasCommunity) &&
        (l.href !== '/live' || syncClient.hasLive)
    )
  );

  const sync = $derived(
    railSync({
      signedIn: !!syncClient.session,
      status: syncClient.engine?.status,
      lastSyncAt: syncClient.engine?.lastSyncAt ?? null,
      now,
      locale: getLocale()
    })
  );
  const text = $derived(
    {
      local: m.rail_local(),
      syncing: m.sync_status_syncing(),
      offline: m.sync_status_offline(),
      error: m.sync_status_error({ error: syncClient.engine?.lastError ?? '' }),
      waiting: m.sync_status_never(),
      synced: m.rail_synced({ ago: sync.ago ?? '' })
    }[sync.kind]
  );
  const short = $derived(
    {
      local: m.rail_short_local(),
      syncing: m.rail_short_syncing(),
      offline: m.rail_short_offline(),
      error: m.rail_short_error(),
      waiting: m.rail_short_waiting(),
      synced: sync.short ?? ''
    }[sync.kind]
  );
</script>

<div class="rail" data-collapsed={collapsed}>
  <Logo />

  <nav aria-label={m.home_tools()}>
    {#each shown as { href, label, icon: Icon } (href)}
      {@const name = label()}
      {#if href === '/studio' && !studioId}
        <!-- Not a link without a flight, but still reachable so the reason can be read. -->
        <button type="button" class="item" aria-disabled="true" title={loaded ? m.home_no_flight() : name}>
          <Icon size={18} aria-hidden="true" />
          <span>{name}</span>
        </button>
      {:else}
        <a
          class="item"
          href={href === '/studio' ? studioHref([studioId!]) : href}
          aria-current={path === href ? 'page' : undefined}
          title={collapsed ? name : undefined}
        >
          <Icon size={18} aria-hidden="true" />
          <span>{name}</span>
        </a>
      {/if}
    {/each}
  </nav>

  <div class="sync" role="status" title={text}>
    <b class={sync.kind}><i></i><span class="long">{text}</span><span class="short">{short}</span></b>
    {#if sync.kind === 'local'}<span class="note">{m.rail_local_note()}</span>{/if}
  </div>

  <button
    type="button"
    class="toggle item"
    aria-expanded={!collapsed}
    aria-label={collapsed ? m.rail_expand() : m.rail_collapse()}
    title={collapsed ? m.rail_expand() : m.rail_collapse()}
    onclick={toggle}
  >
    {#if collapsed}<ChevronsRight size={18} aria-hidden="true" />{:else}<ChevronsLeft
        size={18}
        aria-hidden="true"
      />{/if}
  </button>
</div>

<style>
  .rail {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    box-sizing: border-box;
    min-height: 100%;
    padding: var(--space-4) var(--space-3);
    background: var(--surface);
  }
  .rail > :global(.logo) {
    margin-bottom: var(--space-3);
    padding-inline: var(--space-1);
  }
  nav {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .item {
    display: flex;
    align-items: center;
    gap: 10px;
    box-sizing: border-box;
    width: 100%;
    min-height: 36px;
    padding: var(--space-2) var(--space-2);
    border: 0;
    border-radius: var(--radius);
    background: none;
    color: var(--text);
    font: inherit;
    font-size: var(--text-md);
    font-weight: 500;
    text-align: left;
    text-decoration: none;
    cursor: pointer;
  }
  .item:hover:not([aria-disabled='true']) {
    background: var(--surface-2);
  }
  .item[aria-current='page'] {
    background: var(--surface-2);
    color: var(--primary);
    font-weight: 600;
  }
  .item[aria-disabled='true'] {
    color: var(--muted);
    cursor: not-allowed;
  }
  .item :global(svg) {
    flex: none;
  }
  .sync {
    display: grid;
    gap: var(--space-1);
    margin-top: auto;
    padding: var(--space-3) var(--space-2) var(--space-2);
    border-top: 1px solid var(--border);
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .sync b {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--ok);
    font-size: var(--text-md);
    font-weight: 600;
  }
  .sync i {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: currentColor;
  }
  .sync .local,
  .sync .waiting {
    color: var(--muted);
  }
  .sync .syncing,
  .sync .offline {
    color: var(--warn);
  }
  .sync .error {
    color: var(--danger);
  }
  .short {
    display: none;
  }
  .toggle {
    display: none;
  }

  @media (min-width: 801px) {
    .rail {
      width: 200px;
    }
    .toggle {
      display: flex;
      color: var(--muted);
    }
    .rail[data-collapsed='true'] {
      width: 56px;
      align-items: center;
      padding-inline: var(--space-2);
    }
    .rail[data-collapsed='true'] :global(.logo span),
    .rail[data-collapsed='true'] .long,
    .rail[data-collapsed='true'] .note {
      display: none;
    }
    .rail[data-collapsed='true'] .item {
      justify-content: center;
    }
    /* Hidden by clipping, not display: none, so the link keeps its name. */
    .rail[data-collapsed='true'] .item span {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .rail[data-collapsed='true'] .sync {
      justify-items: center;
      padding-inline: 0;
    }
    .rail[data-collapsed='true'] .sync b {
      flex-direction: column;
      gap: var(--space-1);
      font-size: var(--text-xs);
    }
    .rail[data-collapsed='true'] .short {
      display: inline;
    }
  }
</style>
