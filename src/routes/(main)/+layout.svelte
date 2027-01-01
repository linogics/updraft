<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';

  import NavRail from '#lib/components/NavRail.svelte';
  import SideDrawer from '#lib/components/SideDrawer.svelte';
  import TopBar from '#lib/components/TopBar.svelte';
  import { m } from '#lib/paraglide/messages';

  let { children }: { children: Snippet } = $props();

  // Prerendered files may be served with or without a trailing slash.
  const current = (href: string) => (page.url.pathname.replace(/\/$/, '') || '/') === href;

  const title = $derived(
    current('/club')
      ? m.home_club_title()
      : current('/discover')
        ? m.discover_title()
        : current('/community')
          ? m.community_title()
          : current('/live')
            ? m.livetrack_title()
            : current('/convert')
              ? m.home_convert_title()
              : m.home_logbook_title()
  );
</script>

<div class="page" data-main-layout>
  <SideDrawer label={m.home_tools()} bar={topbar}>
    <NavRail view="logbook" />
  </SideDrawer>

  <!-- Below 800px the drawer bar shows the same top bar next to its menu button. -->
  <header class="top">{@render topbar()}</header>

  <main>
    {@render children()}
  </main>
</div>

{#snippet topbar()}
  <TopBar {title} />
{/snippet}

<style>
  /* Keeps centred pages still when a scrollbar appears. :has limits it to this layout, as the CSS stays loaded after leaving. */
  :global(html:has([data-main-layout])) {
    scrollbar-gutter: stable;
  }
  .page {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    min-height: 100dvh;
  }
  /* The rail runs the full height, the top bar and the page sit to its right. */
  .page > :global(.drawer) {
    grid-row: 1 / -1;
    grid-column: 1;
  }
  .top {
    grid-column: 2;
    border-bottom: 1px solid var(--border);
  }
  main {
    grid-column: 2;
    width: 100%;
    max-width: 1000px;
    padding: 28px var(--space-6) 48px;
    justify-self: center;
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
      grid-column: 1;
      padding: var(--space-5) var(--space-4) 40px;
    }
  }
</style>
