<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { page } from '$app/state';

  import SideDrawer from '#lib/components/SideDrawer.svelte';
  import TopBar from '#lib/components/TopBar.svelte';
  import { m } from '#lib/paraglide/messages';
  import type { FlightsService, FlightSummary } from '#lib/plugins/api';
  import { services } from '#lib/plugins/services';
  import { studioHref } from '#lib/storage/importFlights';
  import { syncClient } from '#lib/sync/client.svelte';

  let { children }: { children: Snippet } = $props();

  const flights = services.use<FlightsService>('updraft/flights@1');
  let loaded = $state(false);
  // Manual logbook entries have no track to play back.
  let last = $state<FlightSummary>();

  async function refresh() {
    last = (await flights.list()).find((f) => !f.manual);
    loaded = true;
  }

  // Prerendered files may be served with or without a trailing slash.
  const current = (href: string) => (page.url.pathname.replace(/\/$/, '') || '/') === href;

  const title = $derived(
    current('/club') ? m.home_club_title() : current('/convert') ? m.home_convert_title() : m.home_logbook_title()
  );

  onMount(() => {
    void refresh();
    return flights.on('changed', () => void refresh());
  });
</script>

<div class="page">
  <!-- Below 800px the drawer bar shows the same top bar next to its menu button. -->
  <header class="top">{@render topbar()}</header>

  <SideDrawer label={m.home_tools()} bar={topbar}>
    <div class="side">
      <nav aria-label={m.home_tools()}>
        <ul>
          <li>
            <a class="entry" href="/" aria-current={current('/') ? 'page' : undefined}>
              <strong>{m.home_logbook_title()}</strong>
              <span>{m.home_logbook_desc()}</span>
            </a>
          </li>
          <li>
            {#if syncClient.hasClub}
              <a class="entry" href="/club" aria-current={current('/club') ? 'page' : undefined}>
                <strong>{m.home_club_title()}</strong>
                <span>{m.home_club_desc()}</span>
              </a>
            {:else}
              <span class="entry disabled" aria-disabled="true">
                <strong>{m.home_club_title()}</strong>
                <span>{m.home_club_desc()}</span>
                <em>{m.home_club_signin()}</em>
              </span>
            {/if}
          </li>
          <li>
            <a class="entry" href="/convert" aria-current={current('/convert') ? 'page' : undefined}>
              <strong>{m.home_convert_title()}</strong>
              <span>{m.home_convert_desc()}</span>
            </a>
          </li>
          <li>
            {#if last}
              <a class="entry" href={studioHref([last.id])}>
                <strong>{m.home_studio_title()}</strong>
                <span>{m.home_studio_desc()}</span>
              </a>
            {:else}
              <span class="entry disabled" aria-disabled="true">
                <strong>{m.home_studio_title()}</strong>
                <span>{m.home_studio_desc()}</span>
                {#if loaded}<em>{m.home_no_flight()}</em>{/if}
              </span>
            {/if}
          </li>
          <li>
            <a class="entry" href="/plan">
              <strong>{m.home_planner_title()}</strong>
              <span>{m.home_planner_desc()}</span>
            </a>
          </li>
        </ul>
      </nav>
    </div>
  </SideDrawer>

  <main>
    {@render children()}
  </main>
</div>

{#snippet topbar()}
  <TopBar {title} />
{/snippet}

<style>
  .page {
    display: grid;
    grid-template-columns: minmax(240px, 280px) minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    min-height: 100dvh;
  }
  .top {
    grid-column: 1 / -1;
    border-bottom: 1px solid var(--border);
  }
  /* The drawer is as tall as the viewport by default, here it only fills the row under the top bar. */
  @media (min-width: 801px) {
    .page :global(.drawer) {
      height: 100%;
    }
  }
  main {
    width: 100%;
    max-width: 1000px;
    padding: 28px var(--space-6) 48px;
    justify-self: center;
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-height: 100%;
    padding: var(--space-4);
  }
  ul {
    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .entry {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface-2);
    /* Inner bezel, like the rim of an instrument face. */
    box-shadow:
      inset 0 0 0 3px var(--surface),
      inset 0 0 0 4px var(--border);
    color: var(--text);
    text-decoration: none;
  }
  .entry strong {
    font: 600 18px/1.1 var(--display);
  }
  .entry span,
  .entry em {
    color: var(--muted);
    font-size: var(--text-sm);
    font-style: normal;
  }
  .entry em {
    color: var(--warn);
  }
  a.entry:hover,
  a.entry:focus-visible {
    border-color: var(--border-hi);
    background: var(--bg);
  }
  a.entry:hover strong,
  a.entry:focus-visible strong {
    color: var(--primary-hi);
  }
  /* A bar, not only color, marks the current page. */
  a.entry[aria-current='page'] {
    border-left: 6px solid var(--primary-hi);
  }
  a.entry[aria-current='page'] strong {
    color: var(--primary-hi);
  }
  .disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
  @media (max-width: 800px) {
    .page {
      grid-template-columns: minmax(0, 1fr);
      min-height: 0;
    }
    .top {
      display: none;
    }
    main {
      padding: var(--space-5) var(--space-4) 40px;
    }
  }
</style>
